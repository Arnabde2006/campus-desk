# Live Load Test Summary

- **Target:** `https://campus-desk-taupe.vercel.app` (live site)
- **Scope:** Single concurrent burst of **50** booking requests from one machine for **5** auto-approval seat(s). Not a sustained load test.

---

## Run 1 (before region change)

- **Status:** FAIL
- **Date (IST):** 2026-12-25 03:56:42 IST

### Request Results

| Metric | Value |
| --- | --- |
| Confirmed | 5 |
| Waitlisted | 41 |
| Errors | 4 |
| Median (p50) latency | 6294.4 ms |
| p95 latency | 11542.8 ms |
| Slowest (max) latency | 11548.5 ms |

### Error Breakdown

- `503:database_unavailable`: 4

### Database Verification

- `seats_total`: 5
- `seats_taken`: 5
- Confirmed rows in DB: 5
- Waitlisted rows in DB: 41
- Integrity check (`seats_taken == confirmed` and `0 <= seats_taken <= 5`): **PASS**

### Notes

- Run failure: 4 request(s) returned errors.

### Cleanup

- Deleted bookings: 46
- Deleted workshops: 1
- Deleted profiles: 50
- Deleted auth users: 50
- Leftovers: None

---

## Run 2 (function region set to `dub1`)

- **Status:** PASS
- **Date (IST):** 2026-12-25 04:04:32 IST
- **Change since Run 1:** Only the Vercel function region changed, now `dub1` (co-located with the Supabase database in West EU, Ireland). No app code changed.

### Request Results

| Metric | Value |
| --- | --- |
| Confirmed | 5 |
| Waitlisted | 45 |
| Errors | 0 |
| Median (p50) latency | 2367.2 ms |
| p95 latency | 2599.6 ms |
| Slowest (max) latency | 2622.2 ms |

### Database Verification

- `seats_total`: 5
- `seats_taken`: 5
- Confirmed rows in DB: 5
- Waitlisted rows in DB: 45
- Integrity check (`seats_taken == confirmed` and `0 <= seats_taken <= 5`): **PASS**

### Cleanup

- Deleted bookings: 50
- Deleted workshops: 1
- Deleted profiles: 50
- Deleted auth users: 50
- Leftovers: None

---

## Run 3 (with PostgreSQL rate limiting)

- **Status:** PASS
- **Date (IST):** 2026-12-25 04:19:03 IST
- **Change since Run 2:** PostgreSQL per-user rate limiting was added (10/min combined for `book` + `cancel`). Still in region `dub1`.

### Request Results

| Metric | Value |
| --- | --- |
| Confirmed | 5 |
| Waitlisted | 45 |
| Errors | 0 |
| Median (p50) latency | 2153.9 ms |
| p95 latency | 2429.6 ms |
| Slowest (max) latency | 2494.7 ms |

### Database Verification

- `seats_total`: 5
- `seats_taken`: 5
- Confirmed rows in DB: 5
- Waitlisted rows in DB: 45
- Integrity check (`seats_taken == confirmed` and `0 <= seats_taken <= 5`): **PASS**

### Cleanup

- Deleted bookings: 50
- Deleted workshops: 1
- Deleted profiles: 50
- Deleted auth users: 50
- Leftovers: None
