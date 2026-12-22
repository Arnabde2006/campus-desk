# Campus Desk

Foundation repository for Campus Desk, a college workshop seat booking and event submissions web app.

Current scope covers project setup and the PostgreSQL database schema only. Login, booking, submission, and admin features are not implemented yet.

## Stack

- `frontend/`: React + Vite (JavaScript / JSX)
- `backend/`: FastAPI (Python 3.13) with `psycopg` v3 (plain parameterised SQL, no ORM)
- Database: Supabase PostgreSQL (`supabase/schema.sql`)
- Hosting: Single Vercel project using Vercel Services (`vercel.json`)

## Structure

```text
campus-desk/
├── frontend/
│   ├── src/
│   │   ├── styles/tokens.css
│   │   ├── App.jsx
│   │   ├── App.css
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── backend/
│   ├── app/
│   │   ├── config.py
│   │   ├── db.py
│   │   └── errors.py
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
- A Supabase project

## 1. Set Up the Database

1. Open your Supabase project dashboard and go to **SQL Editor**.
2. Paste and run the contents of `supabase/schema.sql`.
3. Confirm all seven tables exist under **Table Editor**: `profiles`, `workshops`, `bookings`, `events`, `applications`, `submissions`, and `scores`.
4. Confirm Row Level Security (RLS) is enabled on every table with no public policies.

## 2. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root and set `DATABASE_URL`:

```powershell
Copy-Item .env.example .env
```

Use Supabase's **Transaction Pooler** connection string (port `6543`, from **Connect** in the Supabase dashboard). Prepared statements are disabled in `backend/app/db.py` (`prepare_threshold=None`) so it works safely with the transaction pooler in serverless environments.

Do not commit `.env`. Never place `SUPABASE_SECRET_KEY` in frontend code or in any `VITE_` variable.

## 3. Run the Backend (PowerShell)

Open a PowerShell terminal in the repository root:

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

Check the endpoint:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
```

Expected response when the database is reachable:

```json
{
  "status": "ok",
  "database": "connected"
}
```

## 4. Run the Frontend (PowerShell)

Open a second PowerShell terminal in the repository root:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` requests to `http://127.0.0.1:8000`.

To verify the production build:

```powershell
cd frontend
npm run build
```

## 5. Deploy to Vercel

1. Import the GitHub repository into Vercel as a single project (leave the Root Directory as the repository root so Vercel reads `vercel.json`).
2. Add `DATABASE_URL` in **Project Settings -> Environment Variables** using the Supabase Transaction Pooler URI (port `6543`).
3. Deploy. Vercel Services routes `/api/*` to `backend/main.py` (`main:app`) and all other paths to the `frontend/` Vite app.

## Error Format

All API errors use a single JSON envelope without stack traces or internal details:

```json
{
  "error": {
    "code": "database_unavailable",
    "message": "Database connection check failed."
  }
}
```

## Quick Verification Checklist

- Running `uvicorn main:app` without `DATABASE_URL` set fails immediately with a message naming `DATABASE_URL`.
- `GET http://127.0.0.1:8000/api/health` returns HTTP `200` with `database: "connected"` when `DATABASE_URL` points to Supabase.
- `GET http://127.0.0.1:8000/api/health` returns HTTP `503` with `error.code: "database_unavailable"` when the database cannot be reached.
- `GET http://127.0.0.1:8000/api/does-not-exist` returns HTTP `404` in the shared JSON error format.
- The frontend shows loading (amber), healthy (green), and error (red-orange) states when you load the page with the backend running or stopped.
