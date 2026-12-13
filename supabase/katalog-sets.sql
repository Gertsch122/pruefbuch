-- Prüfbuch: Produktkatalog (Marke, Typ, Bild einmal festlegen) und Sets (Produkte, die zusammengehören)
-- Einmal im Supabase SQL Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden.
-- Voraussetzung: die bisherigen Skripte (zuletzt rollen-einladen.sql) wurden ausgeführt.

alter table public.pb_items add column if not exists image_url text not null default '';
alter table public.pb_items add column if not exists manual_url text not null default '';

-- Admin im engeren Sinn (gleich wie in rollen-einladen.sql)
create or replace function public.pb_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pb_roles where user_id = auth.uid() and role in ('owner','admin'))
$$;
grant execute on function public.pb_is_admin() to authenticated;

-- ===================================================================== Produktkatalog
create table if not exists public.pb_catalog (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  maker           text not null default '',
  model           text not null default '',
  category        text not null default 'Sonstiges',
  image_url       text not null default '',
  life_years      integer check (life_years is null or life_years between 0 and 50),
  life_from       text not null default 'made' check (life_from in ('made','use')),
  interval_months integer not null default 12 check (interval_months between 1 and 60),
  manual_url      text not null default '',
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.pb_items add column if not exists catalog_id uuid references public.pb_catalog(id) on delete set null;
create index if not exists pb_items_catalog_idx on public.pb_items (catalog_id);

-- Ändert ein Admin Bezeichnung, Marke, Typ, Kategorie, Bild oder Anleitung im Katalog, gilt das für alle Produkte davon
create or replace function public.pb_catalog_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  perform set_config('pb.rpc', '1', true);
  update public.pb_items set name = new.name, maker = new.maker, model = new.model, category = new.category,
         image_url = new.image_url, manual_url = new.manual_url
   where catalog_id = new.id
     and (name, maker, model, category, image_url, manual_url)
         is distinct from (new.name, new.maker, new.model, new.category, new.image_url, new.manual_url);
  perform set_config('pb.rpc', '', true);
  return new;
end $$;
drop trigger if exists pb_catalog_sync on public.pb_catalog;
create trigger pb_catalog_sync before update on public.pb_catalog for each row execute function public.pb_catalog_sync();

alter table public.pb_catalog enable row level security;
grant select, insert, update, delete on public.pb_catalog to authenticated;
drop policy if exists "pb_catalog lesen"   on public.pb_catalog;
drop policy if exists "pb_catalog anlegen" on public.pb_catalog;
drop policy if exists "pb_catalog ändern"  on public.pb_catalog;
drop policy if exists "pb_catalog löschen" on public.pb_catalog;
create policy "pb_catalog lesen"   on public.pb_catalog for select to authenticated using (public.pb_level() >= 1);
create policy "pb_catalog anlegen" on public.pb_catalog for insert to authenticated with check (public.pb_is_admin());
create policy "pb_catalog ändern"  on public.pb_catalog for update to authenticated using (public.pb_is_admin()) with check (public.pb_is_admin());
create policy "pb_catalog löschen" on public.pb_catalog for delete to authenticated using (public.pb_is_admin());

-- ===================================================================== Sets
create table if not exists public.pb_sets (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.pb_items add column if not exists set_id uuid references public.pb_sets(id) on delete set null;
create index if not exists pb_items_set_idx on public.pb_items (set_id);

alter table public.pb_sets enable row level security;
grant select, insert, update, delete on public.pb_sets to authenticated;
drop policy if exists "pb_sets lesen"   on public.pb_sets;
drop policy if exists "pb_sets anlegen" on public.pb_sets;
drop policy if exists "pb_sets ändern"  on public.pb_sets;
drop policy if exists "pb_sets löschen" on public.pb_sets;
create policy "pb_sets lesen"   on public.pb_sets for select to authenticated using (public.pb_level() >= 1);
create policy "pb_sets anlegen" on public.pb_sets for insert to authenticated with check (public.pb_level() >= 2);
create policy "pb_sets ändern"  on public.pb_sets for update to authenticated using (public.pb_level() >= 2) with check (public.pb_level() >= 2);
create policy "pb_sets löschen" on public.pb_sets for delete to authenticated using (public.pb_level() >= 2);

do $$ begin
  begin alter publication supabase_realtime add table public.pb_catalog; exception when duplicate_object then null; when undefined_object then null; end;
  begin alter publication supabase_realtime add table public.pb_sets;    exception when duplicate_object then null; when undefined_object then null; end;
end $$;

notify pgrst, 'reload schema';
