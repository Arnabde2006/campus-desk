"""PostgreSQL-backed fixed-window rate limiter using the database clock.

Uses one atomic INSERT ... ON CONFLICT DO UPDATE so concurrent Vercel
serverless instances share exact limits with no external cache service.
If the limiter query fails, the error is logged and the request is allowed.
"""

import logging
import math
from uuid import UUID

import psycopg

from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.rate_limit")

DEFAULT_LIMIT = 10
DEFAULT_WINDOW_SECONDS = 60


def enforce_rate_limit(
    bucket: str,
    user_id: UUID,
    *,
    limit: int = DEFAULT_LIMIT,
    window_seconds: int = DEFAULT_WINDOW_SECONDS,
) -> None:
    """Increment and check a per-user fixed-window rate limit bucket.

    Raises AppError(429, "rate_limited", ...) with Retry-After when exceeded.
    Logs and allows the request if the database check itself fails.
    """
    bucket_key = f"{bucket}:{user_id}"

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.rate_limits (bucket_key, count, window_reset_at)
                    VALUES (%s, 1, now() + make_interval(secs => %s))
                    ON CONFLICT (bucket_key) DO UPDATE SET
                        count = CASE
                            WHEN public.rate_limits.window_reset_at <= now() THEN 1
                            ELSE public.rate_limits.count + 1
                        END,
                        window_reset_at = CASE
                            WHEN public.rate_limits.window_reset_at <= now()
                                THEN now() + make_interval(secs => %s)
                            ELSE public.rate_limits.window_reset_at
                        END
                    RETURNING count, window_reset_at, now()
                    """,
                    (bucket_key, window_seconds, window_seconds),
                )
                row = cur.fetchone()
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Rate limit check failed for bucket %s; allowing request", bucket_key)
        return

    if row is None:
        logger.warning("Rate limit query returned no row for bucket %s; allowing request", bucket_key)
        return

    count, window_reset_at, db_now = row
    if count > limit:
        remaining = (window_reset_at - db_now).total_seconds()
        retry_after = max(1, math.ceil(remaining))
        raise AppError(
            status_code=429,
            code="rate_limited",
            message=f"Too many attempts. Try again in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )
