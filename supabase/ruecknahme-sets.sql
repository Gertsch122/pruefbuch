-- Prüfbuch: Rücknahme bei der Ausgabe und Hauptartikel von Sets
-- Einmal im Supabase SQL Editor ausführen. Mehrfaches Ausführen schadet nicht.
--
-- 1. pb_take_back: Sachen von Personen-Ordnern (z. B. HQ › Beamte › Kost › K10) oder anderen
--    Standorten zurückholen. Erlaubt für Ausgabeberechtigte, Standortverantwortliche und den
--    Gesamtadmin, wenn sie das Ziel bearbeiten dürfen UND
--      a) den Ort bearbeiten dürfen, an dem das Produkt gerade liegt, oder
--      b) das Produkt zuletzt von einem Ort ausgegeben wurde, den sie bearbeiten dürfen.
--    Wird sofort gebucht (ohne Empfangsbestätigung) und steht im Verlauf als „Rücknahme“.
-- 2. pb_sets.lead_id: welcher Artikel eines Sets in Listen steht (z. B. Ski, darin die Bindung).

alter table public.pb_sets add column if not exists lead_id uuid references public.pb_items(id) on delete set null;

create or replace function public.pb_take_back(ids uuid[], target uuid, note text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare tid uuid; tno bigint; busy text; src uuid; who text := public.pb_my_name(); r public.pb_items; k int; ft text;
begin
  if public.pb_level() < 3 then raise exception 'Nur Ausgabeberechtigte und Admins dürfen zurücknehmen' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then raise exception 'Keine Produkte ausgewählt' using errcode = '23514'; end if;
  if target is null or not exists (select 1 from public.pb_places where id = target) then
    raise exception 'Bitte wählen, wohin zurückgenommen wird' using errcode = '23514';
  end if;
  if not public.pb_place_w(target) then
    raise exception 'Dafür fehlen dir die Rechte (Ziel an anderem Standort)' using errcode = '42501';
  end if;
  if (select count(*) from public.pb_items where id = any(ids)) <> (select count(distinct x) from unnest(ids) x)
     or cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then
    raise exception 'Produkt nicht gefunden' using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(name, ''), nullif(tag, ''), serial), ', ') into busy
    from public.pb_items where id = any(ids) and (transfer_id is not null or retired);
  if busy is not null then
    raise exception 'Verliehen, unterwegs oder ausgemustert: %', busy using errcode = '23514';
  end if;
  select string_agg(coalesce(nullif(i.name, ''), nullif(i.tag, ''), i.serial), ', ') into busy
    from public.pb_items i
   where i.id = any(ids)
     and not public.pb_place_w(i.place_id)
     and not exists (
       select 1 from public.pb_transfer_items x join public.pb_transfers t on t.id = x.transfer_id
        where x.item_id = i.id and t.kind = 'issue' and t.from_place is not null and public.pb_place_w(t.from_place));
  if busy is not null then
    raise exception 'Dafür fehlen dir die Rechte (nicht von deinem Standort ausgegeben): %', busy using errcode = '42501';
  end if;
  select place_id into src from public.pb_items where id = any(ids) and place_id is not null
   group by place_id order by count(*) desc limit 1;

  perform set_config('pb.rpc', '1', true);
  insert into public.pb_transfers (kind, from_place, to_place, notes, status, created_by, created_name)
  values ('issue', src, target, trim('Rücknahme ' || coalesce(note, '')), 'done', auth.uid(), who)
  returning id, no into tid, tno;

  for k in 1 .. cardinality(ids) loop
    select * into r from public.pb_items where id = ids[k] for update;
    ft := public.pb_where(r.place_id, r.person_id);
    insert into public.pb_transfer_items (transfer_id, item_id, from_text, qty, back_at, back_name, outcome)
    values (tid, r.id, ft, r.qty, now(), who, 'received');
    if r.qty is not null then
      perform public.pb_merge(r.id, target, 'Rücknahme');
    elsif r.place_id is distinct from target or r.person_id is not null then
      perform set_config('pb.note', 'Rücknahme', true);
      update public.pb_items set place_id = target, person_id = null where id = r.id;
      perform set_config('pb.note', '', true);
    end if;
  end loop;
  perform set_config('pb.rpc', '', true);
  return tno;
end $$;
revoke all on function public.pb_take_back(uuid[], uuid, text) from public;
grant execute on function public.pb_take_back(uuid[], uuid, text) to authenticated;

notify pgrst, 'reload schema';
