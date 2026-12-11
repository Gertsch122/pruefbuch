-- Prüfbuch: Rollen (Gesamtadmin, Standortverantwortlicher, Ausgabeberechtigter, Einsatzbeamter, Nur lesen)
-- und zentrale Einladungen (E-Mail, Rolle und Standorte vorab festlegen).
-- Einmal im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Voraussetzung: rechte-orte.sql und mengen-standorte.sql wurden schon ausgeführt.
--
-- Rollen intern:  owner = Gesamtadmin, admin = Standortverantwortlicher,
--                 issuer = Ausgabeberechtigter (neu), editor = Einsatzbeamter, reader = Nur lesen

-- ===================================================================== neue Rolle "issuer"
alter table public.pb_roles drop constraint if exists pb_roles_role_check;
alter table public.pb_roles add constraint pb_roles_role_check
  check (role in ('owner','admin','issuer','editor','reader','pending','blocked'));

-- Ausgabeberechtigte dürfen Teile ausgeben, verleihen, umlagern und Personen zuweisen (Stufe 3),
-- aber keine Orte, Einstellungen oder Zuständigkeiten ändern und nichts löschen.
create or replace function public.pb_level() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select case role when 'owner' then 4 when 'admin' then 3 when 'issuer' then 3
                                    when 'editor' then 2 when 'reader' then 1 else 0 end
                   from public.pb_roles where user_id = auth.uid()), 0)
$$;

-- Admin im engeren Sinn: Gesamtadmin oder Standortverantwortlicher
create or replace function public.pb_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pb_roles where user_id = auth.uid() and role in ('owner','admin'))
$$;

create or replace function public.pb_set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pb_level() < 4 then raise exception 'Nur der Gesamtadmin darf Rechte vergeben' using errcode = '42501'; end if;
  if new_role not in ('owner','admin','issuer','editor','reader','pending','blocked') then raise exception 'Unbekannte Rolle'; end if;
  if new_role <> 'owner'
     and exists (select 1 from public.pb_roles where user_id = target and role = 'owner')
     and (select count(*) from public.pb_roles where role = 'owner') <= 1 then
    raise exception 'Es muss mindestens einen Gesamtadmin geben';
  end if;
  update public.pb_roles set role = new_role, updated_at = now(), updated_by = auth.uid()
   where user_id = target;
  if not found then raise exception 'Person nicht gefunden'; end if;
end $$;

-- ===================================================================== Einladungen
create table if not exists public.pb_invites (
  email      text primary key,                    -- immer klein geschrieben
  name       text not null default '',
  role       text not null default 'editor' check (role in ('owner','admin','issuer','editor','reader')),
  places     uuid[] not null default '{}',        -- leer = alle Standorte
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  used_at    timestamptz
);
alter table public.pb_invites enable row level security;
grant select, delete on public.pb_invites to authenticated;
drop policy if exists "pb_invites lesen" on public.pb_invites;
drop policy if exists "pb_invites löschen" on public.pb_invites;
create policy "pb_invites lesen"   on public.pb_invites for select to authenticated using (public.pb_is_admin());
create policy "pb_invites löschen" on public.pb_invites for delete to authenticated
  using (public.pb_level() >= 4 or (public.pb_is_admin() and created_by = auth.uid()));

-- Rolle und Standorte einer Einladung auf ein Konto anwenden
create or replace function public.pb_apply_invite(uid uuid, inv public.pb_invites) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.pb_roles set role = inv.role, name = case when inv.name <> '' then inv.name else name end,
         updated_at = now(), updated_by = inv.created_by
   where user_id = uid;
  delete from public.pb_user_places where user_id = uid;
  insert into public.pb_user_places (user_id, place_id)
    select uid, p from unnest(inv.places) p where exists (select 1 from public.pb_places x where x.id = p)
    on conflict do nothing;
  update public.pb_invites set used_at = now() where email = inv.email;
end $$;

-- Einladen: Gesamtadmin alles; Standortverantwortliche nur Ausgabeberechtigte, Einsatzbeamte und Leser
-- für ihre eigenen Standorte. Ist die Person schon registriert und wartet, gilt es sofort.
create or replace function public.pb_invite(mail text, who text, new_role text, place_ids uuid[] default '{}') returns text
language plpgsql security definer set search_path = public as $$
declare m text := lower(trim(mail)); inv public.pb_invites; uid uuid; cur text;
begin
  if not public.pb_is_admin() then raise exception 'Nur Admins dürfen einladen' using errcode = '42501'; end if;
  if m !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Bitte eine gültige E-Mail-Adresse eingeben'; end if;
  if new_role not in ('owner','admin','issuer','editor','reader') then raise exception 'Unbekannte Rolle'; end if;
  place_ids := coalesce(place_ids, '{}');
  if public.pb_level() < 4 then
    if new_role in ('owner','admin') then raise exception 'Standortverantwortliche können nur Ausgabeberechtigte, Einsatzbeamte und Leser einladen' using errcode = '42501'; end if;
    if public.pb_limited() then
      if cardinality(place_ids) = 0 then raise exception 'Bitte mindestens einen Standort wählen'; end if;
      if exists (select 1 from unnest(place_ids) p where not public.pb_place_ok(p)) then
        raise exception 'Du kannst nur für deine eigenen Standorte einladen' using errcode = '42501'; end if;
    end if;
  end if;
  select user_id, role into uid, cur from public.pb_roles where lower(email) = m limit 1;
  if uid is not null and cur not in ('pending') then
    raise exception 'Diese Person hat schon einen Zugang. Rolle und Standorte bitte direkt in der Liste ändern.';
  end if;
  insert into public.pb_invites (email, name, role, places, created_by, used_at)
  values (m, coalesce(trim(who), ''), new_role, place_ids, auth.uid(), null)
  on conflict (email) do update set name = excluded.name, role = excluded.role, places = excluded.places,
    created_by = excluded.created_by, created_at = now(), used_at = null
  returning * into inv;
  if uid is not null then perform public.pb_apply_invite(uid, inv); return 'applied'; end if;
  return 'invited';
end $$;

-- Zugang anfragen: Gibt es eine Einladung für die E-Mail, sind Rolle und Standorte sofort gesetzt.
create or replace function public.pb_request_access() returns text
language plpgsql security definer set search_path = public as $$
declare r text; inv public.pb_invites; m text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  insert into public.pb_roles (user_id, role, email, name)
  values (auth.uid(), 'pending', coalesce(auth.jwt() ->> 'email', ''),
          coalesce(auth.jwt() -> 'user_metadata' ->> 'name', ''))
  on conflict (user_id) do update
    set email = excluded.email,
        name = case when pb_roles.name = '' then excluded.name else pb_roles.name end;
  select role into r from public.pb_roles where user_id = auth.uid();
  if r = 'pending' and m <> '' then
    select * into inv from public.pb_invites where email = m and used_at is null;
    if found then perform public.pb_apply_invite(auth.uid(), inv);
      select role into r from public.pb_roles where user_id = auth.uid(); end if;
  end if;
  return r;
end $$;

revoke execute on function public.pb_apply_invite(uuid, public.pb_invites) from public, anon, authenticated;
revoke execute on function public.pb_is_admin(), public.pb_invite(text, text, text, uuid[]) from public, anon;
grant execute on function public.pb_is_admin(), public.pb_invite(text, text, text, uuid[]),
  public.pb_request_access(), public.pb_set_role(uuid, text), public.pb_level() to authenticated;

-- ===================================================================== Ausgabeberechtigte einschränken
-- Orte, Einstellungen, Zuständige: nur Admins im engeren Sinn
drop policy if exists "pb_places anlegen" on public.pb_places;
drop policy if exists "pb_places ändern"  on public.pb_places;
drop policy if exists "pb_places löschen" on public.pb_places;
create policy "pb_places anlegen" on public.pb_places for insert to authenticated
  with check (public.pb_is_admin() and (not public.pb_limited() or public.pb_place_ok(parent_id)));
create policy "pb_places ändern"  on public.pb_places for update to authenticated
  using (public.pb_is_admin() and public.pb_place_ok(id)) with check (public.pb_is_admin());
create policy "pb_places löschen" on public.pb_places for delete to authenticated
  using (public.pb_is_admin() and (not public.pb_limited() or public.pb_place_ok(parent_id)));

drop policy if exists "pb_settings anlegen" on public.pb_settings;
drop policy if exists "pb_settings ändern"  on public.pb_settings;
create policy "pb_settings anlegen" on public.pb_settings for insert to authenticated
  with check (public.pb_is_admin() and (key <> 'hide_other_places' or public.pb_level() >= 4));
create policy "pb_settings ändern"  on public.pb_settings for update to authenticated
  using (public.pb_is_admin()) with check (public.pb_is_admin() and (key <> 'hide_other_places' or public.pb_level() >= 4));

drop policy if exists "pb_place_staff anlegen" on public.pb_place_staff;
drop policy if exists "pb_place_staff löschen" on public.pb_place_staff;
create policy "pb_place_staff anlegen" on public.pb_place_staff for insert to authenticated
  with check (public.pb_is_admin() and public.pb_place_ok(place_id));
create policy "pb_place_staff löschen" on public.pb_place_staff for delete to authenticated
  using (public.pb_is_admin() and public.pb_place_ok(place_id));

-- Löschen von Teilen, Prüfungen und Fotos: nur Admins im engeren Sinn
drop policy if exists "pb_items löschen" on public.pb_items;
create policy "pb_items löschen" on public.pb_items for delete to authenticated
  using (public.pb_is_admin() and public.pb_place_w(place_id));
drop policy if exists "pb_inspections ändern"  on public.pb_inspections;
drop policy if exists "pb_inspections löschen" on public.pb_inspections;
create policy "pb_inspections ändern"  on public.pb_inspections for update to authenticated
  using (public.pb_is_admin() and public.pb_item_w(item_id))
  with check (public.pb_is_admin() and public.pb_item_w(item_id));
create policy "pb_inspections löschen" on public.pb_inspections for delete to authenticated
  using (public.pb_is_admin() and public.pb_item_w(item_id));
drop policy if exists "pb_photos löschen" on public.pb_photos;
create policy "pb_photos löschen" on public.pb_photos for delete to authenticated
  using (public.pb_is_admin() and public.pb_item_w(item_id));

notify pgrst, 'reload schema';
