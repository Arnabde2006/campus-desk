-- Campus Desk initial database schema (Supabase PostgreSQL)
-- Scope: tables, constraints, foreign keys, indexes, and RLS only.
-- No booking, seat-allocation, or auth triggers/RPCs are defined here.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  -- Owned by auth.users; delete profile when the auth user is deleted.
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  -- Nullable so non-student admin accounts are not forced to have a roll number;
  -- PostgreSQL UNIQUE allows multiple NULLs while enforcing uniqueness on values.
  roll_no text unique,
  department text,
  year smallint check (year is null or (year >= 1 and year <= 6)),
  phone text,
  role text not null default 'student' check (role in ('student', 'admin'))
);

-- ---------------------------------------------------------------------------
-- workshops
-- ---------------------------------------------------------------------------
create table if not exists public.workshops (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  venue text not null,
  starts_at timestamptz not null,
  booking_closes_at timestamptz not null,
  seats_total integer not null check (seats_total > 0),
  seats_taken integer not null default 0,
  approval_mode text not null default 'auto' check (approval_mode in ('auto', 'manual')),
  constraint workshops_seats_taken_bounds check (seats_taken >= 0 and seats_taken <= seats_total),
  constraint workshops_booking_window check (booking_closes_at <= starts_at)
);

-- ---------------------------------------------------------------------------
-- bookings
-- ---------------------------------------------------------------------------
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  -- Prevent deleting a workshop that still has booking records.
  workshop_id uuid not null references public.workshops(id) on delete restrict,
  -- Remove a student's bookings if their profile is deleted.
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (
    status in ('pending', 'confirmed', 'waitlisted', 'rejected', 'cancelled', 'attended')
  ),
  created_at timestamptz not null default now(),
  constraint bookings_workshop_student_unique unique (workshop_id, student_id)
);

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  rules text not null default '',
  submissions_open_at timestamptz not null,
  submissions_close_at timestamptz not null,
  results_published boolean not null default false,
  constraint events_submission_window check (submissions_open_at < submissions_close_at)
);

-- ---------------------------------------------------------------------------
-- applications
-- ---------------------------------------------------------------------------
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  -- Prevent deleting an event that still has applications.
  event_id uuid not null references public.events(id) on delete restrict,
  -- Remove a student's applications if their profile is deleted.
  student_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint applications_event_student_unique unique (event_id, student_id)
);

-- ---------------------------------------------------------------------------
-- submissions
-- ---------------------------------------------------------------------------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  -- A submission belongs solely to its application (1:1).
  application_id uuid not null unique references public.applications(id) on delete cascade,
  file_path text not null,
  caption text not null default '',
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- scores
-- ---------------------------------------------------------------------------
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  -- Scores belong to the submission they evaluate.
  submission_id uuid not null references public.submissions(id) on delete cascade,
  -- Preserve recorded judge scores by blocking deletion of a judge with scores.
  judge_id uuid not null references public.profiles(id) on delete restrict,
  score numeric(4, 2) not null check (score >= 0 and score <= 10),
  constraint scores_submission_judge_unique unique (submission_id, judge_id)
);

-- ---------------------------------------------------------------------------
-- Indexes (FK columns not already leading a unique constraint + time lookups)
-- ---------------------------------------------------------------------------
create index if not exists workshops_starts_at_idx
  on public.workshops (starts_at);

create index if not exists workshops_booking_closes_at_idx
  on public.workshops (booking_closes_at);

create index if not exists bookings_student_id_idx
  on public.bookings (student_id);

create index if not exists bookings_workshop_status_idx
  on public.bookings (workshop_id, status);

create index if not exists events_submissions_close_at_idx
  on public.events (submissions_close_at);

create index if not exists applications_student_id_idx
  on public.applications (student_id);

create index if not exists scores_judge_id_idx
  on public.scores (judge_id);

-- ---------------------------------------------------------------------------
-- Row Level Security: enabled on every table with NO public policies.
-- Only the backend accesses data directly.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.workshops enable row level security;
alter table public.bookings enable row level security;
alter table public.events enable row level security;
alter table public.applications enable row level security;
alter table public.submissions enable row level security;
alter table public.scores enable row level security;
