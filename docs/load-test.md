# Live Load Test Summary

- **Status:** FAIL
- **Date (IST):** 2026-12-25 03:56:42 IST
- **Target:** `https://campus-desk-taupe.vercel.app` (live site)
- **Scope:** Single concurrent burst of **50** booking requests from one machine for **5** auto-approval seat(s). Not a sustained load test.

## Request Results

| Metric | Value |
| --- | --- |
| Confirmed | 5 |
| Waitlisted | 41 |
| Errors | 4 |
| Median (p50) latency | 6294.4 ms |
| p95 latency | 11542.8 ms |
| Slowest (max) latency | 11548.5 ms |

## Error Breakdown

- `503:database_unavailable`: 4

## Database Verification

- `seats_total`: 5
- `seats_taken`: 5
- Confirmed rows in DB: 5
- Waitlisted rows in DB: 41
- Integrity check (`seats_taken == confirmed` and `0 <= seats_taken <= 5`): **PASS**

## Notes

- Run failure: 4 request(s) returned errors.

## Cleanup

- Deleted bookings: 46
- Deleted workshops: 1
- Deleted profiles: 50
- Deleted auth users: 50
- Leftovers: None
