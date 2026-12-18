-- Prüfbuch: Empfang einer Ausgabe bestätigen – nur Ausgabeberechtigte und Standortverantwortliche des Ziel-Standorts
-- Einmal im Supabase SQL Editor ausführen. Mehrfaches Ausführen schadet nicht.
--
-- Bestätigen darf nur, wer
--   * die Rolle „Ausgabeberechtigter“ (issuer) oder „Standortverantwortlicher“ (admin) hat – der Gesamtadmin NICHT, ohne Ausnahme –
--   * und dem Ziel-Standort zugeordnet ist (Team & Rechte → Standort; auch ein übergeordneter Ort zählt).
-- Sind für den Ziel-Standort ausdrücklich Zuständige eingetragen (pb_place_staff), dürfen nur diese (mit einer der beiden Rollen).
-- Einräumen („noch einzuräumen“) bleibt wie bisher.

create or replace function public.pb_can_confirm(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null
     and exists (select 1 from public.pb_roles r where r.user_id = auth.uid() and r.role in ('admin', 'issuer'))
     and case
           when exists (select 1 from public.pb_place_staff s where s.place_id in (select public.pb_place_chain(p)))
             then exists (select 1 from public.pb_place_staff s where s.user_id = auth.uid() and s.place_id in (select public.pb_place_chain(p)))
           else exists (select 1 from public.pb_user_places u where u.user_id = auth.uid() and u.place_id in (select public.pb_place_chain(p)))
         end
$$;
revoke all on function public.pb_can_confirm(uuid) from public;
grant execute on function public.pb_can_confirm(uuid) to authenticated;

create or replace function public.pb_issue_receive(t uuid, ids uuid[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare tr public.pb_transfers; n int := 0; rec record; who text := public.pb_my_name();
begin
  select * into tr from public.pb_transfers where id = t and kind = 'issue' for update;
  if not found then raise exception 'Ausgabe nicht gefunden'; end if;
  if tr.status <> 'active' then raise exception 'Diese Ausgabe ist schon abgeschlossen' using errcode = '23514'; end if;
  if tr.to_place is null then raise exception 'Ziel-Standort gibt es nicht mehr. Bitte zurücknehmen und neu ausgeben.' using errcode = '23514'; end if;
  if not public.pb_can_confirm(tr.to_place) then
    raise exception 'Den Empfang bestätigen nur Ausgabeberechtigte und Standortverantwortliche des Ziel-Standorts' using errcode = '42501';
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

notify pgrst, 'reload schema';
