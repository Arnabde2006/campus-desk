"""Live concurrent booking burst test for Campus Desk.

Creates its own temporary workshop and temporary Supabase Auth users, signs them
in, completes their profiles via the live API, fires all booking requests at the
same moment using a threading.Barrier, verifies database integrity, and always
cleans up every record it created.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
import secrets
import statistics
import sys
import threading
import time
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

from dotenv import dotenv_values
import httpx
import psycopg

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = REPO_ROOT / ".env"
SUMMARY_PATH = REPO_ROOT / "docs" / "load-test.md"
IST_TZ = timezone(timedelta(hours=5, minutes=30))


@dataclass
class RunConfig:
    base_url: str
    database_url: str
    supabase_url: str
    supabase_secret_key: str
    supabase_publishable_key: str
    num_users: int
    seats: int
    write_summary: bool


@dataclass
class RequestResult:
    label: str
    outcome: str  # "confirmed" | "waitlisted" | "error"
    http_status: int | None
    detail: str
    latency_ms: float


@dataclass
class CreatedResources:
    run_id: str
    workshop_id: str | None = None
    user_ids: list[str] = field(default_factory=list)


def _validate_base_url(raw: str) -> str:
    cleaned = raw.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Base URL must start with http:// or https:// and include a host.")
    return cleaned


def _load_config(args: argparse.Namespace) -> RunConfig:
    raw_base_url = args.base_url
    if not raw_base_url:
        raw_base_url = input("Live base URL (e.g. https://campus-desk-taupe.vercel.app): ").strip()
    base_url = _validate_base_url(raw_base_url)

    if args.users < 1:
        raise ValueError("--users must be at least 1.")
    if args.seats < 1:
        raise ValueError("--seats must be at least 1.")

    if not ENV_PATH.exists():
        raise RuntimeError("Root .env file not found.")

    env = dotenv_values(ENV_PATH)
    database_url = (env.get("DATABASE_URL") or "").strip()
    supabase_url = (env.get("SUPABASE_URL") or "").strip().rstrip("/")
    secret_key = (env.get("SUPABASE_SECRET_KEY") or "").strip()
    publishable_key = (
        (env.get("VITE_SUPABASE_PUBLISHABLE_KEY") or "").strip()
        or (env.get("SUPABASE_PUBLISHABLE_KEY") or "").strip()
    )

    missing = []
    if not database_url:
        missing.append("DATABASE_URL")
    if not supabase_url:
        missing.append("SUPABASE_URL")
    if not secret_key:
        missing.append("SUPABASE_SECRET_KEY")
    if not publishable_key:
        missing.append("VITE_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_PUBLISHABLE_KEY)")
    if missing:
        raise RuntimeError(f"Missing required variable(s) in .env: {', '.join(missing)}")

    return RunConfig(
        base_url=base_url,
        database_url=database_url,
        supabase_url=supabase_url,
        supabase_secret_key=secret_key,
        supabase_publishable_key=publishable_key,
        num_users=args.users,
        seats=args.seats,
        write_summary=args.write_summary,
    )


def _supabase_headers(key: str) -> dict[str, str]:
    headers = {
        "apikey": key,
        "Content-Type": "application/json",
    }
    # Legacy JWT keys also accept Authorization: Bearer; new sb_secret_/sb_publishable_ keys do not.
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def _retry_delay(response: httpx.Response | None, attempt: int) -> float:
    if response is not None:
        retry_after = response.headers.get("Retry-After", "").strip()
        if retry_after:
            try:
                return max(0.5, min(float(retry_after), 30.0))
            except ValueError:
                pass
    return min(0.75 * (2 ** attempt), 15.0)


def _request_with_backoff(
    client: httpx.Client,
    method: str,
    url: str,
    *,
    headers: dict[str, str],
    json_body: dict[str, Any] | None = None,
    max_attempts: int = 6,
) -> httpx.Response:
    last_exc_name = "unknown_error"
    for attempt in range(max_attempts):
        try:
            response = client.request(method, url, headers=headers, json=json_body)
        except httpx.HTTPError as exc:
            last_exc_name = type(exc).__name__
            if attempt + 1 >= max_attempts:
                raise RuntimeError(f"HTTP request failed after retries ({last_exc_name}).") from None
            time.sleep(_retry_delay(None, attempt))
            continue

        if response.status_code == 429 or response.status_code >= 500:
            if attempt + 1 >= max_attempts:
                return response
            time.sleep(_retry_delay(response, attempt))
            continue

        return response

    raise RuntimeError(f"HTTP request failed after retries ({last_exc_name}).")


def _extract_error_code(response: httpx.Response) -> str:
    try:
        data = response.json()
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict) and err.get("code"):
                return str(err["code"])
            if data.get("error_code"):
                return str(data["error_code"])
            if data.get("code"):
                return str(data["code"])
    except Exception:
        pass
    return f"http_{response.status_code}"


def _connect_db(database_url: str) -> psycopg.Connection:
    return psycopg.connect(
        database_url,
        prepare_threshold=None,
        connect_timeout=10,
    )


def _create_workshop(database_url: str, seats: int) -> str:
    now = datetime.now(timezone.utc)
    starts_at = now + timedelta(days=7)
    booking_closes_at = now + timedelta(days=6)
    with _connect_db(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO public.workshops (
                    title, description, venue, starts_at, booking_closes_at,
                    seats_total, approval_mode
                )
                VALUES (%s, %s, %s, %s, %s, %s, 'auto')
                RETURNING id
                """,
                (
                    "Load Test Workshop",
                    "Temporary workshop created by scripts/load_test.py",
                    "Load Test Venue",
                    starts_at,
                    booking_closes_at,
                    seats,
                ),
            )
            workshop_id = str(cur.fetchone()[0])
        conn.commit()
    return workshop_id


def _create_and_prepare_users(
    cfg: RunConfig,
    resources: CreatedResources,
) -> list[tuple[str, str]]:
    """Return list of (label, access_token) for all prepared temporary users."""
    admin_headers = _supabase_headers(cfg.supabase_secret_key)
    auth_headers = _supabase_headers(cfg.supabase_publishable_key)
    prepared: list[tuple[str, str]] = []
    run_tag = resources.run_id[:6].upper()

    with httpx.Client(timeout=20.0) as client:
        for i in range(1, cfg.num_users + 1):
            label = f"loadtest-{i:02d}"
            email = f"{label}-{resources.run_id}@campusdesk.test"
            password = secrets.token_urlsafe(24)

            create_resp = _request_with_backoff(
                client,
                "POST",
                f"{cfg.supabase_url}/auth/v1/admin/users",
                headers=admin_headers,
                json_body={
                    "email": email,
                    "password": password,
                    "email_confirm": True,
                    "user_metadata": {"full_name": label},
                },
            )
            if create_resp.status_code >= 300:
                code = _extract_error_code(create_resp)
                raise RuntimeError(
                    f"Failed creating {label} (HTTP {create_resp.status_code}, {code})."
                )

            user_id = str(create_resp.json().get("id") or "").strip()
            if not user_id:
                raise RuntimeError(f"Auth admin API returned no user ID for {label}.")
            # Track immediately so cleanup removes partial setup too.
            resources.user_ids.append(user_id)

            token_resp = _request_with_backoff(
                client,
                "POST",
                f"{cfg.supabase_url}/auth/v1/token?grant_type=password",
                headers=auth_headers,
                json_body={
                    "email": email,
                    "password": password,
                },
            )
            if token_resp.status_code >= 300:
                code = _extract_error_code(token_resp)
                raise RuntimeError(
                    f"Failed signing in {label} (HTTP {token_resp.status_code}, {code})."
                )

            access_token = str(token_resp.json().get("access_token") or "").strip()
            if not access_token:
                raise RuntimeError(f"Token endpoint returned no access_token for {label}.")

            profile_resp = _request_with_backoff(
                client,
                "POST",
                f"{cfg.base_url}/api/me",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                },
                json_body={
                    "name": label,
                    "roll_no": f"LT{run_tag}{i:02d}",
                    "department": "LoadTest",
                    "year": 1,
                    "phone": f"900000{i:04d}",
                },
            )
            if profile_resp.status_code != 201:
                code = _extract_error_code(profile_resp)
                raise RuntimeError(
                    f"Failed completing profile for {label} "
                    f"(HTTP {profile_resp.status_code}, {code})."
                )

            prepared.append((label, access_token))
            if i % 10 == 0 or i == cfg.num_users:
                print(f"Prepared {i}/{cfg.num_users} users...")

    return prepared


def _fire_booking_burst(
    base_url: str,
    workshop_id: str,
    users: list[tuple[str, str]],
) -> list[RequestResult]:
    barrier = threading.Barrier(len(users), timeout=60.0)
    endpoint = f"{base_url}/api/workshops/{workshop_id}/book"

    def worker(item: tuple[str, str]) -> RequestResult:
        label, token = item
        with httpx.Client(timeout=30.0) as client:
            barrier.wait()
            t0 = time.perf_counter()
            try:
                resp = client.post(
                    endpoint,
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Accept": "application/json",
                    },
                )
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
            except httpx.HTTPError as exc:
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                return RequestResult(
                    label=label,
                    outcome="error",
                    http_status=None,
                    detail=type(exc).__name__,
                    latency_ms=elapsed_ms,
                )

        if resp.status_code == 200:
            try:
                status_val = resp.json().get("status")
            except Exception:
                status_val = None
            if status_val == "confirmed":
                return RequestResult(label, "confirmed", 200, "confirmed", elapsed_ms)
            if status_val == "waitlisted":
                return RequestResult(label, "waitlisted", 200, "waitlisted", elapsed_ms)
            return RequestResult(
                label,
                "error",
                200,
                f"unexpected_status_{status_val}",
                elapsed_ms,
            )

        return RequestResult(
            label=label,
            outcome="error",
            http_status=resp.status_code,
            detail=_extract_error_code(resp),
            latency_ms=elapsed_ms,
        )

    results: list[RequestResult] = []
    with ThreadPoolExecutor(max_workers=len(users)) as pool:
        futures = [pool.submit(worker, user_item) for user_item in users]
        for future in as_completed(futures):
            results.append(future.result())
    return results


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, int((pct / 100.0) * len(ordered) + 0.999999) - 1))
    return ordered[index]


def _verify_db(database_url: str, workshop_id: str) -> dict[str, int]:
    with _connect_db(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT seats_total, seats_taken FROM public.workshops WHERE id = %s",
                (workshop_id,),
            )
            ws_row = cur.fetchone()
            if ws_row is None:
                raise RuntimeError("Workshop disappeared before DB verification.")
            seats_total, seats_taken = int(ws_row[0]), int(ws_row[1])

            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE status = 'confirmed'),
                    COUNT(*) FILTER (WHERE status = 'attended'),
                    COUNT(*) FILTER (WHERE status = 'waitlisted'),
                    COUNT(*)
                FROM public.bookings
                WHERE workshop_id = %s
                """,
                (workshop_id,),
            )
            confirmed_db, attended_db, waitlisted_db, total_db = (
                int(v) for v in cur.fetchone()
            )

    return {
        "seats_total": seats_total,
        "seats_taken": seats_taken,
        "confirmed_db": confirmed_db,
        "attended_db": attended_db,
        "waitlisted_db": waitlisted_db,
        "occupied_db": confirmed_db + attended_db,
        "total_db": total_db,
    }


def _cleanup(cfg: RunConfig, resources: CreatedResources) -> dict[str, Any]:
    deleted_bookings = 0
    deleted_workshops = 0
    deleted_profiles = 0
    deleted_auth_users = 0
    leftovers: list[str] = []

    if resources.workshop_id or resources.user_ids:
        try:
            with _connect_db(cfg.database_url) as conn:
                with conn.cursor() as cur:
                    if resources.workshop_id:
                        cur.execute(
                            "DELETE FROM public.bookings WHERE workshop_id = %s",
                            (resources.workshop_id,),
                        )
                        deleted_bookings = cur.rowcount

                        cur.execute(
                            "DELETE FROM public.workshops WHERE id = %s",
                            (resources.workshop_id,),
                        )
                        deleted_workshops = cur.rowcount

                    if resources.user_ids:
                        cur.execute(
                            "DELETE FROM public.profiles WHERE id = ANY(%s::uuid[])",
                            (resources.user_ids,),
                        )
                        deleted_profiles = cur.rowcount
                conn.commit()
        except Exception as exc:
            if resources.workshop_id:
                leftovers.append(f"DB workshop {resources.workshop_id} (and its bookings)")
            if resources.user_ids:
                leftovers.append(f"DB profiles ({len(resources.user_ids)} user IDs)")
            print(f"DB cleanup error ({type(exc).__name__}).", file=sys.stderr)

    admin_headers = _supabase_headers(cfg.supabase_secret_key)
    failed_auth_ids: list[str] = []
    if resources.user_ids:
        with httpx.Client(timeout=20.0) as client:
            for uid in resources.user_ids:
                try:
                    resp = _request_with_backoff(
                        client,
                        "DELETE",
                        f"{cfg.supabase_url}/auth/v1/admin/users/{uid}",
                        headers=admin_headers,
                    )
                    if resp.status_code in (200, 204, 404):
                        deleted_auth_users += 1
                    else:
                        failed_auth_ids.append(f"{uid} (HTTP {resp.status_code})")
                except Exception as exc:
                    failed_auth_ids.append(f"{uid} ({type(exc).__name__})")

    if failed_auth_ids:
        leftovers.append(f"Auth users not deleted: {', '.join(failed_auth_ids)}")

    return {
        "deleted_bookings": deleted_bookings,
        "deleted_workshops": deleted_workshops,
        "deleted_profiles": deleted_profiles,
        "deleted_auth_users": deleted_auth_users,
        "leftovers": leftovers,
    }


def _write_summary(
    cfg: RunConfig,
    timestamp_ist: str,
    confirmed_count: int,
    waitlisted_count: int,
    error_count: int,
    error_breakdown: dict[str, int],
    median_ms: float,
    p95_ms: float,
    max_ms: float,
    db_stats: dict[str, int] | None,
    integrity_ok: bool,
    run_passed: bool,
    failure_reason: str | None,
    cleanup_stats: dict[str, Any],
) -> None:
    SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)
    status_label = "PASS" if run_passed else "FAIL"

    lines = [
        "# Live Load Test Summary",
        "",
        f"- **Status:** {status_label}",
        f"- **Date (IST):** {timestamp_ist}",
        f"- **Target:** `{cfg.base_url}` (live site)",
        f"- **Scope:** Single concurrent burst of **{cfg.num_users}** booking requests from one machine for **{cfg.seats}** auto-approval seat(s). Not a sustained load test.",
        "",
        "## Request Results",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Confirmed | {confirmed_count} |",
        f"| Waitlisted | {waitlisted_count} |",
        f"| Errors | {error_count} |",
        f"| Median (p50) latency | {median_ms:.1f} ms |",
        f"| p95 latency | {p95_ms:.1f} ms |",
        f"| Slowest (max) latency | {max_ms:.1f} ms |",
    ]

    if error_breakdown:
        lines.extend(["", "## Error Breakdown", ""])
        for key, count in sorted(error_breakdown.items()):
            lines.append(f"- `{key}`: {count}")

    if db_stats is not None:
        lines.extend(
            [
                "",
                "## Database Verification",
                "",
                f"- `seats_total`: {db_stats['seats_total']}",
                f"- `seats_taken`: {db_stats['seats_taken']}",
                f"- Confirmed rows in DB: {db_stats['confirmed_db']}",
                f"- Waitlisted rows in DB: {db_stats['waitlisted_db']}",
                f"- Integrity check (`seats_taken == confirmed` and `0 <= seats_taken <= {cfg.seats}`): **{'PASS' if integrity_ok else 'FAIL'}**",
            ]
        )

    if failure_reason:
        lines.extend(["", "## Notes", "", f"- Run failure: {failure_reason}"])

    leftovers = cleanup_stats.get("leftovers") or []
    lines.extend(
        [
            "",
            "## Cleanup",
            "",
            f"- Deleted bookings: {cleanup_stats['deleted_bookings']}",
            f"- Deleted workshops: {cleanup_stats['deleted_workshops']}",
            f"- Deleted profiles: {cleanup_stats['deleted_profiles']}",
            f"- Deleted auth users: {cleanup_stats['deleted_auth_users']}",
            f"- Leftovers: {'None' if not leftovers else '; '.join(leftovers)}",
            "",
        ]
    )

    SUMMARY_PATH.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Campus Desk live concurrent booking burst test.")
    parser.add_argument("--base-url", help="Live site base URL (e.g. https://campus-desk-taupe.vercel.app)")
    parser.add_argument("--users", type=int, default=50, help="Number of concurrent test users (default: 50)")
    parser.add_argument("--seats", type=int, default=5, help="Seats on the temporary workshop (default: 5)")
    parser.add_argument(
        "--write-summary",
        action="store_true",
        help="Write docs/load-test.md after this run (even if it fails).",
    )
    args = parser.parse_args()

    cfg = _load_config(args)
    run_id = uuid4().hex[:8]
    resources = CreatedResources(run_id=run_id)
    timestamp_ist = datetime.now(IST_TZ).strftime("%Y-%m-%d %H:%M:%S IST")

    confirmed_count = 0
    waitlisted_count = 0
    error_count = 0
    error_breakdown: dict[str, int] = {}
    median_ms = 0.0
    p95_ms = 0.0
    max_ms = 0.0
    db_stats: dict[str, int] | None = None
    integrity_ok = False
    failure_reason: str | None = None
    cleanup_stats: dict[str, Any] = {
        "deleted_bookings": 0,
        "deleted_workshops": 0,
        "deleted_profiles": 0,
        "deleted_auth_users": 0,
        "leftovers": [],
    }

    print(f"=== Campus Desk Load Test ({run_id}) ===")
    print(f"Date: {timestamp_ist}")
    print(f"Target: {cfg.base_url}")
    print(f"Users: {cfg.num_users} | Seats: {cfg.seats}")
    print("Note: single concurrent burst from one machine (not a sustained load test).")

    try:
        print("Creating temporary workshop...")
        resources.workshop_id = _create_workshop(cfg.database_url, cfg.seats)
        print(f"Workshop created: {resources.workshop_id}")

        print(f"Creating {cfg.num_users} temporary users and completing profiles...")
        prepared_users = _create_and_prepare_users(cfg, resources)

        print(f"Firing {len(prepared_users)} simultaneous booking requests...")
        results = _fire_booking_burst(cfg.base_url, resources.workshop_id, prepared_users)

        latencies = [r.latency_ms for r in results]
        confirmed_count = sum(1 for r in results if r.outcome == "confirmed")
        waitlisted_count = sum(1 for r in results if r.outcome == "waitlisted")
        error_count = sum(1 for r in results if r.outcome == "error")
        for r in results:
            if r.outcome == "error":
                key = f"{r.http_status}:{r.detail}" if r.http_status is not None else r.detail
                error_breakdown[key] = error_breakdown.get(key, 0) + 1

        median_ms = statistics.median(latencies) if latencies else 0.0
        p95_ms = _percentile(latencies, 95)
        max_ms = max(latencies) if latencies else 0.0

        print("\n--- Results ---")
        print(f"Confirmed:  {confirmed_count}")
        print(f"Waitlisted: {waitlisted_count}")
        print(f"Errors:     {error_count}")
        if error_breakdown:
            print("Error breakdown:")
            for key, count in sorted(error_breakdown.items()):
                print(f"  {key}: {count}")
        print(f"Median (p50): {median_ms:.1f} ms")
        print(f"p95:          {p95_ms:.1f} ms")
        print(f"Slowest:      {max_ms:.1f} ms")

        db_stats = _verify_db(cfg.database_url, resources.workshop_id)
        integrity_ok = (
            db_stats["seats_taken"] == db_stats["occupied_db"]
            and 0 <= db_stats["seats_taken"] <= cfg.seats
            and db_stats["occupied_db"] <= cfg.seats
        )
        print("\n--- DB Verification ---")
        print(f"seats_total:   {db_stats['seats_total']}")
        print(f"seats_taken:   {db_stats['seats_taken']}")
        print(f"confirmed_db:  {db_stats['confirmed_db']}")
        print(f"attended_db:   {db_stats['attended_db']}")
        print(f"waitlisted_db: {db_stats['waitlisted_db']}")
        print(f"Integrity:     {'PASS' if integrity_ok else 'FAIL'}")

        if not integrity_ok:
            failure_reason = "Database seat integrity check failed."
        elif error_count > 0:
            failure_reason = f"{error_count} request(s) returned errors."
        elif confirmed_count != min(cfg.num_users, cfg.seats):
            failure_reason = (
                f"Expected {min(cfg.num_users, cfg.seats)} confirmed, got {confirmed_count}."
            )
    except KeyboardInterrupt:
        failure_reason = "Interrupted by user."
        print("\nInterrupted by user; running cleanup...", file=sys.stderr)
    except Exception as exc:
        failure_reason = str(exc)
        print(f"\nRun error: {failure_reason}", file=sys.stderr)
    finally:
        print("\n--- Cleanup ---")
        cleanup_stats = _cleanup(cfg, resources)
        print(f"Deleted bookings:   {cleanup_stats['deleted_bookings']}")
        print(f"Deleted workshops:  {cleanup_stats['deleted_workshops']}")
        print(f"Deleted profiles:   {cleanup_stats['deleted_profiles']}")
        print(f"Deleted auth users: {cleanup_stats['deleted_auth_users']}")
        if cleanup_stats["leftovers"]:
            print("LEFTOVERS:")
            for item in cleanup_stats["leftovers"]:
                print(f"  - {item}")
        else:
            print("Leftovers: None")

        run_passed = (
            failure_reason is None
            and integrity_ok
            and error_count == 0
            and not cleanup_stats["leftovers"]
        )
        if cfg.write_summary:
            _write_summary(
                cfg=cfg,
                timestamp_ist=timestamp_ist,
                confirmed_count=confirmed_count,
                waitlisted_count=waitlisted_count,
                error_count=error_count,
                error_breakdown=error_breakdown,
                median_ms=median_ms,
                p95_ms=p95_ms,
                max_ms=max_ms,
                db_stats=db_stats,
                integrity_ok=integrity_ok,
                run_passed=run_passed,
                failure_reason=failure_reason,
                cleanup_stats=cleanup_stats,
            )
            print(f"Summary written to {SUMMARY_PATH.relative_to(REPO_ROOT)}")

    return 0 if (failure_reason is None and integrity_ok and error_count == 0 and not cleanup_stats["leftovers"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
