-- Prüfbuch: ALLE Produkte löschen (Neustart). NICHT rückgängig zu machen!
-- Vorher in der App unter Verwaltung → Sicherung eine Sicherung herunterladen.
-- Gelöscht werden: alle Produkte mit ihren Prüfungen, Foto-Einträgen und dem Verlauf, dazu alle Ausgaben und Verleihe.
-- Bleiben: Standorte und Ordner, Personen, Benutzer und Rechte, Einstellungen, Produktkatalog, Wareneingänge (Lieferscheine).
-- Die Fotodateien selbst bleiben im Speicher liegen (Supabase → Storage → pb-fotos, dort bei Bedarf von Hand löschen).
begin;
delete from public.pb_items;
delete from public.pb_transfers where kind in ('issue','loan');
do $$ begin if to_regclass('public.pb_sets') is not null then delete from public.pb_sets; end if; end $$;
commit;
