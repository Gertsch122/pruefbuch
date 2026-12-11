-- Personen einem Standort / Ordner zuordnen (z. B. „Max Huber“ gehört zu „Haiku“).
-- Einmal im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.
alter table public.pb_people add column if not exists place_id uuid references public.pb_places(id) on delete set null;
create index if not exists pb_people_place_idx on public.pb_people (place_id);
notify pgrst, 'reload schema';
