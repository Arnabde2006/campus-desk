# Campus Desk

Web app for college workshop seat booking and event submissions.

Current scope covers the project foundation, PostgreSQL schema, Google and email/password login via Supabase Auth, student profiles, the public `/privacy` page, workshops with full booking logic, events with private signed-URL submissions and blind judging, results publishing, and My Activity. QR check-in is not implemented yet.

## Stack

- `frontend/`: React + Vite (JavaScript / JSX), `react-router-dom`, `@supabase/supabase-js`
- `backend/`: FastAPI (Python 3.13), `psycopg` v3 (plain parameterised SQL, no ORM), `PyJWT[crypto]` (asymmetric JWKS verification)
- Database & Auth: Supabase PostgreSQL (`supabase/schema.sql`) and Supabase Auth (Google OAuth, asymmetric JWT signing keys)
- Hosting: Single Vercel project using Vercel Services (`vercel.json`)

## Structure

```text
campus-desk/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Layout.css
│   │   │   └── Layout.jsx
│   │   ├── context/
│   │   │   └── AuthContext.jsx
│   │   ├── lib/
│   │   │   ├── api.js
│   │   │   ├── supabase.js
│   │   │   └── validation.js
│   │   ├── pages/
│   │   │   ├── AuthCallbackPage.jsx
│   │   │   ├── HomePage.jsx
│   │   │   ├── NotFoundPage.jsx
│   │   │   ├── PrivacyPage.jsx
│   │   │   └── ProfilePage.jsx
│   │   ├── styles/tokens.css
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── backend/
│   ├── app/
│   │   ├── auth.py
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── errors.py
│   │   └── profiles.py
│   ├── main.py
│   └── requirements.txt
├── supabase/
│   └── schema.sql
├── vercel.json
├── .env.example
└── .gitignore
```

## Prerequisites

- Windows with PowerShell
- Python 3.13 (or 3.11+)
- Node.js and npm
- A Supabase project using asymmetric JWT signing keys (ES256/RS256)
- A Google Cloud OAuth 2.0 client configured in Supabase Auth

## 1. Set Up Supabase Database & Google Auth

1. Open your Supabase project dashboard and run `supabase/schema.sql` in **SQL Editor**, then run `supabase/migrations/20261223_add_team_roles.sql` (safe to run multiple times).
2. Confirm all seven tables exist with Row Level Security enabled and no public policies.
3. Go to **Authentication -> Sign In / Providers -> Google**, enable Google, and paste your Google OAuth Client ID and Client Secret.
4. Under **Authentication -> Sign In / Providers -> Email**, keep Email enabled with **Confirm email** turned **off** (no email-sending flow is used; passwords go strictly to Supabase Auth and never to our backend).
5. Go to **Authentication -> URL Configuration** and add your **Redirect URLs**:
   - Local development: `http://localhost:5173/auth/callback`
   - Production: `https://<your-vercel-domain>/auth/callback`
5. Set **Site URL** to your production domain (or `http://localhost:5173` during local-only testing).
6. Go to **Storage -> Buckets -> New bucket** and create a **private** bucket named `submissions` with:
   - File size limit: `2 MB`
   - Allowed MIME types: `application/pdf`, `image/png`, `image/jpeg`, `image/webp`
   - No public policies (the backend creates short-lived signed upload and view URLs using `SUPABASE_SECRET_KEY`).

## 2. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root:

```powershell
Copy-Item .env.example .env
```

Fill in all four active variables:

- `DATABASE_URL`: Supabase **Transaction Pooler** connection string (port `6543`). Prepared statements are disabled in `backend/app/db.py` (`prepare_threshold=None`) for serverless safety.
- `SUPABASE_URL`: Your Supabase project URL (`https://<project-ref>.supabase.co`), used by the backend to fetch and cache JWKS from `/auth/v1/.well-known/jwks.json`.
- `SUPABASE_SECRET_KEY`: Backend-only key used for Supabase Storage signed upload/view URLs and object verification. If unset, only storage endpoints return `503`; health, login, and workshops keep working.
- `VITE_SUPABASE_URL`: Same Supabase project URL, read by Vite via `envDir: '..'`.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: Your Supabase publishable (`anon`) key.

Do not commit `.env`. Never put `SUPABASE_SECRET_KEY` or `DATABASE_URL` in frontend code or any `VITE_` variable.

## 3. Run the Backend (PowerShell)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

If PowerShell blocks script activation for the current session:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\venv\Scripts\Activate.ps1
```

Key endpoints:

- `GET /api/health` — checks PostgreSQL connectivity (`200` connected, `503` unavailable).
- `GET /api/me` — protected; returns `{ "profile_complete": bool, "email": "...", "profile": ... }`.
- `POST /api/me` — protected; creates the student profile (`id` and `email` taken only from the verified JWT; `role` is never accepted from the client).
- `PATCH /api/me` — protected; updates `name`, `roll_no`, `department`, `year`, or `phone`.
- `GET /api/workshops` — complete profile required; returns `{ "upcoming": [...], "past_booked": [...] }`.
- `GET /api/workshops/{workshop_id}` — complete profile required; returns workshop details, `seats_left`, `booking_open`, and `my_booking`.
- `POST /api/workshops/{workshop_id}/book` — stub (`501 not_implemented`, `backend/app/booking.py`).
- `POST /api/workshops/{workshop_id}/cancel` — stub (`501 not_implemented`, `backend/app/booking.py`).
- `GET /api/admin/workshops` — admin DB role required; lists workshops with booking counts.
- `POST /api/admin/workshops` — admin DB role required; creates a workshop (no delete route).
- `PATCH /api/admin/workshops/{workshop_id}` — admin DB role required; edits a workshop (`seats_total >= seats_taken`; `approval_mode` locked once bookings exist).
- `GET /api/admin/workshops/{workshop_id}/bookings` — admin DB role required; lists bookings joined with student details.
- `POST /api/admin/bookings/{booking_id}/approve` — admin; approves a `pending` or `waitlisted` booking if a seat is free.
- `POST /api/admin/bookings/{booking_id}/reject` — admin; rejects a booking (frees seat and promotes waitlist if `confirmed` in `auto` mode).
- `GET /api/me/activity` — complete profile required; returns student bookings and event applications.
- `GET /api/events` / `GET /api/events/{event_id}` — complete profile required; lists/shows events and the student's application/submission status.
- `POST /api/events/{event_id}/apply` — allowed only before `submissions_open_at`.
- `POST /api/events/{event_id}/submission/upload-url` — applicant only, between open and close; generates an opaque random path (max `2 MB`, PDF/PNG/JPG/WebP, no upsert).
- `POST /api/events/{event_id}/submission` — finalises submission after verifying path ownership plus stored size and MIME type; deletes rejected/replaced files best-effort.
- `GET /api/events/{event_id}/submission/file-url` — short-lived signed URL for the student's own file.
- `GET /api/events/{event_id}/results` — hidden until published; returns student's average + `RANK()` and top 3 (with tied ranks included).
- `GET/POST /api/admin/events`, `PATCH /api/admin/events/{event_id}` — admin event management (dates locked once published; no delete route).
- `GET /api/admin/events/{event_id}/applicants` — admin applicants list with student details.
- `GET /api/admin/events/{event_id}/judging` — strictly blind before publishing (no name, email, roll number, student ID, `file_path`, or original filename).
- `GET /api/admin/submissions/{submission_id}/file-url` — short-lived signed URL (5 min) for judges.
- `PUT /api/admin/submissions/{submission_id}/score` — upsert `0`–`10` score (locked once results are published).
- `POST /api/admin/events/{event_id}/publish` — `publish_results` permission required; allowed only after `submissions_close_at` and when every submission has at least one score.
- `GET /api/admin/team` — head `admin` only; lists coordinators and permissions.
- `GET /api/admin/team/lookup?email=...` — head `admin` only; returns `name` and `roll_no` of a completed student profile to confirm before adding.
- `POST /api/admin/team/coordinators`, `PATCH /api/admin/team/coordinators/{user_id}`, `DELETE /api/admin/team/coordinators/{user_id}` — head `admin` only; promotes, updates, or removes coordinators. Nobody can create or modify an `admin` from the site.

Team roles: `student`, `coordinator` (with granular permissions: `manage_workshops`, `manage_bookings`, `manage_events`, `judge_entries`, `publish_results`), and `admin` (head, implicitly has all permissions). Role and permissions are read from PostgreSQL on every request.

Note: `pytest` automatically applies `supabase/migrations/*.sql` to `TEST_DATABASE_URL` only (never to `DATABASE_URL`).

All timestamps are stored as `timestamptz` (UTC) and entered/displayed in IST (`Asia/Kolkata`).

To promote your own account to admin for local testing, run in Supabase **SQL Editor**:

```sql
update public.profiles
set role = 'admin'
where email = 'your-email@example.com';
```

Missing, invalid, expired, or unsupported-algorithm (including `HS256`) tokens return `401`. A duplicate `roll_no` returns `409` with `error.code: "duplicate_roll_no"`.

## 4. Run the Frontend (PowerShell)

In a second PowerShell terminal from the repository root:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite reads the root `.env` (`envDir: '..'`) and proxies `/api` requests to `http://127.0.0.1:8000`.

Routes:

- `/` — public home page (redirects to `/profile` when signed in with an incomplete profile).
- `/workshops` — student workshops list (requires sign-in and complete profile; upcoming plus past booked).
- `/workshops/:workshopId` — workshop detail view with one status-aware action button (hits `501` stubs).
- `/admin/workshops` — admin workshop table and create/edit form (requires DB `role = 'admin'`).
- `/admin/workshops/:workshopId/bookings` — admin bookings table with student details and Approve/Reject buttons (`manage_bookings`).
- `/admin/events` — admin events table and create/edit form (`manage_events`, `judge_entries`, or `publish_results`).
- `/admin/events/:eventId/applicants` — event applicants table (`manage_events` only).
- `/admin/events/:eventId/judging` — blind judging and publish page (`judge_entries` or `publish_results`).
- `/admin/team` — head-admin team management page (`admin` only; warns when assigning both `manage_events` and `judge_entries`).
- `/profile` — complete or edit student profile (requires sign-in).
- `/privacy` — public privacy notice linked in the footer.
- `/auth/callback` — handles Google OAuth PKCE redirect.

Production build check:

```powershell
cd frontend
npm run build
```

## 5. Deploy to Vercel

1. Import this repository into Vercel as a single project (keep Root Directory as the repository root so `vercel.json` is used).
2. Add `DATABASE_URL`, `SUPABASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` in **Project Settings -> Environment Variables**.
3. Deploy and add `https://<your-vercel-domain>/auth/callback` to Supabase **Redirect URLs**.
4. Hard-refresh `/privacy`, `/profile`, and `/auth/callback` on the deployed site to confirm none return `404`.

## Error Format

All API errors use one JSON shape with no stack traces or internal details:

```json
{
  "error": {
    "code": "duplicate_roll_no",
    "message": "A student profile with that roll number already exists."
  }
}
```

## Verification Checklist

### Demo accounts (test data only)

The Sign in tab displays a **Demo accounts for testing** box with **Use** buttons that pre-fill the form without signing in (password change is hidden for these accounts):

- **Admin**: `demoadmin@campusdesk.test` / `DemoAdmin@2026`
- **Coordinator**: `democoordinator@campusdesk.test` / `DemoCoord@2026`
- **Student**: `demostudent@campusdesk.test` / `DemoStudent@2026`

- `GET /api/health` returns `200` with `database: "connected"`.
- `GET /api/me` without a token, with a malformed token, or with an `HS256` token returns `401`.
- Starting FastAPI without `DATABASE_URL` or `SUPABASE_URL` fails immediately naming the missing variable.
- `/` and `/privacy` load without signing in; `/privacy` is linked in the footer on every page.
- Create an email/password account (min 8 chars, confirm password), verify it signs in immediately and redirects to `/profile`; test **Forgot password?** shows `Email arnabde085@gmail.com from your registered address to reset it.`; test **Change password** on `/profile` appears only for email accounts and rejects an incorrect current password.
- Google login redirects to `/auth/callback`, pre-fills the editable profile name from Google when available, persists across refreshes, and sends first-time users to `/profile`.
- Visiting `/` while signed in with an incomplete profile redirects to `/profile` until saved; `/privacy` and Log out remain accessible.
- Submitting `POST /api/me` or `PATCH /api/me` with a `roll_no` already used by another account returns `409` (`duplicate_roll_no`) and displays the error inline on the Roll number field.
- Sending `role`, `id`, or `email` in `POST /api/me` or `PATCH /api/me` returns `422`.
- After signing in and saving the profile, refreshing the browser keeps you signed in and shows your details on `/` and `/profile`.
- Log out clears the session and returns the signed-out home state.
