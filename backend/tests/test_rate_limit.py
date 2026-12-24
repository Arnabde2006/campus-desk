from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import psycopg
import pytest


@pytest.fixture()
def rate_limit_cleanup(test_db_url: str):
    from app.db import get_connection

    keys: list[str] = []

    def track(bucket: str, user_id):
        keys.append(f"{bucket}:{user_id}")
        return user_id

    yield track

    if keys:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM public.rate_limits WHERE bucket_key = ANY(%s)",
                    (keys,),
                )
            conn.commit()


def test_under_and_over_limit_returns_429_with_retry_after(test_db_url, rate_limit_cleanup):
    from app.errors import AppError
    from app.rate_limit import enforce_rate_limit

    user_id = rate_limit_cleanup("booking", uuid4())

    for _ in range(10):
        enforce_rate_limit("booking", user_id)

    with pytest.raises(AppError) as exc:
        enforce_rate_limit("booking", user_id)

    assert exc.value.status_code == 429
    assert exc.value.code == "rate_limited"
    assert exc.value.headers is not None
    retry_after = int(exc.value.headers["Retry-After"])
    assert 1 <= retry_after <= 60
    assert exc.value.message == f"Too many attempts. Try again in {retry_after} seconds."


def test_window_reset_allows_requests_again(test_db_url, rate_limit_cleanup):
    from app.db import get_connection
    from app.errors import AppError
    from app.rate_limit import enforce_rate_limit

    user_id = rate_limit_cleanup("apply", uuid4())

    for _ in range(10):
        enforce_rate_limit("apply", user_id)

    with pytest.raises(AppError) as exc:
        enforce_rate_limit("apply", user_id)
    assert exc.value.status_code == 429

    # Move the window expiry into the past using the database clock.
    past = datetime.now(timezone.utc) - timedelta(seconds=5)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE public.rate_limits
                SET window_reset_at = %s
                WHERE bucket_key = %s
                """,
                (past, f"apply:{user_id}"),
            )
        conn.commit()

    # Next request resets the counter and succeeds.
    enforce_rate_limit("apply", user_id)


def test_separate_users_have_independent_buckets(test_db_url, rate_limit_cleanup):
    from app.errors import AppError
    from app.rate_limit import enforce_rate_limit

    user_a = rate_limit_cleanup("submission", uuid4())
    user_b = rate_limit_cleanup("submission", uuid4())

    for _ in range(10):
        enforce_rate_limit("submission", user_a)

    with pytest.raises(AppError) as exc:
        enforce_rate_limit("submission", user_a)
    assert exc.value.status_code == 429

    # User B is completely unaffected.
    enforce_rate_limit("submission", user_b)


def test_concurrent_requests_allow_exactly_ten(test_db_url, rate_limit_cleanup):
    from app.errors import AppError
    from app.rate_limit import enforce_rate_limit

    user_id = rate_limit_cleanup("booking", uuid4())

    def attempt(_i):
        try:
            enforce_rate_limit("booking", user_id)
            return "ok"
        except AppError as exc:
            return exc.status_code

    with ThreadPoolExecutor(max_workers=20) as pool:
        outcomes = list(pool.map(attempt, range(20)))

    assert outcomes.count("ok") == 10
    assert outcomes.count(429) == 10


def test_limiter_failure_logs_and_allows_request(monkeypatch):
    from app import rate_limit

    def broken_connect():
        raise psycopg.OperationalError("simulated limiter outage")

    monkeypatch.setattr(rate_limit, "get_connection", broken_connect)

    # Must not raise when the rate limiter database query fails.
    rate_limit.enforce_rate_limit("booking", uuid4())
