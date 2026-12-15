-- Prüfbuch PSA: Platz je Person (Modul-Platz A1–D30 oder Kost K1–K10 am Standort)
-- Einmal im Supabase SQL-Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Voraussetzung: rollen-einladen.sql (Einladungen) und mengen-standorte.sql (Standorte je Person).

-- Platz = Ordner in der festen Standort-Struktur, z. B. „HQ › Beamte › 1. Modul › A5“ oder „HQ › Beamte › Kost › K3“
alter table public.pb_roles   add column if not exists slot uuid references public.pb_places(id) on delete set null;
alter table public.pb_invites add column if not exists slot uuid references public.pb_places(id) on delete set null;

-- Einladung anwenden: Rolle, Standorte und Platz übernehmen
create or replace function public.pb_apply_invite(uid uuid, inv public.pb_invites) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.pb_roles set role = inv.role, name = case when inv.name <> '' then inv.name else name end,
         slot = case when inv.slot is not null and exists (select 1 from public.pb_places x where x.id = inv.slot) then inv.slot else slot end,
         updated_at = now(), updated_by = inv.created_by
   where user_id = uid;
  delete from public.pb_user_places where user_id = uid;
  insert into public.pb_user_places (user_id, place_id)
    select uid, p from unnest(inv.places) p where exists (select 1 from public.pb_places x where x.id = p)
    on conflict do nothing;
  update public.pb_invites set used_at = now() where email = inv.email;
end $$;

-- Einladen mit Platz (alte Fassung ohne Platz ersetzen)
drop function if exists public.pb_invite(text, text, text, uuid[]);
create or replace function public.pb_invite(mail text, who text, new_role text, place_ids uuid[] default '{}', slot_id uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare m text := lower(trim(mail)); inv public.pb_invites; uid uuid; cur text;
begin
  if not public.pb_is_admin() then raise exception 'Nur Admins dürfen einladen' using errcode = '42501'; end if;
  if m !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Bitte eine gültige E-Mail-Adresse eingeben'; end if;
  if new_role not in ('owner','admin','issuer','editor','reader') then raise exception 'Unbekannte Rolle'; end if;
  place_ids := coalesce(place_ids, '{}');
  if slot_id is not null and not exists (select 1 from public.pb_places where id = slot_id) then raise exception 'Diesen Platz gibt es nicht'; end if;
  if public.pb_level() < 4 then
    if new_role in ('owner','admin') then raise exception 'Standortverantwortliche können nur Ausgabeberechtigte, Einsatzbeamte und Leser einladen' using errcode = '42501'; end if;
    if public.pb_limited() then
      if cardinality(place_ids) = 0 then raise exception 'Bitte mindestens einen Standort wählen'; end if;
      if exists (select 1 from unnest(place_ids) p where not public.pb_place_ok(p)) then
        raise exception 'Du kannst nur für deine eigenen Standorte einladen' using errcode = '42501'; end if;
      if slot_id is not null and not public.pb_place_ok(slot_id) then
        raise exception 'Du kannst nur Plätze an deinen eigenen Standorten vergeben' using errcode = '42501'; end if;
    end if;
  end if;
  select user_id, role into uid, cur from public.pb_roles where lower(email) = m limit 1;
  if uid is not null and cur not in ('pending') then
    raise exception 'Diese Person hat schon einen Zugang. Rolle, Standort und Platz bitte direkt in der Liste ändern.';
  end if;
  insert into public.pb_invites (email, name, role, places, slot, created_by, used_at)
  values (m, coalesce(trim(who), ''), new_role, place_ids, slot_id, auth.uid(), null)
  on conflict (email) do update set name = excluded.name, role = excluded.role, places = excluded.places,
    slot = excluded.slot, created_by = excluded.created_by, created_at = now(), used_at = null
  returning * into inv;
  if uid is not null then perform public.pb_apply_invite(uid, inv); return 'applied'; end if;
  return 'invited';
end $$;

-- Platz einer Person ändern (Gesamtadmin)
create or replace function public.pb_set_slot(target uuid, slot_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pb_level() < 4 then raise exception 'Nur der Gesamtadmin vergibt Plätze' using errcode = '42501'; end if;
  if slot_id is not null and not exists (select 1 from public.pb_places where id = slot_id) then raise exception 'Diesen Platz gibt es nicht'; end if;
  update public.pb_roles set slot = slot_id, updated_at = now(), updated_by = auth.uid() where user_id = target;
  if not found then raise exception 'Person nicht gefunden'; end if;
end $$;

revoke execute on function public.pb_apply_invite(uuid, public.pb_invites) from public, anon, authenticated;
revoke execute on function public.pb_invite(text, text, text, uuid[], uuid), public.pb_set_slot(uuid, uuid) from public, anon;
grant execute on function public.pb_invite(text, text, text, uuid[], uuid), public.pb_set_slot(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
