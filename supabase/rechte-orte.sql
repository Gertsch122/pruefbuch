-- Prüfbuch PSA: Rechte (Hauptadmin, Admin, Schreiben, Lesen), Orte in bis zu 4 Ebenen,
-- Personen für persönlich zugewiesene Ausrüstung und Verlauf (wer hat wann was wohin gebracht).
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Vorher müssen schema.sql, fotos.sql und lebensdauer.sql ausgeführt sein.

-- ===================================================================== Rechte
create table if not exists public.pb_roles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       text not null default 'pending'
             check (role in ('owner','admin','editor','reader','pending','blocked')),
  email      text not null default '',
  name       text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- Stufe der angemeldeten Person: 4 Hauptadmin, 3 Admin, 2 Schreiben, 1 Lesen, 0 kein Zugang
create or replace function public.pb_level() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select case role when 'owner' then 4 when 'admin' then 3
                                    when 'editor' then 2 when 'reader' then 1 else 0 end
                   from public.pb_roles where user_id = auth.uid()), 0)
$$;

-- Eigene Rolle abfragen
create or replace function public.pb_me() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'role', coalesce((select role from public.pb_roles where user_id = auth.uid()), 'none'),
    'owners', (select count(*) from public.pb_roles where role = 'owner'))
$$;

-- Zugang anfragen (neue Kollegen landen als "wartet auf Freigabe" in der Liste)
create or replace function public.pb_request_access() returns text
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  insert into public.pb_roles (user_id, role, email, name)
  values (auth.uid(), 'pending', coalesce(auth.jwt() ->> 'email', ''),
          coalesce(auth.jwt() -> 'user_metadata' ->> 'name', ''))
  on conflict (user_id) do update
    set email = excluded.email,
        name = case when pb_roles.name = '' then excluded.name else pb_roles.name end;
  select role into r from public.pb_roles where user_id = auth.uid();
  return r;
end $$;

-- Rolle vergeben (nur Hauptadmin). Der letzte Hauptadmin kann nicht entfernt werden.
create or replace function public.pb_set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pb_level() < 4 then raise exception 'Nur der Hauptadmin darf Rechte vergeben' using errcode = '42501'; end if;
  if new_role not in ('owner','admin','editor','reader','pending','blocked') then raise exception 'Unbekannte Rolle'; end if;
  if new_role <> 'owner'
     and exists (select 1 from public.pb_roles where user_id = target and role = 'owner')
     and (select count(*) from public.pb_roles where role = 'owner') <= 1 then
    raise exception 'Es muss mindestens einen Hauptadmin geben';
  end if;
  update public.pb_roles set role = new_role, updated_at = now(), updated_by = auth.uid()
   where user_id = target;
  if not found then raise exception 'Person nicht gefunden'; end if;
end $$;

-- Gibt es noch keinen Hauptadmin, darf ein Admin diese Rolle einmal übernehmen
create or replace function public.pb_claim_owner() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.pb_roles where role = 'owner') then raise exception 'Es gibt bereits einen Hauptadmin'; end if;
  if public.pb_level() < 3 then raise exception 'Nur ein Admin kann Hauptadmin werden' using errcode = '42501'; end if;
  update public.pb_roles set role = 'owner', updated_at = now(), updated_by = auth.uid() where user_id = auth.uid();
end $$;

-- ===================================================================== Einstellungen (Namen der Ebenen)
create table if not exists public.pb_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
insert into public.pb_settings (key, value)
values ('levels', '["Standort","Bereich / Fahrzeug","Lagerort / Fach"]'::jsonb)
on conflict (key) do nothing;

create or replace function public.pb_max_depth() returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, least(4, coalesce((
    select count(*)::int from public.pb_settings s, jsonb_array_elements_text(s.value) v
     where s.key = 'levels' and trim(v) <> ''), 3)))
$$;

-- ===================================================================== Orte
create table if not exists public.pb_places (
  id         uuid primary key default gen_random_uuid(),
  parent_id  uuid references public.pb_places(id) on delete restrict,
  name       text not null check (trim(name) <> ''),
  notes      text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create unique index if not exists pb_places_name_key
  on public.pb_places (coalesce(parent_id::text, ''), lower(trim(name)));
create index if not exists pb_places_parent_idx on public.pb_places (parent_id);

-- Vollständiger Pfad, z. B. "Wache Nord › HLF 1 › Fach 3"
create or replace function public.pb_place_path(p uuid) returns text
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, name, 1 as n from public.pb_places where id = p
    union all
    select x.id, x.parent_id, x.name, up.n + 1 from public.pb_places x join up on x.id = up.parent_id
    where up.n < 10)
  select string_agg(name, ' › ' order by n desc) from up
$$;

-- Ebenen begrenzen und keine Kreise zulassen
create or replace function public.pb_places_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int; h int; cur uuid; steps int := 0;
begin
  new.name := trim(new.name);
  cur := new.parent_id;
  while cur is not null loop
    if cur = new.id then raise exception 'Ein Ort kann nicht in sich selbst liegen'; end if;
    steps := steps + 1;
    if steps > 10 then exit; end if;
    select parent_id into cur from public.pb_places where id = cur;
  end loop;
  d := steps + 1; -- Ebene dieses Orts
  with recursive down as (
    select id, 1 as n from public.pb_places where parent_id = new.id
    union all
    select x.id, down.n + 1 from public.pb_places x join down on x.parent_id = down.id where down.n < 10)
  select coalesce(max(n), 0) into h from down;
  if d + h > public.pb_max_depth() then
    raise exception 'Zu viele Ebenen: höchstens % möglich', public.pb_max_depth();
  end if;
  return new;
end $$;
drop trigger if exists pb_places_check on public.pb_places;
create trigger pb_places_check before insert or update on public.pb_places
  for each row execute function public.pb_places_check();

-- ===================================================================== Personen
create table if not exists public.pb_people (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (trim(name) <> ''),
  notes      text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create unique index if not exists pb_people_name_key on public.pb_people (lower(trim(name)));

-- ===================================================================== Teile: Ort oder Person
alter table public.pb_items add column if not exists place_id  uuid references public.pb_places(id) on delete restrict;
alter table public.pb_items add column if not exists person_id uuid references public.pb_people(id) on delete restrict;
create index if not exists pb_items_place_idx  on public.pb_items (place_id);
create index if not exists pb_items_person_idx on public.pb_items (person_id);

-- Bisherige Texte übernehmen: "Standort" wird ein Ort der obersten Ebene, "Zugewiesen an" eine Person
insert into public.pb_places (name)
select distinct on (lower(trim(location))) trim(location) from public.pb_items
 where trim(location) <> '' and place_id is null
   and not exists (select 1 from public.pb_places p where p.parent_id is null and lower(p.name) = lower(trim(pb_items.location)))
 order by lower(trim(location)), trim(location);
update public.pb_items i set place_id = p.id from public.pb_places p
 where i.place_id is null and p.parent_id is null and lower(p.name) = lower(trim(i.location)) and trim(i.location) <> '';

insert into public.pb_people (name)
select distinct on (lower(trim(assignee))) trim(assignee) from public.pb_items
 where trim(assignee) <> '' and person_id is null
   and not exists (select 1 from public.pb_people p where lower(p.name) = lower(trim(pb_items.assignee)))
 order by lower(trim(assignee)), trim(assignee);
update public.pb_items i set person_id = p.id from public.pb_people p
 where i.person_id is null and lower(p.name) = lower(trim(i.assignee)) and trim(i.assignee) <> '';

-- ===================================================================== Verlauf
create table if not exists public.pb_moves (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid not null references public.pb_items(id) on delete cascade,
  at          timestamptz not null default now(),
  from_text   text not null default '',
  to_text     text not null default '',
  by_user     uuid default auth.uid(),
  by_name     text not null default ''
);
create index if not exists pb_moves_item_idx on public.pb_moves (item_id, at desc);

create or replace function public.pb_where(place uuid, person uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when person is not null then 'Person: ' || coalesce((select name from public.pb_people where id = person), '?')
              when place is not null then coalesce(public.pb_place_path(place), '?')
              else '' end
$$;

create or replace function public.pb_items_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.place_id is distinct from old.place_id or new.person_id is distinct from old.person_id then
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    values (new.id,
            case when tg_op = 'INSERT' then 'angelegt' else public.pb_where(old.place_id, old.person_id) end,
            public.pb_where(new.place_id, new.person_id),
            auth.uid(),
            coalesce((select nullif(name, '') from public.pb_roles where user_id = auth.uid()),
                     auth.jwt() -> 'user_metadata' ->> 'name', auth.jwt() ->> 'email', ''));
  end if;
  return new;
end $$;
drop trigger if exists pb_items_log on public.pb_items;
create trigger pb_items_log after insert or update on public.pb_items
  for each row execute function public.pb_items_log();

-- Wer nur "Schreiben" darf, kann Ort, Person und Ausmustern nicht ändern
create or replace function public.pb_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.pb_level() < 3 and (
       new.place_id is distinct from old.place_id or new.person_id is distinct from old.person_id
       or new.retired is distinct from old.retired) then
    raise exception 'Nur Admins dürfen Ort, Person oder Ausmustern ändern' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists pb_items_guard on public.pb_items;
create trigger pb_items_guard before update on public.pb_items
  for each row execute function public.pb_items_guard();

-- ===================================================================== Bisher aktive Personen behalten ihren Zugang
-- Wer im Prüfbuch schon etwas angelegt, geändert oder geprüft hat, wird Admin.
insert into public.pb_roles (user_id, role, email, name)
select u.id, 'admin', coalesce(u.email, ''), coalesce(u.raw_user_meta_data ->> 'name', '')
  from auth.users u
 where u.id in (select created_by from public.pb_items union select updated_by from public.pb_items
                union select created_by from public.pb_inspections union select created_by from public.pb_photos)
on conflict (user_id) do nothing;

-- Optional: Hauptadmin direkt festlegen (E-Mail eintragen und die zwei Striche am Zeilenanfang entfernen)
-- insert into public.pb_roles (user_id, role, email) select id, 'owner', email from auth.users where lower(email) = lower('kollege@example.com') on conflict (user_id) do update set role = 'owner';

-- ===================================================================== Zugriffsregeln
grant select on public.pb_roles, public.pb_moves to authenticated;
grant select, insert, update, delete on public.pb_items, public.pb_inspections, public.pb_photos,
  public.pb_places, public.pb_people, public.pb_settings to authenticated;
revoke all on public.pb_roles, public.pb_moves, public.pb_places, public.pb_people, public.pb_settings,
  public.pb_items, public.pb_inspections, public.pb_photos from anon;
revoke execute on function public.pb_level(), public.pb_me(), public.pb_request_access(), public.pb_set_role(uuid, text),
  public.pb_claim_owner(), public.pb_max_depth(), public.pb_place_path(uuid), public.pb_where(uuid, uuid) from public, anon;
grant execute on function public.pb_level(), public.pb_me(), public.pb_request_access(), public.pb_set_role(uuid, text),
  public.pb_claim_owner(), public.pb_max_depth(), public.pb_place_path(uuid), public.pb_where(uuid, uuid) to authenticated;

alter table public.pb_roles    enable row level security;
alter table public.pb_moves    enable row level security;
alter table public.pb_places   enable row level security;
alter table public.pb_people   enable row level security;
alter table public.pb_settings enable row level security;

-- alte Regel "jede angemeldete Person darf alles" entfernen
drop policy if exists "pb_items angemeldet"       on public.pb_items;
drop policy if exists "pb_inspections angemeldet" on public.pb_inspections;
drop policy if exists "pb_photos angemeldet"      on public.pb_photos;

do $$
declare t text;
begin
  foreach t in array array['pb_items','pb_inspections','pb_photos','pb_places','pb_people','pb_settings','pb_moves','pb_roles'] loop
    execute format('drop policy if exists "%s lesen" on public.%I', t, t);
    execute format('drop policy if exists "%s anlegen" on public.%I', t, t);
    execute format('drop policy if exists "%s ändern" on public.%I', t, t);
    execute format('drop policy if exists "%s löschen" on public.%I', t, t);
  end loop;
end $$;

-- Lesen: alle Freigeschalteten
create policy "pb_items lesen"       on public.pb_items       for select to authenticated using (public.pb_level() >= 1);
create policy "pb_inspections lesen" on public.pb_inspections for select to authenticated using (public.pb_level() >= 1);
create policy "pb_photos lesen"      on public.pb_photos      for select to authenticated using (public.pb_level() >= 1);
create policy "pb_places lesen"      on public.pb_places      for select to authenticated using (public.pb_level() >= 1);
create policy "pb_people lesen"      on public.pb_people      for select to authenticated using (public.pb_level() >= 1);
create policy "pb_settings lesen"    on public.pb_settings    for select to authenticated using (public.pb_level() >= 1);
create policy "pb_moves lesen"       on public.pb_moves       for select to authenticated using (public.pb_level() >= 1);
-- Rechte-Liste: die eigene Zeile, Admins sehen alle
create policy "pb_roles lesen"       on public.pb_roles       for select to authenticated using (user_id = auth.uid() or public.pb_level() >= 3);

-- Schreiben: Teile ändern, prüfen, Fotos hinzufügen
create policy "pb_items ändern"        on public.pb_items       for update to authenticated using (public.pb_level() >= 2) with check (public.pb_level() >= 2);
create policy "pb_inspections anlegen" on public.pb_inspections for insert to authenticated with check (public.pb_level() >= 2);
create policy "pb_photos anlegen"      on public.pb_photos      for insert to authenticated with check (public.pb_level() >= 2);
create policy "pb_photos ändern"       on public.pb_photos      for update to authenticated using (public.pb_level() >= 2) with check (public.pb_level() >= 2);

-- Admin: anlegen, löschen, Orte, Personen, Einstellungen
create policy "pb_items anlegen"        on public.pb_items       for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_items löschen"        on public.pb_items       for delete to authenticated using (public.pb_level() >= 3);
create policy "pb_inspections ändern"   on public.pb_inspections for update to authenticated using (public.pb_level() >= 3) with check (public.pb_level() >= 3);
create policy "pb_inspections löschen"  on public.pb_inspections for delete to authenticated using (public.pb_level() >= 3);
create policy "pb_photos löschen"       on public.pb_photos      for delete to authenticated using (public.pb_level() >= 3);
create policy "pb_places anlegen"       on public.pb_places      for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_places ändern"        on public.pb_places      for update to authenticated using (public.pb_level() >= 3) with check (public.pb_level() >= 3);
create policy "pb_places löschen"       on public.pb_places      for delete to authenticated using (public.pb_level() >= 3);
create policy "pb_people anlegen"       on public.pb_people      for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_people ändern"        on public.pb_people      for update to authenticated using (public.pb_level() >= 3) with check (public.pb_level() >= 3);
create policy "pb_people löschen"       on public.pb_people      for delete to authenticated using (public.pb_level() >= 3);
create policy "pb_settings anlegen"     on public.pb_settings    for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_settings ändern"      on public.pb_settings    for update to authenticated using (public.pb_level() >= 3) with check (public.pb_level() >= 3);

-- Fotodateien im Speicher
drop policy if exists "pb-fotos lesen"     on storage.objects;
drop policy if exists "pb-fotos hochladen" on storage.objects;
drop policy if exists "pb-fotos ändern"    on storage.objects;
drop policy if exists "pb-fotos löschen"   on storage.objects;
create policy "pb-fotos lesen"     on storage.objects for select to authenticated using (bucket_id = 'pb-fotos' and public.pb_level() >= 1);
create policy "pb-fotos hochladen" on storage.objects for insert to authenticated with check (bucket_id = 'pb-fotos' and public.pb_level() >= 2);
create policy "pb-fotos ändern"    on storage.objects for update to authenticated using (bucket_id = 'pb-fotos' and public.pb_level() >= 2) with check (bucket_id = 'pb-fotos' and public.pb_level() >= 2);
create policy "pb-fotos löschen"   on storage.objects for delete to authenticated using (bucket_id = 'pb-fotos' and public.pb_level() >= 3);

-- ===================================================================== Live-Aktualisierung
do $$
declare t text;
begin
  foreach t in array array['pb_places','pb_people','pb_settings','pb_roles','pb_moves'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

notify pgrst, 'reload schema';
