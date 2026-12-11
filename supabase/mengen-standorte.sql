-- Prüfbuch PSA: Mengenartikel und Rechte je Standort.
--   Mengenartikel: Teile ohne eigene Seriennummer (z. B. Handschuhe, Karabiner im Karton) mit Stückzahl.
--                  Ein Code, ein Bestand je Ort. Zubuchen, Entnehmen, Ausgeben und Verleihen von Teilmengen.
--   Standorte:     Der Hauptadmin kann Personen auf einen oder mehrere Standorte beschränken. Sie sehen und
--                  bearbeiten dann nur Teile dort (und Teile, die gerade zu ihnen unterwegs sind). Ansehen
--                  können sie alle Standorte, außer der Hauptadmin blendet andere Standorte aus.
--   Einräumen:     Angekommene Teile am Ziel-Standort auf Unterorte verteilen (auch mit "Schreiben").
--                  Ohne Eintrag gilt wie bisher: alle Standorte. Der Hauptadmin sieht immer alles.
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Vorher müssen rechte-orte.sql, ausgabe-verleih.sql und lieferung-bestaetigen.sql ausgeführt sein.
-- Wichtig: Wird eine der älteren Dateien später noch einmal ausgeführt, danach auch diese Datei erneut ausführen.

-- ===================================================================== Mengenartikel: Spalten
-- qty leer = Einzelteil (wie bisher), Zahl = Mengenartikel mit diesem Bestand
alter table public.pb_items add column if not exists qty integer;
do $$ begin
  alter table public.pb_items add constraint pb_items_qty_check check (qty is null or qty >= 0);
exception when duplicate_object then null; end $$;
alter table public.pb_transfer_items add column if not exists qty integer;  -- ausgegebene/verliehene Stückzahl

-- Etikett-Code: Einzelteile eindeutig; Mengenartikel einmal je Ort (gleicher Code in HQ und Linz erlaubt)
drop index if exists public.pb_items_tag_key;
create unique index if not exists pb_items_tag_single on public.pb_items (lower(tag)) where qty is null;
create unique index if not exists pb_items_tag_stock on public.pb_items
  (lower(tag), coalesce(place_id, person_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where qty is not null and transfer_id is null;
create index if not exists pb_items_tag_idx on public.pb_items (lower(tag));

create or replace function public.pb_items_tag_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.pb_items o
              where lower(o.tag) = lower(new.tag) and o.id <> new.id and (o.qty is null) <> (new.qty is null)) then
    raise exception 'Dieser Etikett-Code ist bereits vergeben' using errcode = '23505';
  end if;
  return new;
end $$;
drop trigger if exists pb_items_tag_check on public.pb_items;
create trigger pb_items_tag_check before insert or update of tag, qty on public.pb_items
  for each row execute function public.pb_items_tag_check();

-- ===================================================================== Verlauf: Ortswechsel und Bestandsänderungen
create or replace function public.pb_items_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare note text := nullif(current_setting('pb.note', true), '');
begin
  if tg_op = 'INSERT' and coalesce(current_setting('pb.split', true), '') = '1' then return new; end if;
  if tg_op = 'INSERT' or new.place_id is distinct from old.place_id or new.person_id is distinct from old.person_id then
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    values (new.id,
            case when tg_op = 'INSERT' then 'angelegt' else public.pb_where(old.place_id, old.person_id) end,
            public.pb_where(new.place_id, new.person_id)
              || case when new.qty is not null then ' · ' || new.qty || ' Stück' else '' end
              || coalesce(' · ' || note, ''),
            auth.uid(), public.pb_my_name());
  elsif new.qty is distinct from old.qty then
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    values (new.id,
            case when old.qty is null then 'Einzelteil' else 'Bestand ' || old.qty end,
            case when new.qty is null then 'Einzelteil' else 'Bestand ' || new.qty end
              || case when old.qty is not null and new.qty is not null
                      then ' (' || case when new.qty > old.qty then '+' else '' end || (new.qty - old.qty) || ')' else '' end
              || coalesce(' · ' || note, ''),
            auth.uid(), public.pb_my_name());
  end if;
  return new;
end $$;

-- Wer nur "Schreiben" darf: Ort, Person, Ausmustern nicht; Bestand nur über Zubuchen/Entnehmen
create or replace function public.pb_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('pb.rpc', true), '') <> '1' then
    if public.pb_level() < 3 and (
         new.place_id is distinct from old.place_id or new.person_id is distinct from old.person_id
         or new.retired is distinct from old.retired) then
      raise exception 'Nur Admins dürfen Ort, Person oder Ausmustern ändern' using errcode = '42501';
    end if;
    if public.pb_level() < 3 and new.qty is distinct from old.qty then
      raise exception 'Bestand bitte über Zubuchen oder Entnehmen ändern' using errcode = '42501';
    end if;
    if new.transfer_id is distinct from old.transfer_id then
      raise exception 'Verleih nur über Verleihen bzw. Zurückbuchen ändern' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.pb_items_guard_ins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('pb.rpc', true), '') <> '1' then new.transfer_id := null; end if;
  return new;
end $$;

-- ===================================================================== Rechte je Standort
create table if not exists public.pb_user_places (
  user_id    uuid not null references auth.users(id) on delete cascade,
  place_id   uuid not null references public.pb_places(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, place_id)
);
create index if not exists pb_user_places_place on public.pb_user_places (place_id);

-- Ist die angemeldete Person auf bestimmte Standorte beschränkt? (Hauptadmin nie)
create or replace function public.pb_limited() returns boolean
language sql stable security definer set search_path = public as $$
  select public.pb_level() < 4 and exists (select 1 from public.pb_user_places where user_id = auth.uid())
$$;

-- Ort liegt in einem der eigenen Standorte (oder keine Beschränkung)
create or replace function public.pb_place_ok(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.pb_limited()
      or (p is not null and exists (select 1 from public.pb_user_places u
                                     where u.user_id = auth.uid() and u.place_id in (select public.pb_place_chain(p))))
$$;

-- Teile ohne Ort (z. B. persönlich zugewiesen) bleiben für alle sichtbar und bearbeitbar
create or replace function public.pb_place_w(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is null or public.pb_place_ok(p)
$$;

-- Sichtbar: eigener Standort oder gerade dorthin unterwegs / verliehen
create or replace function public.pb_item_ok(place uuid, transfer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pb_place_w(place)
      or (transfer is not null and exists (select 1 from public.pb_transfers t
                                            where t.id = transfer and t.status = 'active' and t.to_place is not null
                                              and public.pb_place_ok(t.to_place)))
$$;

-- Sehen Beschränkte auch die anderen Standorte? Standard: ja (nur ansehen). Einstellung "hide_other_places":
--   true/false (für alle) oder {"hide": true/false, "u": {"<user-id>": "own" | "all"}} (je Person abweichend)
create or replace function public.pb_hide_others() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select case value->'u'->>(auth.uid()::text)
                            when 'own' then true
                            when 'all' then false
                            else value = 'true'::jsonb or coalesce(value->>'hide', '') = 'true' end
                   from public.pb_settings where key = 'hide_other_places'), false)
$$;
-- Lesen: alles, außer der Hauptadmin hat "andere Standorte ausblenden" eingeschaltet
create or replace function public.pb_item_r(place uuid, transfer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.pb_hide_others() or public.pb_item_ok(place, transfer)
$$;
-- Schreiben am Teil (Prüfung, Fotos): nur eigene Standorte
create or replace function public.pb_item_w(item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pb_items i where i.id = item and public.pb_item_ok(i.place_id, i.transfer_id))
$$;

-- Lieferungen bestätigen: zusätzlich nur an eigene Standorte
create or replace function public.pb_can_receive(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pb_level() >= 4
      or (public.pb_level() >= 2 and public.pb_place_ok(p) and (
            exists (select 1 from public.pb_place_staff s where s.user_id = auth.uid() and s.place_id in (select public.pb_place_chain(p)))
         or not exists (select 1 from public.pb_place_staff s where s.place_id in (select public.pb_place_chain(p)))))
$$;

-- Beschränkte Admins dürfen Orte nur innerhalb ihrer Standorte verschieben
create or replace function public.pb_places_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.parent_id is distinct from old.parent_id
     and public.pb_limited() and not public.pb_place_ok(new.parent_id) then
    raise exception 'Nur innerhalb deiner Standorte verschieben' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists pb_places_limit on public.pb_places;
create trigger pb_places_limit before update on public.pb_places
  for each row execute function public.pb_places_limit();

-- ===================================================================== Interne Hilfen für Mengen
-- Teilmenge abspalten: neue Zeile mit n Stück (gleiche Daten). Gibt die Zeile zurück, die bewegt wird.
create or replace function public.pb_split(src uuid, n int, tid uuid, at uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.pb_items; nid uuid := gen_random_uuid();
begin
  select * into r from public.pb_items where id = src for update;
  if r.qty is null or n is null or n >= r.qty then return src; end if;
  if n < 1 then raise exception 'Menge muss mindestens 1 sein' using errcode = '23514'; end if;
  update public.pb_items set qty = qty - n where id = src;
  perform set_config('pb.split', '1', true);
  insert into public.pb_items
  select * from jsonb_populate_record(null::public.pb_items, to_jsonb(r) || jsonb_build_object(
    'id', nid, 'qty', n, 'transfer_id', tid, 'created_at', now(), 'updated_at', now(),
    'place_id', coalesce(at, r.place_id), 'person_id', case when at is null then r.person_id end));
  perform set_config('pb.split', '', true);
  return nid;
end $$;

-- Mengen-Zeile an einem Ort einbuchen: gibt es dort den Artikel schon, wird zusammengezählt.
create or replace function public.pb_merge(row_id uuid, at uuid, note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.pb_items; tgt uuid;
begin
  select * into r from public.pb_items where id = row_id for update;
  if not found then return null; end if;
  if at is not null then
    select id into tgt from public.pb_items
     where id <> row_id and qty is not null and transfer_id is null and lower(tag) = lower(r.tag)
       and place_id = at and person_id is null
     limit 1 for update;
  end if;
  perform set_config('pb.note', coalesce(nullif(note, ''), ''), true);
  if tgt is null then
    if at is not null and (r.place_id is distinct from at or r.person_id is not null) then
      update public.pb_items set transfer_id = null, place_id = at, person_id = null where id = row_id;
    else
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (row_id, public.pb_where(r.place_id, r.person_id),
              public.pb_where(r.place_id, r.person_id) || ' · ' || r.qty || ' Stück' || coalesce(' · ' || nullif(note, ''), ''),
              auth.uid(), public.pb_my_name());
      update public.pb_items set transfer_id = null where id = row_id;
    end if;
    perform set_config('pb.note', '', true);
    return row_id;
  end if;
  update public.pb_items set qty = qty + r.qty where id = tgt;
  perform set_config('pb.note', '', true);
  -- Verlauf, Fotos, Prüfungen und Vorgänge der zusammengeführten Zeile übernehmen
  update public.pb_moves set item_id = tgt where item_id = row_id;
  update public.pb_photos set item_id = tgt where item_id = row_id;
  update public.pb_inspections set item_id = tgt where item_id = row_id;
  update public.pb_transfer_items a set qty = coalesce(a.qty, 0) + coalesce(b.qty, 0)
    from public.pb_transfer_items b
   where b.item_id = row_id and a.item_id = tgt and a.transfer_id = b.transfer_id;
  delete from public.pb_transfer_items b
   where b.item_id = row_id and exists (select 1 from public.pb_transfer_items a where a.item_id = tgt and a.transfer_id = b.transfer_id);
  update public.pb_transfer_items set item_id = tgt where item_id = row_id;
  delete from public.pb_items where id = row_id;
  return tgt;
end $$;

-- ===================================================================== Zubuchen / Entnehmen / Zählen
-- delta: +50 zubuchen, -3 entnehmen. absolute = true: Bestand auf delta setzen (z. B. nach Zählung).
create or replace function public.pb_qty(item uuid, delta int, absolute boolean default false, note text default '') returns int
language plpgsql security definer set search_path = public as $$
declare r public.pb_items; nq int;
begin
  if public.pb_level() < 2 then raise exception 'Dafür fehlen dir die Rechte' using errcode = '42501'; end if;
  select * into r from public.pb_items where id = item for update;
  if not found then raise exception 'Teil nicht gefunden' using errcode = '23514'; end if;
  if r.qty is null then raise exception 'Das ist kein Mengenartikel' using errcode = '23514'; end if;
  if r.transfer_id is not null then raise exception 'Diese Menge ist gerade unterwegs oder verliehen' using errcode = '23514'; end if;
  if not public.pb_place_w(r.place_id) then raise exception 'Dafür fehlen dir die Rechte (anderer Standort)' using errcode = '42501'; end if;
  nq := case when absolute then delta else r.qty + delta end;
  if nq is null or nq < 0 then raise exception 'Nur noch % Stück da', r.qty using errcode = '23514'; end if;
  perform set_config('pb.rpc', '1', true);
  perform set_config('pb.note', coalesce(trim(note), ''), true);
  update public.pb_items set qty = nq where id = item;
  perform set_config('pb.note', '', true);
  perform set_config('pb.rpc', '', true);
  return nq;
end $$;

-- Teilmenge umlagern (n Stück an Ort "at"). Gibt die Zeile am Ziel zurück.
create or replace function public.pb_bulk_move(item uuid, n int, at uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.pb_items; tgt uuid; rid uuid;
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen umlagern' using errcode = '42501'; end if;
  if at is null or not exists (select 1 from public.pb_places where id = at) then raise exception 'Ort nicht gefunden' using errcode = '23514'; end if;
  select * into r from public.pb_items where id = item for update;
  if not found then raise exception 'Teil nicht gefunden' using errcode = '23514'; end if;
  if r.qty is null then raise exception 'Das ist kein Mengenartikel' using errcode = '23514'; end if;
  if r.transfer_id is not null then raise exception 'Diese Menge ist gerade unterwegs oder verliehen' using errcode = '23514'; end if;
  if not public.pb_place_w(r.place_id) or not public.pb_place_ok(at) then
    raise exception 'Dafür fehlen dir die Rechte (anderer Standort)' using errcode = '42501';
  end if;
  if n is null or n < 1 or n > r.qty then raise exception 'Nur % Stück da', r.qty using errcode = '23514'; end if;
  if r.place_id = at and r.person_id is null then return r.id; end if;
  perform set_config('pb.rpc', '1', true);
  if n = r.qty then
    rid := public.pb_merge(r.id, at, 'umgelagert');
  else
    select id into tgt from public.pb_items
     where id <> r.id and qty is not null and transfer_id is null and lower(tag) = lower(r.tag) and place_id = at and person_id is null
     limit 1 for update;
    perform set_config('pb.note', n || ' Stück nach ' || public.pb_place_path(at), true);
    if tgt is not null then
      update public.pb_items set qty = qty - n where id = r.id;
      perform set_config('pb.note', n || ' Stück von ' || public.pb_where(r.place_id, r.person_id), true);
      update public.pb_items set qty = qty + n where id = tgt;
      rid := tgt;
    else
      rid := public.pb_split(r.id, n, null, at);
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rid, public.pb_where(r.place_id, r.person_id), public.pb_where(at, null) || ' · ' || n || ' Stück',
              auth.uid(), public.pb_my_name());
    end if;
    perform set_config('pb.note', '', true);
  end if;
  perform set_config('pb.rpc', '', true);
  return rid;
end $$;

-- ===================================================================== Ausgeben (mit Mengen)
drop function if exists public.pb_issue(uuid[], uuid, text, boolean);
create or replace function public.pb_issue(ids uuid[], target uuid, note text default '', confirm boolean default false,
                                           qtys int[] default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tno bigint; busy text; src uuid; who text := public.pb_my_name(); r public.pb_items; k int; n int; rid uuid; ft text;
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen Teile ausgeben' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then raise exception 'Keine Teile ausgewählt' using errcode = '23514'; end if;
  if target is null or not exists (select 1 from public.pb_places where id = target) then
    raise exception 'Bitte Ziel-Standort wählen' using errcode = '23514';
  end if;
  if (select count(*) from public.pb_items where id = any(ids)) <> (select count(distinct x) from unnest(ids) x)
     or cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then
    raise exception 'Teil nicht gefunden' using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and (transfer_id is not null or retired);
  if busy is not null then
    raise exception 'Verliehen, unterwegs oder ausgemustert: %', busy using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and not public.pb_place_w(place_id);
  if busy is not null then
    raise exception 'Dafür fehlen dir die Rechte (anderer Standort): %', busy using errcode = '42501';
  end if;
  for k in 1 .. cardinality(ids) loop
    select * into r from public.pb_items where id = ids[k];
    n := case when qtys is not null and cardinality(qtys) >= k then qtys[k] end;
    if r.qty is not null and (r.qty < 1 or (n is not null and (n < 1 or n > r.qty))) then
      raise exception '%: nur % Stück da', coalesce(nullif(r.name, ''), r.tag), r.qty using errcode = '23514';
    end if;
  end loop;
  select place_id into src from public.pb_items where id = any(ids) and place_id is not null
   group by place_id order by count(*) desc limit 1;

  perform set_config('pb.rpc', '1', true);
  insert into public.pb_transfers (kind, from_place, to_place, notes, status, created_by, created_name)
  values ('issue', src, target, coalesce(note, ''), case when confirm then 'active' else 'done' end, auth.uid(), who)
  returning id, no into tid, tno;

  for k in 1 .. cardinality(ids) loop
    select * into r from public.pb_items where id = ids[k] for update;
    n := case when r.qty is null then null
              else coalesce(case when qtys is not null and cardinality(qtys) >= k then qtys[k] end, r.qty) end;
    ft := public.pb_where(r.place_id, r.person_id);
    if n is not null and n < r.qty then
      perform set_config('pb.note', 'Ausgabe ' || tno || ': ' || n || ' Stück nach ' || public.pb_place_path(target), true);
      rid := public.pb_split(r.id, n, tid);
      perform set_config('pb.note', '', true);
    else
      rid := r.id;
    end if;
    insert into public.pb_transfer_items (transfer_id, item_id, from_text, qty) values (tid, rid, ft, n);

    if confirm then
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rid, ft || case when n is not null then ' · ' || n || ' Stück' else '' end,
              'Unterwegs nach ' || public.pb_place_path(target) || ' (Ausgabe ' || tno || ')', auth.uid(), who);
      update public.pb_items set transfer_id = tid where id = rid;
    else
      update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'received'
       where transfer_id = tid and item_id = rid;
      if r.qty is not null then
        perform public.pb_merge(rid, target, 'Ausgabe ' || tno);
      elsif r.place_id is distinct from target or r.person_id is not null then
        perform set_config('pb.note', 'Ausgabe ' || tno, true);
        update public.pb_items set place_id = target, person_id = null where id = rid;
        perform set_config('pb.note', '', true);
      else
        insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
        values (rid, ft, ft || ' · Ausgabe ' || tno, auth.uid(), who);
      end if;
    end if;
  end loop;
  perform set_config('pb.rpc', '', true);
  return tno;
end $$;

-- ===================================================================== Empfang bestätigen (mit Mengen)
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
    select i.id, i.place_id, i.person_id, i.qty from public.pb_transfer_items x join public.pb_items i on i.id = x.item_id
     where x.transfer_id = t and x.back_at is null and (ids is null or x.item_id = any(ids))
  loop
    n := n + 1;
    update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'received' where transfer_id = t and item_id = rec.id;
    if rec.qty is not null then
      perform public.pb_merge(rec.id, tr.to_place, 'Ausgabe ' || tr.no || ' angekommen, bestätigt von ' || who);
    elsif rec.place_id is distinct from tr.to_place or rec.person_id is not null then
      perform set_config('pb.note', 'Ausgabe ' || tr.no || ' angekommen, bestätigt von ' || who, true);
      update public.pb_items set transfer_id = null, place_id = tr.to_place, person_id = null where id = rec.id;
      perform set_config('pb.note', '', true);
    else
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rec.id, 'Unterwegs', public.pb_where(rec.place_id, rec.person_id) || ' · Ausgabe ' || tr.no || ' angekommen', auth.uid(), who);
      update public.pb_items set transfer_id = null where id = rec.id;
    end if;
  end loop;
  if not exists (select 1 from public.pb_transfer_items where transfer_id = t and back_at is null) then
    update public.pb_transfers set status = 'done', done_at = now(), done_name = who where id = t;
  end if;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- ===================================================================== Zurücknehmen (mit Mengen)
create or replace function public.pb_issue_cancel(t uuid, ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare tr public.pb_transfers; n int := 0; rec record; who text := public.pb_my_name();
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen Ausgaben zurücknehmen' using errcode = '42501'; end if;
  select * into tr from public.pb_transfers where id = t and kind = 'issue' for update;
  if not found then raise exception 'Ausgabe nicht gefunden'; end if;
  if tr.status <> 'active' then raise exception 'Diese Ausgabe ist schon abgeschlossen' using errcode = '23514'; end if;
  if public.pb_limited() and not public.pb_place_w(tr.from_place) and tr.created_by is distinct from auth.uid() then
    raise exception 'Dafür fehlen dir die Rechte (anderer Standort)' using errcode = '42501';
  end if;
  perform set_config('pb.rpc', '1', true);
  for rec in
    select i.id, i.place_id, i.person_id, i.qty from public.pb_transfer_items x join public.pb_items i on i.id = x.item_id
     where x.transfer_id = t and x.back_at is null and (ids is null or x.item_id = any(ids))
  loop
    n := n + 1;
    update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'cancelled' where transfer_id = t and item_id = rec.id;
    if rec.qty is not null then
      perform public.pb_merge(rec.id, rec.place_id, 'Ausgabe ' || tr.no || ' zurückgenommen');
    else
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rec.id, 'Unterwegs nach ' || coalesce(public.pb_place_path(tr.to_place), '?'),
              public.pb_where(rec.place_id, rec.person_id) || ' · Ausgabe ' || tr.no || ' zurückgenommen', auth.uid(), who);
      update public.pb_items set transfer_id = null where id = rec.id and transfer_id = t;
    end if;
  end loop;
  if not exists (select 1 from public.pb_transfer_items where transfer_id = t and back_at is null) then
    update public.pb_transfers set status = 'done', done_at = now(), done_name = who where id = t;
  end if;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- ===================================================================== Verleihen (mit Mengen)
drop function if exists public.pb_loan(uuid[], text, uuid, date, text);
create or replace function public.pb_loan(ids uuid[], who text, at uuid default null, until date default null, note text default '',
                                          qtys int[] default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tno bigint; busy text; src uuid; label text; me text := public.pb_my_name(); r public.pb_items; k int; n int; rid uuid; ft text;
begin
  if public.pb_level() < 3 then raise exception 'Nur Admins dürfen Teile verleihen' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then raise exception 'Keine Teile ausgewählt' using errcode = '23514'; end if;
  if trim(coalesce(who, '')) = '' and at is null then
    raise exception 'Bitte angeben, an wen verliehen wird' using errcode = '23514';
  end if;
  if at is not null and not exists (select 1 from public.pb_places where id = at) then
    raise exception 'Standort nicht gefunden' using errcode = '23514';
  end if;
  if (select count(*) from public.pb_items where id = any(ids)) <> (select count(distinct x) from unnest(ids) x)
     or cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then
    raise exception 'Teil nicht gefunden' using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and (transfer_id is not null or retired);
  if busy is not null then
    raise exception 'Schon verliehen oder ausgemustert: %', busy using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and not public.pb_place_w(place_id);
  if busy is not null then
    raise exception 'Dafür fehlen dir die Rechte (anderer Standort): %', busy using errcode = '42501';
  end if;
  for k in 1 .. cardinality(ids) loop
    select * into r from public.pb_items where id = ids[k];
    n := case when qtys is not null and cardinality(qtys) >= k then qtys[k] end;
    if r.qty is not null and (r.qty < 1 or (n is not null and (n < 1 or n > r.qty))) then
      raise exception '%: nur % Stück da', coalesce(nullif(r.name, ''), r.tag), r.qty using errcode = '23514';
    end if;
  end loop;
  select place_id into src from public.pb_items where id = any(ids) and place_id is not null
   group by place_id order by count(*) desc limit 1;
  label := public.pb_loan_to(who, at);

  perform set_config('pb.rpc', '1', true);
  insert into public.pb_transfers (kind, from_place, to_place, borrower, due, notes, status, created_by, created_name)
  values ('loan', src, at, trim(coalesce(who, '')), until, coalesce(note, ''), 'active', auth.uid(), me)
  returning id, no into tid, tno;
  for k in 1 .. cardinality(ids) loop
    select * into r from public.pb_items where id = ids[k] for update;
    n := case when r.qty is null then null
              else coalesce(case when qtys is not null and cardinality(qtys) >= k then qtys[k] end, r.qty) end;
    ft := public.pb_where(r.place_id, r.person_id);
    if n is not null and n < r.qty then
      perform set_config('pb.note', 'Verleih ' || tno || ': ' || n || ' Stück an ' || label, true);
      rid := public.pb_split(r.id, n, tid);
      perform set_config('pb.note', '', true);
    else
      rid := r.id;
    end if;
    insert into public.pb_transfer_items (transfer_id, item_id, from_text, qty) values (tid, rid, ft, n);
    insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
    values (rid, ft || case when n is not null then ' · ' || n || ' Stück' else '' end,
            'Verliehen an ' || label || ' (Verleih ' || tno || ')', auth.uid(), me);
    update public.pb_items set transfer_id = tid where id = rid;
  end loop;
  perform set_config('pb.rpc', '', true);
  return tno;
end $$;

-- ===================================================================== Zurückbuchen (mit Mengen)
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
  if place is not null and not public.pb_place_ok(place) then
    raise exception 'Dafür fehlen dir die Rechte (anderer Standort)' using errcode = '42501';
  end if;
  select * into tr from public.pb_transfers where id = t and kind = 'loan' for update;
  if not found then raise exception 'Verleih nicht gefunden'; end if;
  if public.pb_limited() and not public.pb_place_w(tr.from_place) and not public.pb_place_w(tr.to_place) then
    raise exception 'Dafür fehlen dir die Rechte (anderer Standort)' using errcode = '42501';
  end if;
  label := 'Verleih ' || tr.no || ' zurück';

  perform set_config('pb.rpc', '1', true);
  for rec in
    select i.id, i.place_id, i.person_id, i.qty from public.pb_transfer_items x join public.pb_items i on i.id = x.item_id
     where x.transfer_id = t and x.back_at is null and (ids is null or x.item_id = any(ids))
  loop
    n := n + 1;
    update public.pb_transfer_items set back_at = now(), back_name = who, outcome = 'received' where transfer_id = t and item_id = rec.id;
    if rec.qty is not null then
      perform public.pb_merge(rec.id, coalesce(place, rec.place_id), label);
    elsif place is not null and (rec.place_id is distinct from place or rec.person_id is not null) then
      perform set_config('pb.note', label, true);
      update public.pb_items set transfer_id = null, place_id = place, person_id = null where id = rec.id;
      perform set_config('pb.note', '', true);
    else
      insert into public.pb_moves (item_id, from_text, to_text, by_user, by_name)
      values (rec.id, 'Verliehen an ' || public.pb_loan_to(tr.borrower, tr.to_place),
              public.pb_where(rec.place_id, rec.person_id) || ' · ' || label, auth.uid(), who);
      update public.pb_items set transfer_id = null where id = rec.id and transfer_id = t;
    end if;
  end loop;
  if tr.status = 'active' and not exists (select 1 from public.pb_transfer_items where transfer_id = t and back_at is null) then
    update public.pb_transfers set status = 'done', done_at = now(), done_name = who where id = t;
  end if;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- ===================================================================== Einräumen
-- Angekommene Teile am Standort auf einen Unterort verteilen (z. B. Wien -> Wien › Regal 2).
-- Admins (für ihre Standorte) dürfen frei umlagern; mit "Schreiben" darf, wer am Standort Lieferungen
-- bestätigen darf, Teile innerhalb dieses Orts nach unten einräumen.
create or replace function public.pb_put_away(ids uuid[], target uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r public.pb_items; x uuid; n int := 0;
begin
  if public.pb_level() < 2 then raise exception 'Dafür fehlen dir die Rechte' using errcode = '42501'; end if;
  if target is null or not exists (select 1 from public.pb_places where id = target) then
    raise exception 'Bitte einen Lagerort wählen' using errcode = '23514';
  end if;
  perform set_config('pb.rpc', '1', true);
  foreach x in array coalesce(ids, '{}') loop
    select * into r from public.pb_items where id = x for update;
    if not found then continue; end if;
    if r.transfer_id is not null then
      raise exception '%: ist noch unterwegs oder verliehen', coalesce(nullif(r.name, ''), r.tag) using errcode = '23514';
    end if;
    if r.place_id is not distinct from target and r.person_id is null then continue; end if;
    if not ((public.pb_level() >= 3 and public.pb_place_w(r.place_id) and public.pb_place_ok(target))
            or (r.place_id is not null and r.place_id in (select public.pb_place_chain(target)) and public.pb_can_receive(r.place_id))) then
      raise exception 'Dafür fehlen dir die Rechte: %', coalesce(nullif(r.name, ''), r.tag) using errcode = '42501';
    end if;
    if r.qty is not null then
      perform public.pb_merge(r.id, target, 'eingeräumt');
    else
      perform set_config('pb.note', 'eingeräumt', true);
      update public.pb_items set place_id = target, person_id = null where id = r.id;
      perform set_config('pb.note', '', true);
    end if;
    n := n + 1;
  end loop;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

-- ===================================================================== Zugriffsregeln
grant select, insert, delete on public.pb_user_places to authenticated;
revoke all on public.pb_user_places from anon;

revoke execute on function public.pb_split(uuid, int, uuid, uuid), public.pb_merge(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.pb_hide_others(), public.pb_item_r(uuid, uuid), public.pb_item_w(uuid), public.pb_put_away(uuid[], uuid) from public, anon;
grant execute on function public.pb_hide_others(), public.pb_item_r(uuid, uuid), public.pb_item_w(uuid), public.pb_put_away(uuid[], uuid) to authenticated;
revoke execute on function public.pb_limited(), public.pb_place_ok(uuid), public.pb_place_w(uuid), public.pb_item_ok(uuid, uuid),
  public.pb_qty(uuid, int, boolean, text), public.pb_bulk_move(uuid, int, uuid),
  public.pb_issue(uuid[], uuid, text, boolean, int[]), public.pb_issue_receive(uuid, uuid[]), public.pb_issue_cancel(uuid, uuid[]),
  public.pb_loan(uuid[], text, uuid, date, text, int[]), public.pb_loan_return(uuid, uuid[], uuid) from public, anon;
grant execute on function public.pb_limited(), public.pb_place_ok(uuid), public.pb_place_w(uuid), public.pb_item_ok(uuid, uuid),
  public.pb_qty(uuid, int, boolean, text), public.pb_bulk_move(uuid, int, uuid),
  public.pb_issue(uuid[], uuid, text, boolean, int[]), public.pb_issue_receive(uuid, uuid[]), public.pb_issue_cancel(uuid, uuid[]),
  public.pb_loan(uuid[], text, uuid, date, text, int[]), public.pb_loan_return(uuid, uuid[], uuid) to authenticated;

alter table public.pb_user_places enable row level security;

do $$
declare t text;
begin
  foreach t in array array['pb_items','pb_inspections','pb_photos','pb_moves','pb_places','pb_user_places',
                           'pb_transfers','pb_transfer_items','pb_docs','pb_place_staff','pb_settings'] loop
    execute format('drop policy if exists "%s lesen" on public.%I', t, t);
    execute format('drop policy if exists "%s anlegen" on public.%I', t, t);
    execute format('drop policy if exists "%s ändern" on public.%I', t, t);
    execute format('drop policy if exists "%s löschen" on public.%I', t, t);
  end loop;
end $$;

-- Teile: ansehen alle (außer "andere Standorte ausblenden"), ändern nur eigene Standorte
create policy "pb_items lesen"   on public.pb_items for select to authenticated
  using (public.pb_level() >= 1 and public.pb_item_r(place_id, transfer_id));
create policy "pb_items ändern"  on public.pb_items for update to authenticated
  using (public.pb_level() >= 2 and public.pb_item_ok(place_id, transfer_id)) with check (public.pb_level() >= 2 and public.pb_place_w(place_id));
create policy "pb_items anlegen" on public.pb_items for insert to authenticated
  with check (public.pb_level() >= 3 and public.pb_place_w(place_id));
create policy "pb_items löschen" on public.pb_items for delete to authenticated
  using (public.pb_level() >= 3 and public.pb_place_w(place_id));

-- Prüfungen, Fotos, Verlauf: wie das Teil
create policy "pb_inspections lesen"   on public.pb_inspections for select to authenticated
  using (public.pb_level() >= 1 and exists (select 1 from public.pb_items i where i.id = item_id));
create policy "pb_inspections anlegen" on public.pb_inspections for insert to authenticated
  with check (public.pb_level() >= 2 and public.pb_item_w(item_id));
create policy "pb_inspections ändern"  on public.pb_inspections for update to authenticated
  using (public.pb_level() >= 3 and public.pb_item_w(item_id))
  with check (public.pb_level() >= 3 and public.pb_item_w(item_id));
create policy "pb_inspections löschen" on public.pb_inspections for delete to authenticated
  using (public.pb_level() >= 3 and public.pb_item_w(item_id));
create policy "pb_photos lesen"   on public.pb_photos for select to authenticated
  using (public.pb_level() >= 1 and exists (select 1 from public.pb_items i where i.id = item_id));
create policy "pb_photos anlegen" on public.pb_photos for insert to authenticated
  with check (public.pb_level() >= 2 and public.pb_item_w(item_id));
create policy "pb_photos ändern"  on public.pb_photos for update to authenticated
  using (public.pb_level() >= 2 and public.pb_item_w(item_id))
  with check (public.pb_level() >= 2 and public.pb_item_w(item_id));
create policy "pb_photos löschen" on public.pb_photos for delete to authenticated
  using (public.pb_level() >= 3 and public.pb_item_w(item_id));
create policy "pb_moves lesen"    on public.pb_moves for select to authenticated
  using (public.pb_level() >= 1 and exists (select 1 from public.pb_items i where i.id = item_id));

-- Orte: alle sehen alle Orte (für Ausgaben an andere Standorte); ändern nur innerhalb der eigenen
create policy "pb_places lesen"   on public.pb_places for select to authenticated using (public.pb_level() >= 1);
create policy "pb_places anlegen" on public.pb_places for insert to authenticated
  with check (public.pb_level() >= 3 and (not public.pb_limited() or public.pb_place_ok(parent_id)));
create policy "pb_places ändern"  on public.pb_places for update to authenticated
  using (public.pb_level() >= 3 and public.pb_place_ok(id)) with check (public.pb_level() >= 3);
create policy "pb_places löschen" on public.pb_places for delete to authenticated
  using (public.pb_level() >= 3 and (not public.pb_limited() or public.pb_place_ok(parent_id)));

-- Standort-Zuordnung: nur der Hauptadmin
create policy "pb_user_places lesen"   on public.pb_user_places for select to authenticated
  using (user_id = auth.uid() or public.pb_level() >= 3);
create policy "pb_user_places anlegen" on public.pb_user_places for insert to authenticated with check (public.pb_level() >= 4);
create policy "pb_user_places löschen" on public.pb_user_places for delete to authenticated using (public.pb_level() >= 4);

-- Ausgaben, Verleih, Wareneingänge: eigene Standorte (von oder nach) oder selbst angelegt
create policy "pb_transfers lesen"   on public.pb_transfers for select to authenticated
  using (public.pb_level() >= 1 and (not public.pb_hide_others() or not public.pb_limited() or public.pb_place_ok(from_place) or public.pb_place_ok(to_place)
                                     or created_by = auth.uid()));
create policy "pb_transfers anlegen" on public.pb_transfers for insert to authenticated
  with check (public.pb_level() >= 3 and (not public.pb_limited() or to_place is null or public.pb_place_ok(to_place)));
create policy "pb_transfers ändern"  on public.pb_transfers for update to authenticated
  using (public.pb_level() >= 3 and (not public.pb_limited() or public.pb_place_ok(to_place) or created_by = auth.uid()))
  with check (public.pb_level() >= 3);
create policy "pb_transfers löschen" on public.pb_transfers for delete to authenticated
  using (public.pb_level() >= 3 and kind = 'receipt' and (not public.pb_limited() or public.pb_place_ok(to_place) or created_by = auth.uid()));
create policy "pb_transfer_items lesen"   on public.pb_transfer_items for select to authenticated
  using (public.pb_level() >= 1 and exists (select 1 from public.pb_transfers t where t.id = transfer_id));
create policy "pb_transfer_items anlegen" on public.pb_transfer_items for insert to authenticated
  with check (public.pb_level() >= 3 and exists (select 1 from public.pb_transfers t where t.id = transfer_id));
create policy "pb_transfer_items ändern"  on public.pb_transfer_items for update to authenticated
  using (public.pb_level() >= 3 and exists (select 1 from public.pb_transfers t where t.id = transfer_id))
  with check (public.pb_level() >= 3);
create policy "pb_transfer_items löschen" on public.pb_transfer_items for delete to authenticated
  using (public.pb_level() >= 3 and exists (select 1 from public.pb_transfers t where t.id = transfer_id));
create policy "pb_docs lesen"   on public.pb_docs for select to authenticated
  using (public.pb_level() >= 1 and exists (select 1 from public.pb_transfers t where t.id = transfer_id));
create policy "pb_docs anlegen" on public.pb_docs for insert to authenticated
  with check (public.pb_level() >= 3 and exists (select 1 from public.pb_transfers t where t.id = transfer_id));
create policy "pb_docs löschen" on public.pb_docs for delete to authenticated
  using (public.pb_level() >= 3 and exists (select 1 from public.pb_transfers t where t.id = transfer_id));

-- Einstellungen: "andere Standorte ausblenden" darf nur der Hauptadmin ändern
create policy "pb_settings lesen"   on public.pb_settings for select to authenticated using (public.pb_level() >= 1);
create policy "pb_settings anlegen" on public.pb_settings for insert to authenticated
  with check (public.pb_level() >= 3 and (key <> 'hide_other_places' or public.pb_level() >= 4));
create policy "pb_settings ändern"  on public.pb_settings for update to authenticated
  using (public.pb_level() >= 3) with check (public.pb_level() >= 3 and (key <> 'hide_other_places' or public.pb_level() >= 4));

-- Zuständige: Admins für ihre Standorte
create policy "pb_place_staff lesen"   on public.pb_place_staff for select to authenticated using (public.pb_level() >= 1);
create policy "pb_place_staff anlegen" on public.pb_place_staff for insert to authenticated
  with check (public.pb_level() >= 3 and public.pb_place_ok(place_id));
create policy "pb_place_staff löschen" on public.pb_place_staff for delete to authenticated
  using (public.pb_level() >= 3 and public.pb_place_ok(place_id));

do $$
begin
  begin alter publication supabase_realtime add table public.pb_user_places; exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';

-- ===================================================================== Beliebig viele Ebenen
-- Orte dürfen beliebig tief verschachtelt werden (Sicherheitsgrenze 30). Namen der Ebenen sind nur Beschriftungen.
create or replace function public.pb_max_depth() returns int
language sql stable as $$ select 30 $$;

create or replace function public.pb_place_path(p uuid) returns text
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, name, 1 as n from public.pb_places where id = p
    union all
    select x.id, x.parent_id, x.name, up.n + 1 from public.pb_places x join up on x.id = up.parent_id
    where up.n < 40)
  select string_agg(name, ' › ' order by n desc) from up
$$;

create or replace function public.pb_place_chain(p uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive c(id, parent_id, n) as (
    select id, parent_id, 0 from public.pb_places where id = p
    union all
    select x.id, x.parent_id, c.n + 1 from public.pb_places x join c on x.id = c.parent_id where c.n < 40)
  select id from c
$$;

create or replace function public.pb_places_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int; h int; cur uuid; steps int := 0;
begin
  new.name := trim(new.name);
  cur := new.parent_id;
  while cur is not null loop
    if cur = new.id then raise exception 'Ein Ort kann nicht in sich selbst liegen'; end if;
    steps := steps + 1;
    if steps > 40 then exit; end if;
    select parent_id into cur from public.pb_places where id = cur;
  end loop;
  d := steps + 1;
  with recursive down as (
    select id, 1 as n from public.pb_places where parent_id = new.id
    union all
    select x.id, down.n + 1 from public.pb_places x join down on x.parent_id = down.id where down.n < 40)
  select coalesce(max(n), 0) into h from down;
  if d + h > public.pb_max_depth() then
    raise exception 'Zu viele Ebenen: höchstens % möglich', public.pb_max_depth();
  end if;
  return new;
end $$;

-- ===================================================================== Farben für Ordner
-- Leer = automatische Farbe in der App. Ändern dürfen es alle, die den Ort ändern dürfen.
alter table public.pb_places add column if not exists color text;
alter table public.pb_places drop constraint if exists pb_places_color_chk;
alter table public.pb_places add constraint pb_places_color_chk check (color is null or color ~ '^#[0-9a-fA-F]{6}$');

-- ===================================================================== Personen einem Standort zuordnen
alter table public.pb_people add column if not exists place_id uuid references public.pb_places(id) on delete set null;
create index if not exists pb_people_place_idx on public.pb_people (place_id);
notify pgrst, 'reload schema';
