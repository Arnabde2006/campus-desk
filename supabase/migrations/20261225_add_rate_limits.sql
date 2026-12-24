-- Migration: add PostgreSQL-backed rate_limits table for serverless rate limiting
-- Safe to run multiple times (idempotent).

begin;

create table if not exists public.rate_limits (
  bucket_key text primary key,
  count integer not null check (count >= 1),
  window_reset_at timestamptz not null
);

create index if not exists rate_limits_window_reset_at_idx
  on public.rate_limits (window_reset_at);

-- Enable Row Level Security with no public policies; only the backend accesses this table.
alter table public.rate_limits enable row level security;

commit;
