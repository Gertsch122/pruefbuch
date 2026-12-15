-- Prüfbuch PSA: Einräumen direkt in den Standort / Ordner selbst
-- Angekommene Produkte können jetzt auch direkt dort bleiben, wo sie angekommen sind (z. B. „Alpinlager“),
-- ohne einen Unterordner zu wählen. Dafür merkt sich jedes Produkt, wann es eingeräumt wurde.
-- Einmal im Supabase SQL Editor ausführen. Mehrfaches Ausführen schadet nicht.

alter table public.pb_items add column if not exists sorted_at timestamptz;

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
    if not ((public.pb_level() >= 3 and public.pb_place_w(r.place_id) and public.pb_place_ok(target))
            or (r.place_id is not null and r.place_id in (select public.pb_place_chain(target)) and public.pb_can_receive(r.place_id))) then
      raise exception 'Dafür fehlen dir die Rechte: %', coalesce(nullif(r.name, ''), r.tag) using errcode = '42501';
    end if;
    if r.place_id is not distinct from target and r.person_id is null then
      -- bleibt direkt hier (z. B. im Alpinlager): nur als eingeräumt markieren
      update public.pb_items set sorted_at = now() where id = r.id;
    elsif r.qty is not null then
      perform public.pb_merge(r.id, target, 'eingeräumt');
    else
      perform set_config('pb.note', 'eingeräumt', true);
      update public.pb_items set place_id = target, person_id = null, sorted_at = now() where id = r.id;
      perform set_config('pb.note', '', true);
    end if;
    n := n + 1;
  end loop;
  perform set_config('pb.rpc', '', true);
  return n;
end $$;

revoke execute on function public.pb_put_away(uuid[], uuid) from public, anon;
grant execute on function public.pb_put_away(uuid[], uuid) to authenticated;

notify pgrst, 'reload schema';
