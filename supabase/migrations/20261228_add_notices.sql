-- Migration: add notices table for upcoming announcements
-- Safe to run multiple times (idempotent).

begin;

create table if not exists public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  event_date date,
  show_until timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists notices_show_until_created_at_idx
  on public.notices (show_until, created_at desc);

-- Enable Row Level Security with no public policies; only the backend accesses this table.
alter table public.notices enable row level security;

commit;
