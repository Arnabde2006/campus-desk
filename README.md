# Campus Desk

Web app for college workshop seat booking and blind-judged event submissions.

Live site: https://campus-desk-taupe.vercel.app

## The problem

College events often use Google Forms for registrations. Google Forms has no built-in seat limit or waitlist, so organisers end up checking counts by hand and handling overbooked sessions or late cancellations manually.

## Features by role

### Student
- Sign in with Google or email/password (no email confirmation flow) from a two-panel sign-in screen shared across signed-out home and protected pages.
- Switch between sign-in and create-account modes using a text link (`New here? Create an account` / `Already have an account? Sign in`).
- Complete and edit student profile (name, roll number, department, year, phone).
- Change password on `/profile` (for non-demo email accounts).
- Signed-in home shows the newest 3 active notices at the top (rendered as plain text with optional date-only `event_date`; hidden if none exist or if loading fails without blocking the rest of the page), plus **Your upcoming** and **Closing soon** (up to 3 items each).
- Browse upcoming workshops and past booked workshops with all times in IST.
- Book, cancel (in-page confirmation), request approval in manual mode, or join a FIFO waitlist in auto mode, with plain-language status messages and bold sentence-case status labels.
- Download an `.ics` calendar file for confirmed bookings (notes that the 1-hour end time is an estimate).
- Confirmed bookings show a ticket-stub QR entry pass (200px QR code on a white background, an 8-character pass code, and a rotated `CONFIRMED` stamp) on the workshop detail page and **My Activity**. Attended bookings stay visible without the QR code.
- Browse events, apply before submissions open, upload or replace an entry (PDF, PNG, JPG, or WebP, max 2 MB) with a caption, and preview submitted files in an in-page dialog.
- View published results (`RANK()`, showing own average and rank plus top 3).
- Track bookings and event applications on **My Activity** (`/activity`).
- Public `/privacy` page viewable without signing in.

### Coordinator
- Assigned one or more permissions: `manage_workshops`, `manage_bookings`, `manage_events`, `judge_entries`, `publish_results`.
- Sees the **Notices** section on the signed-in home page and only the admin sections and actions allowed by their permissions.
- `manage_workshops`: create and edit workshops (no delete; `seats_total` cannot go below `seats_taken`; `approval_mode` locks once bookings exist).
- `manage_bookings`: view workshop bookings with student details, pass code, search (pass code, name, email, or roll number), and attended count; approve, reject, or mark confirmed bookings as attended.
  - Opening `/admin/checkin/:bookingId` is read-only (shows name, roll number, department, year, workshop, and status—no email or phone); marking attended is allowed only for `confirmed` bookings from 24 hours before `starts_at` until 24 hours after, and keeps the seat counted without promoting waitlisted students.
  - Signed-out visitors to a check-in link return there after login (internal paths only, 10-minute expiry, cleared on logout).
  - Scan passes with the in-app rear-camera scanner at `/admin/workshops/:workshopId/scan`, opened from the **Scan passes** button on each workshop row on `/admin/workshops` (stacked cards on phones with no sideways scrolling) and on `/admin/workshops/:workshopId/bookings`. There is no separate `Scan` tab in any top bar, sub-nav, or phone menu. The camera starts only when **Start scanning** is tapped, stops on **Stop scanning**, unmount, or tab hide (including async starts), accepts only `<origin>/admin/checkin/<valid UUID>` (never navigates), ignores repeat reads while a result is showing, shows `This pass is for <title>` without **Mark attended** for a different workshop, keeps the result visible after **Mark attended** until **Scan next** is tapped, and includes a paste-link fallback for denied/missing cameras.
- `manage_events`: create and edit events (no delete; dates lock after results are published) and view applicants.
- `judge_entries`: view blind entries in an in-page dialog (Previous/Next navigation, unsaved-score guard) and save `0`–`10` scores. Cannot view `/applicants` without `manage_events`.
- `publish_results`: publish results after the submission deadline once every submission has at least one score.

### Head admin
- Holds all permissions and uses a simplified top bar (`Workshops`, `Events`, `Notices`, `Team`, `Profile`, `Log out`), landing on `/admin/workshops`. On phones (`< 600px`), `Notices` sits inside the **Menu** panel alongside `Profile` and `Log out`.
- Footer **View student site** link switches to the student navigation with a **Back to admin** bar (persists across refreshes in the same tab, clears on logout).
- Manage announcements on `/admin/notices`: create notices (title max 100 chars, plain-text body max 500 chars, optional date-only `event_date`, required `show_until` in the future on create), view **Active** / **Expired** status, edit (may set `show_until` to the past to hide/expire a notice), and delete with an in-page confirmation (`DELETE` exists only for notices).
- Manage coordinators on `/admin/team` by looking up a completed profile by email (shows name and roll number to confirm), updating permissions, or removing them back to `student`.
- Shows a warning when granting both `manage_events` and `judge_entries` to the same coordinator (still allowed).
- Nobody can create, modify, or remove an `admin` from the site.

## Demo accounts

These accounts hold test data only. They are also listed in the right panel of the sign-in screen with **Use** buttons that fill the form without signing in. Password change is hidden for these accounts.

| Role | Email | Password |
| --- | --- | --- |
| Head admin | `demoadmin@campusdesk.test` | `DemoAdmin@2026` |
| Coordinator | `democoordinator@campusdesk.test` | `DemoCoord@2026` |
| Student | `demostudent@campusdesk.test` | `DemoStudent@2026` |

## Screenshots

<img src="docs/screenshots/home.png" alt="Signed-out Campus Desk two-panel sign-in screen with email, password, Google sign-in, demo accounts, and how it works" width="720" />

Signed-out sign-in screen with the form panel on the left and demo accounts plus steps on the right.

<img src="docs/screenshots/student-home.png" alt="Signed-in demo student home page showing the active Notices card, welcome actions, Your upcoming, and Closing soon" width="720" />

Demo student home page with an active notice card at the top, upcoming items, and closing deadlines.

<img src="docs/screenshots/workshop.png" alt="Confirmed workshop booking page for Web Development with React displaying the ticket-stub QR entry pass, CONFIRMED stamp, and 8-character pass code" width="720" />

Confirmed booking showing the 200px QR entry pass, pass code, and rotated CONFIRMED stamp without personal data.

<img src="docs/screenshots/admin.png" alt="Head admin Workshops page showing Notices in the top bar, seat usage, and Edit, Bookings, and Scan passes actions" width="720" />

Head admin Workshops page with seat usage, Notices in the top bar, and the Scan passes button.

<img src="docs/screenshots/judging.png" alt="Blind judging file preview dialog showing Entry #1, caption, submitted photo, blurred backdrop, and score input set to 9.4" width="720" />

Blind judging pop-up showing a submitted photo, blurred backdrop, and score input without student identity.

## How crowd handling works

- **Row lock in one transaction:** every booking operation (`book_seat`, `cancel_booking`, `approve_booking`, `reject_booking`, `mark_attended`) and seat-total edit locks the `public.workshops` row with `SELECT ... FOR UPDATE` first, then locks booking row(s), inside one transaction and one commit. `approve_booking`, `reject_booking`, and `mark_attended` look up `workshop_id` without a lock, lock the workshop row, then re-read the booking `FOR UPDATE` before checking status. Marking attendance keeps `seats_taken` unchanged and does not trigger waitlist promotion.
- **One booking per student:** `bookings` has a unique constraint on `(workshop_id, student_id)`. Rebooking after `cancelled` or `rejected` updates that row and resets `created_at = now()`.
- **Waitlist promotion:** `promote_waitlist(cur, workshop_id)` runs only when `approval_mode = 'auto'`, before `starts_at`, and while `seats_taken < seats_total`. It promotes the oldest `waitlisted` rows ordered by `created_at ASC, id ASC` inside the same transaction. It is called when a confirmed booking is cancelled or rejected, and when an admin increases `seats_total`.

## Load test results

Full details: [docs/load-test.md](docs/load-test.md). Script: [scripts/load_test.py](scripts/load_test.py).

Each run was a single concurrent burst of **50** booking requests from one machine for **5** auto-approval seats (not a sustained load test). Between Run 1 and Run 2, the only change was moving the Vercel function region to `dub1` (West EU, Ireland, matching the Supabase database). Between Run 2 and Run 3, PostgreSQL per-user rate limiting was added.

| Metric | Run 1 (before region change) | Run 2 (`dub1`) | Run 3 (`dub1` + rate limiting) |
| --- | --- | --- | --- |
| Date (IST) | 2026-12-25 03:56:42 IST | 2026-12-25 04:04:32 IST | 2026-12-25 04:19:03 IST |
| Status | FAIL | PASS | PASS |
| Confirmed | 5 | 5 | 5 |
| Waitlisted | 41 | 45 | 45 |
| Errors | 4 (`503:database_unavailable`) | 0 | 0 |
| Median (p50) latency | 6294.4 ms | 2367.2 ms | 2153.9 ms |
| p95 latency | 11542.8 ms | 2599.6 ms | 2429.6 ms |
| Slowest (max) latency | 11548.5 ms | 2622.2 ms | 2494.7 ms |
| DB integrity (`seats_taken == confirmed <= 5`) | PASS | PASS | PASS |
| Cleanup leftovers | None | None | None |

## Stack and architecture

- **Frontend:** React 19, Vite 6 (JSX), `react-router-dom`, `@supabase/supabase-js`, `qrcode.react` (pinned `4.2.0`), `qr-scanner` (pinned `1.4.2`)
- **Backend:** FastAPI, `psycopg` v3 (plain parameterised SQL, no ORM, `prepare_threshold=None` for Supabase's transaction pooler on port `6543`), `PyJWT[crypto]`, `httpx`
- **Database, Auth, Storage:** Supabase PostgreSQL, Supabase Auth (Google OAuth and email/password with asymmetric JWT signing keys), Supabase Storage (private `submissions` bucket)
- **Hosting:** Single Vercel project using Vercel Services (`vercel.json`, region `dub1`)

```mermaid
flowchart LR
  Browser["Browser (React + Vite)"] --> Vercel["Vercel (dub1)"]
  Vercel --> Frontend["frontend/ (Vite SPA)"]
  Vercel --> Backend["backend/ (FastAPI)"]
  Browser -- "OAuth / email auth" --> Auth["Supabase Auth"]
  Browser -- "Signed PUT upload" --> Storage["Supabase Storage (private submissions)"]
  Backend -- "Verify JWT (JWKS)" --> Auth
  Backend -- "psycopg v3 (port 6543)" --> DB["Supabase PostgreSQL"]
  Backend -- "Signed URLs / metadata / delete" --> Storage
```

### Security notes
- **Server-side checks:** access tokens are verified locally against cached Supabase JWKS (`ES256` and `RS256` only; no `HS256`). Role and permissions are queried from PostgreSQL on every request, never trusted from the client or JWT metadata.
- **Database access:** Row Level Security is enabled on all tables with no public policies. Only the backend connects to PostgreSQL.
- **Private bucket:** `submissions` is private (2 MB max, `application/pdf`, `image/png`, `image/jpeg`, `image/webp`). Every upload uses a new opaque path `{event_id}/{application_id}/{uuid4().hex}.{ext}` with no upsert. `SUPABASE_SECRET_KEY` stays on the server (sent via `apikey`). On finalise, the backend verifies path ownership and checks the stored file's real size and MIME type. Rejected and replaced files are deleted best-effort.
- **Blind judging:** before results are published, judging responses omit `name`, `email`, `roll_no`, `student_id`, `application_id`, `file_path`, and original filenames. Judges view files through 5-minute signed URLs.
- **Plain-text notices:** notice titles and bodies are rendered strictly as text, never HTML.
- **Errors:** all API errors return `{ "error": { "code", "message" } }` with no stack traces. Passwords go only to Supabase Auth.
- **Rate limiting:** PostgreSQL `rate_limits` table with one atomic `INSERT ... ON CONFLICT` using the database clock (`now()`), shared across Vercel serverless instances. Limits only `book` + `cancel` combined, `apply`, and `upload-url` + submission finalise combined at 10 requests per minute per authenticated user (`429` with `Retry-After`). If the limiter query fails, it logs the error and allows the request (fail-open); booking and submission rules still protect the data.

## Local setup (PowerShell)

### 1. Supabase setup
1. In **SQL Editor**, run `supabase/schema.sql` and then every file in `supabase/migrations/` in filename order:
   - `20261223_add_team_roles.sql`
   - `20261225_add_rate_limits.sql`
   - `20261228_add_notices.sql`
2. In **Authentication -> Sign In / Providers**, enable **Google** (with your OAuth Client ID and Secret) and **Email** with **Confirm email** turned off.
3. In **Authentication -> URL Configuration**, add redirect URLs:
   - `http://localhost:5173/auth/callback`
   - `https://<your-vercel-domain>/auth/callback`
4. In **Storage -> Buckets**, create a **private** bucket named `submissions` with a `2 MB` file size limit and allowed MIME types `application/pdf`, `image/png`, `image/jpeg`, `image/webp`.

### 2. Environment variables
Copy `.env.example` to `.env` in the repository root:

```powershell
Copy-Item .env.example .env
```

Variable names:
- `DATABASE_URL` (required backend) — Supabase Transaction Pooler string (port `6543`)
- `SUPABASE_URL` (required backend) — `https://<project-ref>.supabase.co`
- `VITE_SUPABASE_URL` (required frontend, read via `envDir: '..'`) — same project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` (required frontend) — Supabase publishable key
- `SUPABASE_SECRET_KEY` (backend only; optional at startup—if unset, only file storage endpoints return `503`)

Never expose `SUPABASE_SECRET_KEY` or `DATABASE_URL` to frontend code or any `VITE_` variable.

### 3. Run backend
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 4. Run frontend
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://127.0.0.1:8000`.

### 5. Run tests
Use a **separate** test database. `conftest.py` skips tests when `TEST_DATABASE_URL` is unset, refuses to run if it matches `DATABASE_URL` in `.env`, and automatically applies `supabase/migrations/*.sql` in filename order to the test database.

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
$env:TEST_DATABASE_URL = "postgresql://<separate-test-db-url>"
pytest -v
```

### 6. Promote a head admin
Admin accounts cannot be created or edited from the site. Run in Supabase **SQL Editor**:

```sql
update public.profiles
set role = 'admin', permissions = '{}'
where email = 'your-email@example.com';
```

## Known limitations

- Rate limiting covers only write endpoints (`book` + `cancel`, `apply`, and `upload-url` + finalise) per user; reads, auth, profile, team, notices, health, and IP-based traffic are not rate-limited.

## Future improvements

- Email password reset flow (resets are currently handled via `arnabde085@gmail.com`).
- Moving the Supabase database from Ireland (West EU) to an Indian region (and matching the Vercel function region).
