-- Prüfbuch PSA: Symbolbild pro Teil (Link zu einem Bild im Internet oder ein hochgeladenes Bild).
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen. Kann gefahrlos mehrfach ausgeführt werden.
alter table public.pb_items add column if not exists image_url text not null default '';
notify pgrst, 'reload schema';
