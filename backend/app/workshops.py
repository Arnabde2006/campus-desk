from datetime import datetime, timezone
import logging
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, status
import psycopg
from pydantic import BaseModel, ConfigDict, field_validator

from app.auth import AuthenticatedUser, require_complete_profile, require_permission
from app.booking import promote_waitlist
from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.workshops")

router = APIRouter(prefix="/api", tags=["workshops"])

ApprovalMode = Literal["auto", "manual"]

_UPDATABLE_COLUMNS = {
    "title": "title",
    "description": "description",
    "venue": "venue",
    "starts_at": "starts_at",
    "booking_closes_at": "booking_closes_at",
    "seats_total": "seats_total",
    "approval_mode": "approval_mode",
}


def _validate_title(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2 or len(cleaned) > 120:
        raise ValueError("Title must be between 2 and 120 characters.")
    return cleaned


def _validate_description(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) > 2000:
        raise ValueError("Description cannot exceed 2000 characters.")
    return cleaned


def _validate_venue(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2 or len(cleaned) > 120:
        raise ValueError("Venue must be between 2 and 120 characters.")
    return cleaned


def _validate_aware_datetime(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timestamps must include a timezone offset.")
    return value.astimezone(timezone.utc)


def _validate_seats_total(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("Total seats must be a whole number.")
    if value <= 0:
        raise ValueError("Total seats must be greater than 0.")
    return value


class WorkshopCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    description: str = ""
    venue: str
    starts_at: datetime
    booking_closes_at: datetime
    seats_total: int
    approval_mode: ApprovalMode = "auto"

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str) -> str:
        return _validate_title(value)

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str) -> str:
        return _validate_description(value)

    @field_validator("venue")
    @classmethod
    def check_venue(cls, value: str) -> str:
        return _validate_venue(value)

    @field_validator("starts_at", "booking_closes_at")
    @classmethod
    def check_timestamps(cls, value: datetime) -> datetime:
        return _validate_aware_datetime(value)

    @field_validator("seats_total", mode="before")
    @classmethod
    def check_seats_total(cls, value: Any) -> int:
        return _validate_seats_total(value)


class WorkshopUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = None
    description: str | None = None
    venue: str | None = None
    starts_at: datetime | None = None
    booking_closes_at: datetime | None = None
    seats_total: int | None = None
    approval_mode: ApprovalMode | None = None

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Title cannot be empty.")
        return _validate_title(value)

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Description cannot be null.")
        return _validate_description(value)

    @field_validator("venue")
    @classmethod
    def check_venue(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Venue cannot be empty.")
        return _validate_venue(value)

    @field_validator("starts_at", "booking_closes_at")
    @classmethod
    def check_timestamps(cls, value: datetime | None) -> datetime:
        if value is None:
            raise ValueError("Timestamp cannot be empty.")
        return _validate_aware_datetime(value)

    @field_validator("seats_total", mode="before")
    @classmethod
    def check_seats_total(cls, value: Any) -> int:
        if value is None:
            raise ValueError("Total seats cannot be empty.")
        return _validate_seats_total(value)


def _format_ts(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def _student_row_to_workshop(row: tuple[Any, ...], now_utc: datetime) -> dict[str, Any]:
    starts_at: datetime = row[4]
    booking_closes_at: datetime = row[5]
    seats_total: int = row[6]
    seats_taken: int = row[7]
    booking_id = row[9]

    my_booking = None
    if booking_id is not None:
        my_booking = {
            "id": str(booking_id),
            "status": row[10],
            "created_at": _format_ts(row[11]),
        }

    return {
        "id": str(row[0]),
        "title": row[1],
        "description": row[2],
        "venue": row[3],
        "starts_at": _format_ts(starts_at),
        "booking_closes_at": _format_ts(booking_closes_at),
        "seats_total": seats_total,
        "seats_taken": seats_taken,
        "seats_left": max(seats_total - seats_taken, 0),
        "approval_mode": row[8],
        "booking_open": now_utc <= booking_closes_at,
        "my_booking": my_booking,
    }


def _admin_row_to_workshop(row: tuple[Any, ...]) -> dict[str, Any]:
    seats_total: int = row[6]
    seats_taken: int = row[7]
    return {
        "id": str(row[0]),
        "title": row[1],
        "description": row[2],
        "venue": row[3],
        "starts_at": _format_ts(row[4]),
        "booking_closes_at": _format_ts(row[5]),
        "seats_total": seats_total,
        "seats_taken": seats_taken,
        "seats_left": max(seats_total - seats_taken, 0),
        "approval_mode": row[8],
        "pending_count": row[9],
        "confirmed_count": row[10],
        "waitlisted_count": row[11],
        "attended_count": row[12],
        "total_bookings": row[13],
    }


def _raise_for_check_violation(exc: psycopg.errors.CheckViolation) -> None:
    constraint = getattr(exc.diag, "constraint_name", None)
    if constraint == "workshops_booking_window":
        raise AppError(
            status_code=422,
            code="invalid_booking_window",
            message="Booking close time must be on or before the workshop start time.",
        )
    if constraint == "workshops_seats_taken_bounds":
        raise AppError(
            status_code=409,
            code="seats_below_taken",
            message="Total seats cannot be less than seats already taken.",
        )
    raise AppError(
        status_code=422,
        code="validation_error",
        message="Workshop details failed database validation.",
    )


# ---------------------------------------------------------------------------
# Student endpoints (complete profile required)
# ---------------------------------------------------------------------------
@router.get("/workshops")
def list_student_workshops(
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, list[dict[str, Any]]]:
    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        w.id,
                        w.title,
                        w.description,
                        w.venue,
                        w.starts_at,
                        w.booking_closes_at,
                        w.seats_total,
                        w.seats_taken,
                        w.approval_mode,
                        b.id,
                        b.status,
                        b.created_at
                    FROM public.workshops w
                    LEFT JOIN public.bookings b
                      ON b.workshop_id = w.id
                     AND b.student_id = %s
                    WHERE w.starts_at >= %s
                       OR b.id IS NOT NULL
                    ORDER BY w.starts_at ASC
                    """,
                    (user.id, now_utc),
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list student workshops")
        raise AppError(503, "database_unavailable", "Unable to load workshops right now.")

    upcoming: list[dict[str, Any]] = []
    past_booked: list[dict[str, Any]] = []
    for row in rows:
        item = _student_row_to_workshop(row, now_utc)
        if row[4] >= now_utc:
            upcoming.append(item)
        else:
            past_booked.append(item)

    # Show most recent past booked workshops first.
    past_booked.reverse()

    return {
        "upcoming": upcoming,
        "past_booked": past_booked,
    }


@router.get("/workshops/{workshop_id}")
def get_student_workshop(
    workshop_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        w.id,
                        w.title,
                        w.description,
                        w.venue,
                        w.starts_at,
                        w.booking_closes_at,
                        w.seats_total,
                        w.seats_taken,
                        w.approval_mode,
                        b.id,
                        b.status,
                        b.created_at
                    FROM public.workshops w
                    LEFT JOIN public.bookings b
                      ON b.workshop_id = w.id
                     AND b.student_id = %s
                    WHERE w.id = %s
                    """,
                    (user.id, workshop_id),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to fetch student workshop")
        raise AppError(503, "database_unavailable", "Unable to load workshop right now.")

    if row is None:
        raise AppError(404, "workshop_not_found", "Workshop not found.")

    return _student_row_to_workshop(row, now_utc)


# ---------------------------------------------------------------------------
# Admin endpoints (database role='admin' required; no DELETE endpoint)
# ---------------------------------------------------------------------------
@router.get("/admin/workshops")
def list_admin_workshops(
    _admin: AuthenticatedUser = Depends(
        require_permission("manage_workshops", "manage_bookings")
    ),
) -> list[dict[str, Any]]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        w.id,
                        w.title,
                        w.description,
                        w.venue,
                        w.starts_at,
                        w.booking_closes_at,
                        w.seats_total,
                        w.seats_taken,
                        w.approval_mode,
                        COUNT(b.id) FILTER (WHERE b.status = 'pending') AS pending_count,
                        COUNT(b.id) FILTER (WHERE b.status = 'confirmed') AS confirmed_count,
                        COUNT(b.id) FILTER (WHERE b.status = 'waitlisted') AS waitlisted_count,
                        COUNT(b.id) FILTER (WHERE b.status = 'attended') AS attended_count,
                        COUNT(b.id) AS total_bookings
                    FROM public.workshops w
                    LEFT JOIN public.bookings b
                      ON b.workshop_id = w.id
                    GROUP BY w.id
                    ORDER BY w.starts_at ASC
                    """
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list admin workshops")
        raise AppError(503, "database_unavailable", "Unable to load workshops right now.")

    return [_admin_row_to_workshop(row) for row in rows]


@router.post("/admin/workshops", status_code=status.HTTP_201_CREATED)
def create_admin_workshop(
    payload: WorkshopCreate,
    _admin: AuthenticatedUser = Depends(require_permission("manage_workshops")),
) -> dict[str, Any]:
    if payload.booking_closes_at > payload.starts_at:
        raise AppError(
            status_code=422,
            code="invalid_booking_window",
            message="Booking close time must be on or before the workshop start time.",
        )

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.workshops (
                        title,
                        description,
                        venue,
                        starts_at,
                        booking_closes_at,
                        seats_total,
                        approval_mode
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING
                        id,
                        title,
                        description,
                        venue,
                        starts_at,
                        booking_closes_at,
                        seats_total,
                        seats_taken,
                        approval_mode
                    """,
                    (
                        payload.title,
                        payload.description,
                        payload.venue,
                        payload.starts_at,
                        payload.booking_closes_at,
                        payload.seats_total,
                        payload.approval_mode,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
    except psycopg.errors.CheckViolation as exc:
        _raise_for_check_violation(exc)
    except (psycopg.Error, OSError):
        logger.exception("Failed to create workshop")
        raise AppError(503, "database_unavailable", "Unable to create workshop right now.")

    return _admin_row_to_workshop((*row, 0, 0, 0, 0, 0))


@router.patch("/admin/workshops/{workshop_id}")
def update_admin_workshop(
    workshop_id: UUID,
    payload: WorkshopUpdate,
    _admin: AuthenticatedUser = Depends(require_permission("manage_workshops")),
) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise AppError(
            status_code=422,
            code="validation_error",
            message="Provide at least one workshop field to update.",
        )

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                # Lock the workshop row so seat checks and mode checks stay consistent.
                cur.execute(
                    """
                    SELECT starts_at, booking_closes_at, seats_total, seats_taken, approval_mode
                    FROM public.workshops
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (workshop_id,),
                )
                current = cur.fetchone()
                if current is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                (
                    current_starts_at,
                    current_closes_at,
                    current_seats_total,
                    current_seats_taken,
                    current_approval_mode,
                ) = current

                effective_starts_at = updates.get("starts_at", current_starts_at)
                effective_closes_at = updates.get("booking_closes_at", current_closes_at)
                effective_seats_total = updates.get("seats_total", current_seats_total)
                effective_approval_mode = updates.get("approval_mode", current_approval_mode)

                if effective_closes_at > effective_starts_at:
                    raise AppError(
                        status_code=422,
                        code="invalid_booking_window",
                        message="Booking close time must be on or before the workshop start time.",
                    )

                if effective_seats_total < current_seats_taken:
                    raise AppError(
                        status_code=409,
                        code="seats_below_taken",
                        message=(
                            f"Total seats cannot be less than seats already taken ({current_seats_taken})."
                        ),
                    )

                if (
                    "approval_mode" in updates
                    and updates["approval_mode"] != current_approval_mode
                ):
                    cur.execute(
                        "SELECT EXISTS (SELECT 1 FROM public.bookings WHERE workshop_id = %s)",
                        (workshop_id,),
                    )
                    has_bookings = bool(cur.fetchone()[0])
                    if has_bookings:
                        raise AppError(
                            status_code=409,
                            code="approval_mode_locked",
                            message=(
                                "Approval mode cannot be changed after bookings exist for this workshop."
                            ),
                        )

                set_clauses: list[str] = []
                params: list[Any] = []
                for field, value in updates.items():
                    column = _UPDATABLE_COLUMNS[field]
                    set_clauses.append(f"{column} = %s")
                    params.append(value)

                params.append(workshop_id)
                cur.execute(
                    f"""
                    UPDATE public.workshops
                    SET {", ".join(set_clauses)}
                    WHERE id = %s
                    RETURNING
                        id,
                        title,
                        description,
                        venue,
                        starts_at,
                        booking_closes_at,
                        seats_total,
                        seats_taken,
                        approval_mode
                    """,
                    tuple(params),
                )
                updated_row = cur.fetchone()

                if (
                    effective_seats_total > current_seats_total
                    and effective_approval_mode == "auto"
                ):
                    promoted = promote_waitlist(cur, workshop_id)
                    if promoted > 0:
                        updated_row = (
                            *updated_row[:7],
                            updated_row[7] + promoted,
                            updated_row[8],
                        )

                cur.execute(
                    """
                    SELECT
                        COUNT(id) FILTER (WHERE status = 'pending'),
                        COUNT(id) FILTER (WHERE status = 'confirmed'),
                        COUNT(id) FILTER (WHERE status = 'waitlisted'),
                        COUNT(id) FILTER (WHERE status = 'attended'),
                        COUNT(id)
                    FROM public.bookings
                    WHERE workshop_id = %s
                    """,
                    (workshop_id,),
                )
                counts = cur.fetchone()
            conn.commit()
    except AppError:
        raise
    except psycopg.errors.CheckViolation as exc:
        _raise_for_check_violation(exc)
    except (psycopg.Error, OSError):
        logger.exception("Failed to update workshop")
        raise AppError(503, "database_unavailable", "Unable to update workshop right now.")

    return _admin_row_to_workshop((*updated_row, *counts))


@router.get("/admin/workshops/{workshop_id}/bookings")
def list_admin_workshop_bookings(
    workshop_id: UUID,
    _admin: AuthenticatedUser = Depends(require_permission("manage_bookings")),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        id,
                        title,
                        description,
                        venue,
                        starts_at,
                        booking_closes_at,
                        seats_total,
                        seats_taken,
                        approval_mode
                    FROM public.workshops
                    WHERE id = %s
                    """,
                    (workshop_id,),
                )
                workshop_row = cur.fetchone()
                if workshop_row is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                cur.execute(
                    """
                    SELECT
                        b.id,
                        b.workshop_id,
                        b.student_id,
                        b.status,
                        b.created_at,
                        p.name,
                        p.email,
                        p.roll_no,
                        p.department,
                        p.year,
                        p.phone
                    FROM public.bookings b
                    JOIN public.profiles p
                      ON p.id = b.student_id
                    WHERE b.workshop_id = %s
                    ORDER BY b.created_at ASC
                    """,
                    (workshop_id,),
                )
                booking_rows = cur.fetchall()
    except AppError:
        raise
    except (psycopg.Error, OSError):
        logger.exception("Failed to list workshop bookings")
        raise AppError(503, "database_unavailable", "Unable to load bookings right now.")

    pending_count = sum(1 for r in booking_rows if r[3] == "pending")
    confirmed_count = sum(1 for r in booking_rows if r[3] == "confirmed")
    waitlisted_count = sum(1 for r in booking_rows if r[3] == "waitlisted")
    attended_count = sum(1 for r in booking_rows if r[3] == "attended")

    return {
        "workshop": _admin_row_to_workshop(
            (*workshop_row, pending_count, confirmed_count, waitlisted_count, attended_count, len(booking_rows))
        ),
        "bookings": [
            {
                "id": str(r[0]),
                "workshop_id": str(r[1]),
                "student_id": str(r[2]),
                "status": r[3],
                "created_at": _format_ts(r[4]),
                "student": {
                    "name": r[5],
                    "email": r[6],
                    "roll_no": r[7],
                    "department": r[8],
                    "year": r[9],
                    "phone": r[10],
                },
            }
            for r in booking_rows
        ],
    }
