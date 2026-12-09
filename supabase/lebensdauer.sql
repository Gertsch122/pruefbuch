-- Prüfbuch: Herstelldatum, Lebensdauer und Link zur Gebrauchsanleitung
-- Einmal im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.
alter table public.pb_items add column if not exists made date;
alter table public.pb_items add column if not exists life_years integer;
alter table public.pb_items add column if not exists manual_url text not null default '';
alter table public.pb_items drop constraint if exists pb_items_life_years_check;
alter table public.pb_items add constraint pb_items_life_years_check check (life_years is null or life_years between 0 and 50);
comment on column public.pb_items.life_years is 'Lebensdauer in Jahren ab Herstellung; 0 = unbegrenzt, leer = unbekannt';
notify pgrst, 'reload schema';
