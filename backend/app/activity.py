from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends
import psycopg

from app.auth import AuthenticatedUser, require_complete_profile
from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.activity")

router = APIRouter(prefix="/api", tags=["activity"])


def _format_ts(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


@router.get("/me/activity")
def get_my_activity(
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, list[dict[str, Any]]]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        b.id,
                        b.status,
                        b.created_at,
                        w.id,
                        w.title,
                        w.venue,
                        w.starts_at,
                        w.approval_mode
                    FROM public.bookings b
                    JOIN public.workshops w ON w.id = b.workshop_id
                    WHERE b.student_id = %s
                    ORDER BY w.starts_at DESC, b.created_at DESC
                    """,
                    (user.id,),
                )
                booking_rows = cur.fetchall()

                cur.execute(
                    """
                    SELECT
                        a.id,
                        a.created_at,
                        e.id,
                        e.title,
                        e.submissions_open_at,
                        e.submissions_close_at,
                        e.results_published,
                        s.id,
                        s.updated_at
                    FROM public.applications a
                    JOIN public.events e ON e.id = a.event_id
                    LEFT JOIN public.submissions s ON s.application_id = a.id
                    WHERE a.student_id = %s
                    ORDER BY e.submissions_open_at DESC, a.created_at DESC
                    """,
                    (user.id,),
                )
                application_rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to load student activity")
        raise AppError(503, "database_unavailable", "Unable to load your activity right now.")

    return {
        "bookings": [
            {
                "booking_id": str(r[0]),
                "status": r[1],
                "booked_at": _format_ts(r[2]),
                "workshop_id": str(r[3]),
                "workshop_title": r[4],
                "venue": r[5],
                "starts_at": _format_ts(r[6]),
                "approval_mode": r[7],
            }
            for r in booking_rows
        ],
        "applications": [
            {
                "application_id": str(r[0]),
                "applied_at": _format_ts(r[1]),
                "event_id": str(r[2]),
                "event_title": r[3],
                "submissions_open_at": _format_ts(r[4]),
                "submissions_close_at": _format_ts(r[5]),
                "results_published": bool(r[6]),
                "has_submitted": r[7] is not None,
                "submitted_at": _format_ts(r[8]) if r[8] is not None else None,
            }
            for r in application_rows
        ],
    }
