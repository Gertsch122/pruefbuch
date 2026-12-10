-- Prüfbuch PSA: Ausgabe mit Empfangsbestätigung.
-- Beim Ausgeben an einen anderen Standort sind die Teile zuerst "unterwegs". Erst wenn eine zuständige
-- Person am Ziel-Standort den Empfang bestätigt, sind sie dort gebucht.
-- Wer bestätigen darf: die für den Ziel-Standort (oder einen übergeordneten Ort) eingetragenen Zuständigen.
-- Ist dort niemand eingetragen, darf jede Person mit mindestens "Schreiben" bestätigen. Der Hauptadmin darf immer.
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Vorher muss ausgabe-verleih.sql ausgeführt sein.

-- ===================================================================== Zuständige pro Standort
create table if not exists public.pb_place_staff (
  place_id   uuid not null references public.pb_places(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null default '',
  created_at timestamptz not null default now(),
  primary key (place_id, user_id)
);
create index if not exists pb_place_staff_user on public.pb_place_staff (user_id);

-- Name automatisch aus der Rechte-Liste übernehmen
create or replace function public.pb_place_staff_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := coalesce((select coalesce(nullif(name, ''), email) from public.pb_roles where user_id = new.user_id), '');
  return new;
end $$;
drop trigger if exists pb_place_staff_name on public.pb_place_staff;
create trigger pb_place_staff_name before insert or update on public.pb_place_staff
  for each row execute function public.pb_place_staff_name();

-- Ergebnis je Teil: angekommen oder zurückgenommen
alter table public.pb_transfer_items add column if not exists outcome text not null default '';

-- ===================================================================== Hilfsfunktionen
-- Ort und alle übergeordneten Orte
create or replace function public.pb_place_chain(p uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive c(id, parent_id, n) as (
    select id, parent_id, 0 from public.pb_places where id = p
    union all
    select x.id, x.parent_id, c.n + 1 from public.pb_places x join c on x.id = c.parent_id where c.n < 10)
  select id from c
$$;

-- Darf die angemeldete Person Lieferungen an diesen Ort bestätigen?
create or replace function public.pb_can_receive(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pb_level() >= 4
      or (public.pb_level() >= 2 and (
            exists (select 1 from public.pb_place_staff s where s.user_id = auth.uid() and s.place_id in (select public.pb_place_chain(p)))
         or not exists (select 1 from public.pb_place_staff s where s.place_id in (select public.pb_place_chain(p)))))
$$;

-- ===================================================================== Ausgeben (mit oder ohne Bestätigung)
drop function if exists public.pb_issue(uuid[], uuid, text);
create or replace function public.pb_issue(ids uuid[], target uuid, note text default '', confirm boolean default false) returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tno bigint; busy text; src uuid; who text := public.pb_my_name();
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen Teile ausgeben' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then raise exception 'Keine Teile ausgewählt' using errcode = '23514'; end if;
  if target is null or not exists (select 1 from public.pb_places where id = target) then
    raise exception 'Bitte Ziel-Standort wählen' using errcode = '23514';
  end if;
  if (select count(*) from public.pb_items where id = any(ids)) <> (select count(distinct x) from unnest(ids) x) then
    raise exception 'Teil nicht gefunden' using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and (transfer_id is not null or retired);
  if busy is not null then
    raise exception 'Verliehen, unterwegs oder ausgemustert: %', busy using errcode = '23514';
  end if;
  select place_id into src from public.pb_items where id = any(ids) and place_id is not null
   group by place_id order by count(*) desc limit 1;

  perform set_config('pb.rpc', '1', true);
  insert into public.pb_transfers (kind, from_place, to_place, notes, status, created_by, created_name)
  values ('issue', src, target, coalesce(note, ''), case when confirm then 'active' else 'done' end, auth.uid(), who)
  returning id, no into tid, tno;
  insert into public.pb_transfer_items (transfer_id, item_id, from_text)
  select tid, i.id, public.pb_where(i.place_id, i.person_id) from public.pb_items i where i.id = any(ids);

  if confirm then
    -- Teile bleiben vorerst am alten Ort, sind aber als unterwegs markiert
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    select i.id, public.pb_where(i.place_id, i.person_id),
           'Unterwegs nach ' || public.pb_place_path(target) || ' (Ausgabe ' || tno || ')', auth.uid(), who
      from public.pb_items i where i.id = any(ids);
    update public.pb_items set transfer_id = tid where id = any(ids);
  else
    perform set_config('pb.note', 'Ausgabe ' || tno, true);
    update public.pb_items set place_id = target, person_id = null where id = any(ids);
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    select x.item_id, x.from_text, x.from_text || ' · Ausgabe ' || tno, auth.uid(), who
      from public.pb_transfer_items x where x.transfer_id = tid and x.from_text = public.pb_where(target, null);
    update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'received' where transfer_id = tid;
    perform set_config('pb.note', '', true);
  end if;
  perform set_config('pb.rpc', '', true);
  return tno;
end $$;

-- ===================================================================== Empfang bestätigen
-- ids leer = alle noch offenen Teile dieser Ausgabe
create or replace function public.pb_issue_receive(t uuid, ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare tr public.pb_transfers; n int := 0; rec record; who text := public.pb_my_name();
begin
  select * into tr from public.pb_transfers where id = t and kind = 'issue' for update;
  if not found then raise exception 'Ausgabe nicht gefunden'; end if;
  if tr.status <> 'active' then raise exception 'Diese Ausgabe ist schon abgeschlossen' using errcode = '23514'; end if;
  if tr.to_place is null then raise exception 'Ziel-Standort gibt es nicht mehr. Bitte zurücknehmen und neu ausgeben.' using errcode = '23514'; end if;
  if not public.pb_can_receive(tr.to_place) then
    raise exception 'Nur Zuständige am Ziel-Standort dürfen den Empfang bestätigen' using errcode = '42501';
  end if;

  perform set_config('pb.rpc', '1', true);
  for rec in
    select i.id, i.place_id, i.person_id from public.pb_transfer_items x join public.pb_items i on i.id = x.item_id
     where x.transfer_id = t and x.back_at is null and (ids is null or x.item_id = any(ids))
  loop
    n := n + 1;
    if rec.place_id is distinct from tr.to_place or rec.person_id is not null then
      perform set_config('pb.note', 'Ausgabe ' || tr.no || ' angekommen, bestätigt von ' || who, true);
      update public.pb_items set transfer_id = null, place_id = tr.to_place, person_id = null where id = rec.id;
      perform set_config('pb.note', '', true);
    else
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rec.id, 'Unterwegs', public.pb_where(rec.place_id, rec.person_id) || ' · Ausgabe ' || tr.no || ' angekommen', auth.uid(), who);
      update public.pb_items set transfer_id = null where id = rec.id;
    end if;
    update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'received' where transfer_id = t and item_id = rec.id;
  end loop;
  if not exists (select 1 from public.pb_transfer_items where transfer_id = t and back_at is null) then
    update public.pb_transfers set status = 'done', done_at = now(), done_name = who where id = t;
  end if;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- ===================================================================== Zurücknehmen (nicht angekommen / Irrtum)
-- Teile bleiben am alten Ort und sind wieder normaler Bestand. Nur Admins.
create or replace function public.pb_issue_cancel(t uuid, ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare tr public.pb_transfers; n int := 0; who text := public.pb_my_name();
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen Ausgaben zurücknehmen' using errcode = '42501'; end if;
  select * into tr from public.pb_transfers where id = t and kind = 'issue' for update;
  if not found then raise exception 'Ausgabe nicht gefunden'; end if;
  if tr.status <> 'active' then raise exception 'Diese Ausgabe ist schon abgeschlossen' using errcode = '23514'; end if;
  perform set_config('pb.rpc', '1', true);
  insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
  select i.id, 'Unterwegs nach ' || coalesce(public.pb_place_path(tr.to_place), '?'),
         public.pb_where(i.place_id, i.person_id) || ' · Ausgabe ' || tr.no || ' zurückgenommen', auth.uid(), who
    from public.pb_transfer_items x join public.pb_items i on i.id = x.item_id
   where x.transfer_id = t and x.back_at is null and (ids is null or x.item_id = any(ids));
  update public.pb_items set transfer_id = null
   where transfer_id = t and id in (select item_id from public.pb_transfer_items
                                     where transfer_id = t and back_at is null and (ids is null or item_id = any(ids)));
  update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'cancelled'
   where transfer_id = t and back_at is null and (ids is null or item_id = any(ids));
  get diagnostics n = row_count;
  if not exists (select 1 from public.pb_transfer_items where transfer_id = t and back_at is null) then
    update public.pb_transfers set status = 'done', done_at = now(), done_name = who where id = t;
  end if;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- Verleih: Rückgaben ebenfalls kennzeichnen
update public.pb_transfer_items x set outcome = 'received'
  from public.pb_transfers t where t.id = x.transfer_id and x.back_at is not null and x.outcome = '';

-- ===================================================================== Zugriffsregeln
grant select, insert, delete on public.pb_place_staff to authenticated;
revoke all on public.pb_place_staff from anon;
revoke execute on function public.pb_place_chain(uuid), public.pb_can_receive(uuid),
  public.pb_issue(uuid[], uuid, text, boolean), public.pb_issue_receive(uuid, uuid[]), public.pb_issue_cancel(uuid, uuid[]) from public, anon;
grant execute on function public.pb_place_chain(uuid), public.pb_can_receive(uuid),
  public.pb_issue(uuid[], uuid, text, boolean), public.pb_issue_receive(uuid, uuid[]), public.pb_issue_cancel(uuid, uuid[]) to authenticated;

alter table public.pb_place_staff enable row level security;
drop policy if exists "pb_place_staff lesen"   on public.pb_place_staff;
drop policy if exists "pb_place_staff anlegen" on public.pb_place_staff;
drop policy if exists "pb_place_staff löschen" on public.pb_place_staff;
create policy "pb_place_staff lesen"   on public.pb_place_staff for select to authenticated using (public.pb_level() >= 1);
create policy "pb_place_staff anlegen" on public.pb_place_staff for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_place_staff löschen" on public.pb_place_staff for delete to authenticated using (public.pb_level() >= 3);

do $$
begin
  begin alter publication supabase_realtime add table public.pb_place_staff; exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';
