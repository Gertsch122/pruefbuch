-- Prüfbuch PSA: Ausgabe an Standorte, Verleih und Wareneingang mit Lieferschein.
--   Ausgabe:      Teile werden sofort am anderen Standort gebucht; die Ausgabe bleibt als Eintrag in der Übersicht.
--   Verleih:      Teile an eine Person oder einen Standort verleihen (mit Rückgabedatum), später zurückbuchen.
--   Wareneingang: Lieferschein (Foto/PDF), Lieferant und Bestellnummer hinterlegen und zugebuchte Teile verknüpfen.
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Vorher muss rechte-orte.sql ausgeführt sein.

-- ===================================================================== Tabellen
create table if not exists public.pb_transfers (
  id           uuid primary key default gen_random_uuid(),
  no           bigint generated always as identity,
  kind         text not null check (kind in ('issue','loan','receipt')),
  from_place   uuid references public.pb_places(id) on delete set null,  -- Ausgabe/Verleih: von wo
  to_place     uuid references public.pb_places(id) on delete set null,  -- Ausgabe: Ziel; Verleih: an Standort; Wareneingang: wo eingelagert
  borrower     text not null default '',   -- Verleih: an wen (Person/Firma)
  supplier     text not null default '',   -- Wareneingang: Lieferant / Hersteller
  ref_no       text not null default '',   -- Wareneingang: Bestell- oder Lieferscheinnummer
  day          date not null default current_date,
  due          date,                        -- Verleih: Rückgabe bis
  notes        text not null default '',
  status       text not null default 'done' check (status in ('active','done')),
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  created_name text not null default '',
  done_at      timestamptz,
  done_name    text not null default ''
);
create unique index if not exists pb_transfers_no on public.pb_transfers (no);
create index if not exists pb_transfers_kind on public.pb_transfers (kind, status, created_at desc);

create table if not exists public.pb_transfer_items (
  transfer_id uuid not null references public.pb_transfers(id) on delete cascade,
  item_id     uuid not null references public.pb_items(id) on delete cascade,
  added_at    timestamptz not null default now(),
  from_text   text not null default '',     -- wo das Teil vorher war
  back_at     timestamptz,                   -- Verleih: zurückgebucht am
  back_name   text not null default '',
  primary key (transfer_id, item_id)
);
create index if not exists pb_transfer_items_item on public.pb_transfer_items (item_id);

-- Lieferscheine und andere Belege (Dateien im Speicher "pb-fotos" unter belege/)
create table if not exists public.pb_docs (
  id           uuid primary key default gen_random_uuid(),
  transfer_id  uuid not null references public.pb_transfers(id) on delete cascade,
  path         text not null unique,
  name         text not null default '',
  mime         text not null default '',
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
create index if not exists pb_docs_transfer on public.pb_docs (transfer_id);

-- Teil ist gerade verliehen (zeigt auf den Verleih)
alter table public.pb_items add column if not exists transfer_id uuid references public.pb_transfers(id) on delete set null;
create index if not exists pb_items_transfer on public.pb_items (transfer_id);

-- PDF-Lieferscheine erlauben (bis 20 MB)
update storage.buckets set file_size_limit = 20971520,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']
 where id = 'pb-fotos';

-- ===================================================================== Hilfsfunktionen
create or replace function public.pb_my_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(name, '') from public.pb_roles where user_id = auth.uid()),
                  auth.jwt() -> 'user_metadata' ->> 'name', auth.jwt() ->> 'email', '')
$$;

-- an wen verliehen: "Max Huber" oder "Wache Nord" oder beides
create or replace function public.pb_loan_to(b text, p uuid) returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(' · ', nullif(trim(b), ''), public.pb_place_path(p))
$$;

-- Verlauf: Ortswechsel mit Vermerk (z. B. "Ausgabe 12")
create or replace function public.pb_items_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare note text := nullif(current_setting('pb.note', true), '');
begin
  if tg_op = 'INSERT' or new.place_id is distinct from old.place_id or new.person_id is distinct from old.person_id then
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    values (new.id,
            case when tg_op = 'INSERT' then 'angelegt' else public.pb_where(old.place_id, old.person_id) end,
            public.pb_where(new.place_id, new.person_id) || coalesce(' · ' || note, ''),
            auth.uid(), public.pb_my_name());
  end if;
  return new;
end $$;

-- Verleih-Kennzeichen nur über Verleihen/Zurückbuchen ändern
create or replace function public.pb_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('pb.rpc', true), '') <> '1' then
    if public.pb_level() < 3 and (
         new.place_id is distinct from old.place_id or new.person_id is distinct from old.person_id
         or new.retired is distinct from old.retired) then
      raise exception 'Nur Admins dürfen Ort, Person oder Ausmustern ändern' using errcode = '42501';
    end if;
    if new.transfer_id is distinct from old.transfer_id then
      raise exception 'Verleih nur über Verleihen bzw. Zurückbuchen ändern' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pb_items_guard on public.pb_items;
create trigger pb_items_guard before update on public.pb_items
  for each row execute function public.pb_items_guard();

create or replace function public.pb_items_guard_ins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.transfer_id := null; end if;
  return new;
end $$;
drop trigger if exists pb_items_guard_ins on public.pb_items;
create trigger pb_items_guard_ins before insert on public.pb_items
  for each row execute function public.pb_items_guard_ins();

-- Wareneingänge legt man direkt an; Ausgabe und Verleih nur über die Funktionen unten
create or replace function public.pb_transfers_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare rpc boolean := coalesce(current_setting('pb.rpc', true), '') = '1';
begin
  if auth.uid() is null or rpc then return new; end if;
  if tg_op = 'INSERT' then
    if new.kind <> 'receipt' then
      raise exception 'Ausgabe und Verleih über die App-Funktionen buchen' using errcode = '42501';
    end if;
    new.status := 'done'; new.created_by := auth.uid(); new.created_name := public.pb_my_name();
    new.done_at := null; new.done_name := '';
    return new;
  end if;
  if new.kind is distinct from old.kind or new.status is distinct from old.status
     or new.created_by is distinct from old.created_by or new.no is distinct from old.no then
    raise exception 'Art und Status können nicht direkt geändert werden' using errcode = '42501';
  end if;
  if old.kind = 'issue' and (new.to_place is distinct from old.to_place or new.from_place is distinct from old.from_place) then
    raise exception 'Ziel einer Ausgabe kann nicht nachträglich geändert werden' using errcode = '42501';
  end if;
  if old.kind = 'loan' and (new.to_place is distinct from old.to_place or new.borrower is distinct from old.borrower)
     and trim(new.borrower) = '' and new.to_place is null then
    raise exception 'Bitte angeben, an wen verliehen wurde' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists pb_transfers_guard on public.pb_transfers;
create trigger pb_transfers_guard before insert or update on public.pb_transfers
  for each row execute function public.pb_transfers_guard();

-- Teile direkt verknüpfen/entfernen nur bei Wareneingängen
create or replace function public.pb_transfer_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null or coalesce(current_setting('pb.rpc', true), '') = '1' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.pb_items where id = old.item_id)
       or not exists (select 1 from public.pb_transfers where id = old.transfer_id) then
      return old;  -- Teil oder Vorgang wird gerade gelöscht
    end if;
    select kind into k from public.pb_transfers where id = old.transfer_id;
  else
    select kind into k from public.pb_transfers where id = new.transfer_id;
  end if;
  if k is distinct from 'receipt' then
    raise exception 'Ausgabe und Verleih über die App-Funktionen buchen' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then new.back_at := null; new.back_name := ''; return new; end if;
  if tg_op = 'UPDATE' then
    if new.transfer_id is distinct from old.transfer_id or new.item_id is distinct from old.item_id then
      raise exception 'Nicht erlaubt' using errcode = '42501';
    end if;
    return new;
  end if;
  return old;
end $$;
drop trigger if exists pb_transfer_items_guard on public.pb_transfer_items;
create trigger pb_transfer_items_guard before insert or update or delete on public.pb_transfer_items
  for each row execute function public.pb_transfer_items_guard();

-- ===================================================================== Ausgeben an Standort
-- Teile werden sofort am Ziel gebucht. Rückgabe: Nummer der Ausgabe.
create or replace function public.pb_issue(ids uuid[], target uuid, note text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tno bigint; busy text; src uuid;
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
    raise exception 'Verliehen oder ausgemustert: %', busy using errcode = '23514';
  end if;
  select place_id into src from public.pb_items where id = any(ids) and place_id is not null
   group by place_id order by count(*) desc limit 1;

  perform set_config('pb.rpc', '1', true);
  insert into public.pb_transfers (kind, from_place, to_place, notes, status, created_by, created_name)
  values ('issue', src, target, coalesce(note, ''), 'done', auth.uid(), public.pb_my_name())
  returning id, no into tid, tno;
  insert into public.pb_transfer_items (transfer_id, item_id, from_text)
  select tid, i.id, public.pb_where(i.place_id, i.person_id) from public.pb_items i where i.id = any(ids);
  perform set_config('pb.note', 'Ausgabe ' || tno, true);
  update public.pb_items set place_id = target, person_id = null where id = any(ids);
  -- Teile, die schon dort lagen, trotzdem im Verlauf vermerken
  insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
  select x.item_id, x.from_text, x.from_text || ' · Ausgabe ' || tno, auth.uid(), public.pb_my_name()
    from public.pb_transfer_items x where x.transfer_id = tid and x.from_text = public.pb_where(target, null);
  perform set_config('pb.note', '', true);
  perform set_config('pb.rpc', '', true);
  return tno;
end $$;

-- ===================================================================== Verleihen
-- an eine Person/Firma (who) und/oder einen Standort (at). Teile bleiben in ihrem Bestand, sind aber als verliehen markiert.
create or replace function public.pb_loan(ids uuid[], who text, at uuid default null, until date default null, note text default '')
returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tno bigint; busy text; src uuid; label text;
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen Teile verleihen' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then raise exception 'Keine Teile ausgewählt' using errcode = '23514'; end if;
  if trim(coalesce(who, '')) = '' and at is null then
    raise exception 'Bitte angeben, an wen verliehen wird' using errcode = '23514';
  end if;
  if at is not null and not exists (select 1 from public.pb_places where id = at) then
    raise exception 'Standort nicht gefunden' using errcode = '23514';
  end if;
  if (select count(*) from public.pb_items where id = any(ids)) <> (select count(distinct x) from unnest(ids) x) then
    raise exception 'Teil nicht gefunden' using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and (transfer_id is not null or retired);
  if busy is not null then
    raise exception 'Schon verliehen oder ausgemustert: %', busy using errcode = '23514';
  end if;
  select place_id into src from public.pb_items where id = any(ids) and place_id is not null
   group by place_id order by count(*) desc limit 1;
  label := public.pb_loan_to(who, at);

  perform set_config('pb.rpc', '1', true);
  insert into public.pb_transfers (kind, from_place, to_place, borrower, due, notes, status, created_by, created_name)
  values ('loan', src, at, trim(coalesce(who, '')), until, coalesce(note, ''), 'active', auth.uid(), public.pb_my_name())
  returning id, no into tid, tno;
  insert into public.pb_transfer_items (transfer_id, item_id, from_text)
  select tid, i.id, public.pb_where(i.place_id, i.person_id) from public.pb_items i where i.id = any(ids);
  insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
  select i.id, public.pb_where(i.place_id, i.person_id), 'Verliehen an ' || label || ' (Verleih ' || tno || ')',
         auth.uid(), public.pb_my_name()
    from public.pb_items i where i.id = any(ids);
  update public.pb_items set transfer_id = tid where id = any(ids);
  perform set_config('pb.rpc', '', true);
  return tno;
end $$;

-- ===================================================================== Zurückbuchen
-- ids leer = alle noch verliehenen Teile dieses Verleihs. place: statt an den alten Ort an diesen Ort zurück (nur Admins).
create or replace function public.pb_loan_return(t uuid, ids uuid[] default null, place uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare tr public.pb_transfers; n int := 0; rec record; who text := public.pb_my_name(); label text;
begin
  if public.pb_level() < 2 then raise exception 'Dafür fehlen dir die Rechte' using errcode = '42501'; end if;
  if place is not null and public.pb_level() < 3 then
    raise exception 'Nur Admins dürfen einen anderen Ort wählen' using errcode = '42501';
  end if;
  if place is not null and not exists (select 1 from public.pb_places where id = place) then
    raise exception 'Ort nicht gefunden';
  end if;
  select * into tr from public.pb_transfers where id = t and kind = 'loan' for update;
  if not found then raise exception 'Verleih nicht gefunden'; end if;
  label := 'Verleih ' || tr.no || ' zurück';

  perform set_config('pb.rpc', '1', true);
  for rec in
    select i.id, i.place_id, i.person_id from public.pb_transfer_items x join public.pb_items i on i.id = x.item_id
     where x.transfer_id = t and x.back_at is null and (ids is null or x.item_id = any(ids))
  loop
    n := n + 1;
    if place is not null and (rec.place_id is distinct from place or rec.person_id is not null) then
      perform set_config('pb.note', label, true);
      update public.pb_items set transfer_id = null, place_id = place, person_id = null where id = rec.id;
      perform set_config('pb.note', '', true);
    else
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rec.id, 'Verliehen an ' || public.pb_loan_to(tr.borrower, tr.to_place),
              public.pb_where(rec.place_id, rec.person_id) || ' · ' || label, auth.uid(), who);
      update public.pb_items set transfer_id = null where id = rec.id and transfer_id = t;
    end if;
    update public.pb_transfer_items set back_at = now(), back_name = who where transfer_id = t and item_id = rec.id;
  end loop;
  if tr.status = 'active' and not exists (select 1 from public.pb_transfer_items where transfer_id = t and back_at is null) then
    update public.pb_transfers set status = 'done', done_at = now(), done_name = who where id = t;
  end if;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- ===================================================================== Zugriffsregeln
grant select, insert, update, delete on public.pb_transfers, public.pb_transfer_items, public.pb_docs to authenticated;
revoke all on public.pb_transfers, public.pb_transfer_items, public.pb_docs from anon;
revoke execute on function public.pb_my_name(), public.pb_loan_to(text, uuid), public.pb_issue(uuid[], uuid, text),
  public.pb_loan(uuid[], text, uuid, date, text), public.pb_loan_return(uuid, uuid[], uuid) from public, anon;
grant execute on function public.pb_my_name(), public.pb_loan_to(text, uuid), public.pb_issue(uuid[], uuid, text),
  public.pb_loan(uuid[], text, uuid, date, text), public.pb_loan_return(uuid, uuid[], uuid) to authenticated;

alter table public.pb_transfers      enable row level security;
alter table public.pb_transfer_items enable row level security;
alter table public.pb_docs           enable row level security;

do $$
declare t text;
begin
  foreach t in array array['pb_transfers','pb_transfer_items','pb_docs'] loop
    execute format('drop policy if exists "%s lesen" on public.%I', t, t);
    execute format('drop policy if exists "%s anlegen" on public.%I', t, t);
    execute format('drop policy if exists "%s ändern" on public.%I', t, t);
    execute format('drop policy if exists "%s löschen" on public.%I', t, t);
  end loop;
end $$;

create policy "pb_transfers lesen"        on public.pb_transfers      for select to authenticated using (public.pb_level() >= 1);
create policy "pb_transfers anlegen"      on public.pb_transfers      for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_transfers ändern"       on public.pb_transfers      for update to authenticated using (public.pb_level() >= 3) with check (public.pb_level() >= 3);
create policy "pb_transfers löschen"      on public.pb_transfers      for delete to authenticated using (public.pb_level() >= 3 and kind = 'receipt');
create policy "pb_transfer_items lesen"   on public.pb_transfer_items for select to authenticated using (public.pb_level() >= 1);
create policy "pb_transfer_items anlegen" on public.pb_transfer_items for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_transfer_items ändern"  on public.pb_transfer_items for update to authenticated using (public.pb_level() >= 3) with check (public.pb_level() >= 3);
create policy "pb_transfer_items löschen" on public.pb_transfer_items for delete to authenticated using (public.pb_level() >= 3);
create policy "pb_docs lesen"             on public.pb_docs           for select to authenticated using (public.pb_level() >= 1);
create policy "pb_docs anlegen"           on public.pb_docs           for insert to authenticated with check (public.pb_level() >= 3);
create policy "pb_docs löschen"           on public.pb_docs           for delete to authenticated using (public.pb_level() >= 3);

-- ===================================================================== Live-Aktualisierung
do $$
declare t text;
begin
  foreach t in array array['pb_transfers','pb_transfer_items','pb_docs'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

notify pgrst, 'reload schema';
