-- Prüfbuch PSA: Fotos (Ergänzung)
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen. Kann gefahrlos mehrfach ausgeführt werden.

-- Fotos zu Teilen und Prüfungen ---------------------------------------------
create table if not exists public.pb_photos (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references public.pb_items(id) on delete cascade,
  inspection_id uuid references public.pb_inspections(id) on delete set null,
  path          text not null unique,        -- Pfad im Speicher "pb-fotos"
  caption       text not null default '',
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  created_name  text not null default ''
);
create index if not exists pb_photos_item_idx on public.pb_photos (item_id, created_at desc);

grant select, insert, update, delete on public.pb_photos to authenticated;
revoke all on public.pb_photos from anon;
alter table public.pb_photos enable row level security;
drop policy if exists "pb_photos angemeldet" on public.pb_photos;
create policy "pb_photos angemeldet" on public.pb_photos
  for all to authenticated using (true) with check (true);

do $$
begin
  begin alter publication supabase_realtime add table public.pb_photos; exception when duplicate_object then null; end;
end $$;

-- Speicherort für die Bilddateien (privat, max. 10 MB je Bild) ---------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pb-fotos', 'pb-fotos', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Nur angemeldete Personen dürfen Fotos sehen, hochladen und löschen ---------
drop policy if exists "pb-fotos lesen"     on storage.objects;
drop policy if exists "pb-fotos hochladen" on storage.objects;
drop policy if exists "pb-fotos ändern"    on storage.objects;
drop policy if exists "pb-fotos löschen"   on storage.objects;
create policy "pb-fotos lesen"     on storage.objects for select to authenticated using (bucket_id = 'pb-fotos');
create policy "pb-fotos hochladen" on storage.objects for insert to authenticated with check (bucket_id = 'pb-fotos');
create policy "pb-fotos ändern"    on storage.objects for update to authenticated using (bucket_id = 'pb-fotos') with check (bucket_id = 'pb-fotos');
create policy "pb-fotos löschen"   on storage.objects for delete to authenticated using (bucket_id = 'pb-fotos');
