-- Migration: add coordinator role and granular permissions to public.profiles
-- Safe to run multiple times (idempotent) without removing existing coordinator permissions.

begin;

-- 1. Add permissions column if it does not already exist.
alter table public.profiles
  add column if not exists permissions text[] not null default '{}';

-- 2. Drop any existing CHECK constraint on public.profiles.role (named or auto-named).
do $$
declare
  constraint_rec record;
begin
  for constraint_rec in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'profiles'
      and c.contype = 'c'
      and (
        c.conname = 'profiles_role_check'
        or pg_get_constraintdef(c.oid) ilike '%role%'
      )
      and c.conname <> 'profiles_role_permissions_consistency'
  loop
    execute format('alter table public.profiles drop constraint if exists %I', constraint_rec.conname);
  end loop;
end
$$;

-- 3. Drop and re-add named constraints idempotently.
alter table public.profiles
  drop constraint if exists profiles_permissions_valid,
  drop constraint if exists profiles_role_permissions_consistency;

alter table public.profiles
  add constraint profiles_role_check
    check (role in ('student', 'coordinator', 'admin')),
  add constraint profiles_permissions_valid
    check (
      permissions <@ array[
        'manage_workshops',
        'manage_bookings',
        'manage_events',
        'judge_entries',
        'publish_results'
      ]::text[]
    ),
  add constraint profiles_role_permissions_consistency
    check (role = 'coordinator' or cardinality(permissions) = 0);

commit;
