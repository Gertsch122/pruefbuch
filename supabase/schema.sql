-- Prüfbuch PSA: Datenbank-Schema für Supabase
-- Einmal im Supabase-Dashboard unter "SQL Editor" ausführen.
-- Das Skript kann gefahrlos mehrfach ausgeführt werden.

-- Ausrüstung --------------------------------------------------------------
create table if not exists public.pb_items (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  maker           text not null default '',
  model           text not null default '',
  serial          text not null,
  tag             text not null,              -- Etikett-Code (QR / Data-Matrix / NFC)
  batch           text not null default '',   -- Charge
  category        text not null default 'Sonstiges',
  location        text not null default '',
  assignee        text not null default '',
  first_use       date,
  expiry          date,                       -- Ende der Lebensdauer
  interval_months integer not null default 12 check (interval_months between 1 and 60),
  made            date,                       -- Herstelldatum
  life_years      integer check (life_years is null or life_years between 0 and 50), -- 0 = unbegrenzt
  manual_url      text not null default '',  -- Gebrauchsanleitung
  notes           text not null default '',
  retired         boolean not null default false,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid()
);
create unique index if not exists pb_items_tag_key on public.pb_items (lower(tag));
create index if not exists pb_items_serial_idx on public.pb_items (lower(serial));

-- Prüfungen ----------------------------------------------------------------
create table if not exists public.pb_inspections (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid not null references public.pb_items(id) on delete cascade,
  date        date not null,
  result      text not null check (result in ('pass','monitor','fail')),
  inspector   text not null,               -- Name der sachkundigen Person
  notes       text not null default '',
  checks      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create index if not exists pb_inspections_item_idx on public.pb_inspections (item_id, date desc);

-- updated_at / updated_by automatisch setzen -------------------------------
create or replace function public.pb_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists pb_items_touch on public.pb_items;
create trigger pb_items_touch before update on public.pb_items
  for each row execute function public.pb_touch();

-- Zugriffsregeln: jede angemeldete Person darf alles, Unangemeldete nichts ---
grant select, insert, update, delete on public.pb_items, public.pb_inspections to authenticated;
revoke all on public.pb_items, public.pb_inspections from anon;
alter table public.pb_items enable row level security;
alter table public.pb_inspections enable row level security;

drop policy if exists "pb_items angemeldet" on public.pb_items;
create policy "pb_items angemeldet" on public.pb_items
  for all to authenticated using (true) with check (true);

drop policy if exists "pb_inspections angemeldet" on public.pb_inspections;
create policy "pb_inspections angemeldet" on public.pb_inspections
  for all to authenticated using (true) with check (true);

-- Live-Aktualisierung für alle geöffneten Browser --------------------------
do $$
begin
  begin alter publication supabase_realtime add table public.pb_items;       exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.pb_inspections; exception when duplicate_object then null; end;
end $$;
