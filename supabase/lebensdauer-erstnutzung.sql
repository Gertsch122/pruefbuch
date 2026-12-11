-- Prüfbuch: Lebensdauer wahlweise ab Herstellung oder ab Erstnutzung
-- Einmal im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Voraussetzung: lebensdauer.sql wurde schon ausgeführt.
alter table public.pb_items add column if not exists life_from text not null default 'made';
alter table public.pb_items drop constraint if exists pb_items_life_from_check;
alter table public.pb_items add constraint pb_items_life_from_check check (life_from in ('made','use'));
comment on column public.pb_items.life_from is 'made = Lebensdauer ab Herstellung, use = ab Erstnutzung (spätestens Herstellung + max. Lagerdauer, Einstellung max_storage_years)';
notify pgrst, 'reload schema';
