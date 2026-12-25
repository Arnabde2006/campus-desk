"""Workshop booking stubs.

These functions and routes are intentionally unimplemented placeholders returning
HTTP 501 (not_implemented). Implement all booking and seat-allocation logic here
using a single database transaction with proper row locking.

Shared invariants across all booking operations:
- No overbooking under concurrency: lock the workshop row (SELECT ... FOR UPDATE)
  or use conditional atomic updates so 0 <= seats_taken <= seats_total always holds.
- Auto vs manual approval:
  - In 'auto' mode, confirm immediately when seats_taken < seats_total; otherwise
    place the student on the waitlist with status='waitlisted'.
  - In 'manual' mode, record the booking with status='pending' for admin review;
    do not increment seats_taken until an admin approves it.
- Waitlist ordering: always promote in strict FIFO order by created_at ASC.
- Rebooking: when a previously cancelled or rejected student books again, reset
  created_at = now() so they join the back of the queue / waitlist.
- Booking cutoff: reject new bookings and rebookings when now() > booking_closes_at.
- Increasing seats_total: when an admin raises seats_total on a workshop whose
  approval_mode is 'auto', promote waitlisted students in created_at ASC order
  up to the new available capacity (no automatic promotion in 'manual' mode).
- Cancelling bookings:
  - Cancelling a 'confirmed' booking frees the seat (decrement seats_taken) and
    promotes the next 'waitlisted' student in created_at ASC order (in 'auto' mode).
  - Cancelling a 'pending' or 'waitlisted' booking must NOT change seats_taken.
"""

import logging
from uuid import UUID

from fastapi import APIRouter, Depends
import psycopg

from app.auth import AuthenticatedUser, require_complete_profile, require_permission
from app.db import get_connection
from app.errors import AppError
from app.rate_limit import enforce_rate_limit

logger = logging.getLogger("campus_desk.booking")

router = APIRouter(prefix="/api", tags=["bookings"])


def promote_waitlist(cur: psycopg.Cursor, workshop_id: UUID) -> int:
    """Promote oldest waitlisted bookings into open seats for an auto workshop.

    Caller MUST already hold the workshop row lock (SELECT ... FOR UPDATE) in
    the active transaction. Does not commit.
    """
    cur.execute(
        """
        SELECT seats_total, seats_taken, approval_mode, now() >= starts_at
        FROM public.workshops
        WHERE id = %s
        """,
        (workshop_id,),
    )
    workshop = cur.fetchone()
    if workshop is None:
        return 0

    seats_total, seats_taken, approval_mode, has_started = workshop
    if approval_mode != "auto" or has_started:
        return 0

    free_seats = seats_total - seats_taken
    if free_seats <= 0:
        return 0

    cur.execute(
        """
        SELECT id
        FROM public.bookings
        WHERE workshop_id = %s
          AND status = 'waitlisted'
        ORDER BY created_at ASC, id ASC
        LIMIT %s
        FOR UPDATE
        """,
        (workshop_id, free_seats),
    )
    rows = cur.fetchall()
    if not rows:
        return 0

    promoted_ids = [row[0] for row in rows]
    cur.execute(
        """
        UPDATE public.bookings
        SET status = 'confirmed'
        WHERE id = ANY(%s)
        """,
        (promoted_ids,),
    )
    cur.execute(
        """
        UPDATE public.workshops
        SET seats_taken = seats_taken + %s
        WHERE id = %s
        """,
        (len(promoted_ids), workshop_id),
    )
    return len(promoted_ids)


def book_seat(workshop_id: UUID, student_id: UUID) -> dict[str, object]:
    """Reserve a seat (or request/join waitlist) for a student in a workshop.

    Rules to enforce when implementing:
    - Prevent overbooking under concurrency (lock workshop row; keep
      0 <= seats_taken <= seats_total).
    - Reject booking after booking_closes_at.
    - 'auto' approval_mode: confirm and increment seats_taken if a seat is free,
      otherwise insert/update as 'waitlisted'.
    - 'manual' approval_mode: insert/update as 'pending' without changing seats_taken.
    - Waitlist order is FIFO by created_at ASC.
    - On rebooking after 'cancelled' or 'rejected', reset created_at = now().
    - When seats_total is later increased in 'auto' mode, waitlisted students
      should be promoted in created_at ASC order.
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Lock the workshop row
                cur.execute(
                    """
                    SELECT seats_total, seats_taken, approval_mode,
                           now() > booking_closes_at
                    FROM public.workshops
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (workshop_id,),
                )
                workshop = cur.fetchone()

                # 2. No workshop: 404. Booking closed: 409.
                if workshop is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                seats_total, seats_taken, approval_mode, booking_closed = workshop
                if booking_closed:
                    raise AppError(
                        409,
                        "booking_closed",
                        "Booking for this workshop has closed.",
                    )

                # 3. Select this student's existing booking, if any.
                #    pending, confirmed, waitlisted, attended: 409.
                cur.execute(
                    """
                    SELECT id, status
                    FROM public.bookings
                    WHERE workshop_id = %s
                      AND student_id = %s
                    FOR UPDATE
                    """,
                    (workshop_id, student_id),
                )
                existing = cur.fetchone()
                if existing is not None:
                    existing_id, existing_status = existing
                    if existing_status in (
                        "pending",
                        "confirmed",
                        "waitlisted",
                        "attended",
                    ):
                        raise AppError(
                            409,
                            "already_booked",
                            f"You already have a {existing_status} booking for this workshop.",
                        )
                else:
                    existing_id = None

                # 4. Decide the new status:
                #    manual -> pending
                #    auto, seat free -> confirmed
                #    auto, full -> waitlisted
                if approval_mode == "manual":
                    new_status = "pending"
                elif seats_taken < seats_total:
                    new_status = "confirmed"
                else:
                    new_status = "waitlisted"

                # 5. No row: INSERT. Cancelled or rejected: UPDATE,
                #    and set created_at = now().
                if existing_id is None:
                    cur.execute(
                        """
                        INSERT INTO public.bookings (workshop_id, student_id, status)
                        VALUES (%s, %s, %s)
                        """,
                        (workshop_id, student_id, new_status),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE public.bookings
                        SET status = %s,
                            created_at = now()
                        WHERE id = %s
                        """,
                        (new_status, existing_id),
                    )

                # 6. If confirmed, add 1 to seats_taken.
                if new_status == "confirmed":
                    cur.execute(
                        """
                        UPDATE public.workshops
                        SET seats_taken = seats_taken + 1
                        WHERE id = %s
                        """,
                        (workshop_id,),
                    )
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to book seat")
        raise AppError(503, "database_unavailable", "Unable to book right now.")

    return {"status": new_status}


def cancel_booking(workshop_id: UUID, student_id: UUID) -> dict[str, object]:
    """Cancel a student's booking for a workshop.

    Rules to enforce when implementing:
    - Prevent overbooking/underflow under concurrency (lock workshop row).
    - Cancelling a 'confirmed' booking decrements seats_taken and frees the seat,
      then promotes the next 'waitlisted' student ordered by created_at ASC.
    - Cancelling a 'pending' or 'waitlisted' booking must NOT change seats_taken.
    - Do not allow cancelling an 'attended' booking.
    """
    promoted = 0
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Lock the workshop row first to avoid deadlocks.
                cur.execute(
                    """
                    SELECT now() >= starts_at
                    FROM public.workshops
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (workshop_id,),
                )
                workshop = cur.fetchone()
                if workshop is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                has_started = bool(workshop[0])
                if has_started:
                    raise AppError(
                        409,
                        "workshop_started",
                        "Bookings cannot be cancelled after the workshop has started.",
                    )

                # 2. Lock the student's booking row.
                cur.execute(
                    """
                    SELECT id, status
                    FROM public.bookings
                    WHERE workshop_id = %s
                      AND student_id = %s
                    FOR UPDATE
                    """,
                    (workshop_id, student_id),
                )
                booking_row = cur.fetchone()
                if booking_row is None:
                    raise AppError(404, "booking_not_found", "Booking not found.")

                booking_id, current_status = booking_row
                if current_status not in ("pending", "confirmed", "waitlisted"):
                    raise AppError(
                        409,
                        "cannot_cancel",
                        f"A {current_status} booking cannot be cancelled.",
                    )

                # 3. Cancel the booking.
                cur.execute(
                    """
                    UPDATE public.bookings
                    SET status = 'cancelled'
                    WHERE id = %s
                    """,
                    (booking_id,),
                )

                # 4. Free the seat and promote waitlist only if it was confirmed.
                if current_status == "confirmed":
                    cur.execute(
                        """
                        UPDATE public.workshops
                        SET seats_taken = seats_taken - 1
                        WHERE id = %s
                        """,
                        (workshop_id,),
                    )
                    promoted = promote_waitlist(cur, workshop_id)
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to cancel booking")
        raise AppError(503, "database_unavailable", "Unable to cancel right now.")

    return {"status": "cancelled", "promoted": promoted}


def approve_booking(booking_id: UUID, admin_id: UUID) -> dict[str, object]:
    """Approve a pending or waitlisted booking as an admin.

    Rules to enforce when implementing:
    - Lock the workshop row to prevent overbooking under concurrency
      (0 <= seats_taken <= seats_total).
    - Only transition eligible statuses (e.g. 'pending' or 'waitlisted') to 'confirmed'
      when seats_taken < seats_total, incrementing seats_taken atomically.
    - Waitlist promotion order is by created_at ASC; increasing seats_total in
      'auto' mode should promote waitlisted students automatically.
    """
    del admin_id
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Read workshop_id without a lock first.
                cur.execute(
                    """
                    SELECT workshop_id
                    FROM public.bookings
                    WHERE id = %s
                    """,
                    (booking_id,),
                )
                lookup = cur.fetchone()
                if lookup is None:
                    raise AppError(404, "booking_not_found", "Booking not found.")
                workshop_id = lookup[0]

                # 2. Lock the workshop row before locking any booking row.
                cur.execute(
                    """
                    SELECT seats_total, seats_taken, now() >= starts_at
                    FROM public.workshops
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (workshop_id,),
                )
                workshop = cur.fetchone()
                if workshop is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                seats_total, seats_taken, has_started = workshop
                if has_started:
                    raise AppError(
                        409,
                        "workshop_started",
                        "Bookings cannot be approved after the workshop has started.",
                    )

                # 3. Re-read the booking row FOR UPDATE before checking status.
                cur.execute(
                    """
                    SELECT status
                    FROM public.bookings
                    WHERE id = %s
                      AND workshop_id = %s
                    FOR UPDATE
                    """,
                    (booking_id, workshop_id),
                )
                booking_row = cur.fetchone()
                if booking_row is None:
                    raise AppError(404, "booking_not_found", "Booking not found.")

                current_status = booking_row[0]
                if current_status not in ("pending", "waitlisted"):
                    raise AppError(
                        409,
                        "cannot_approve",
                        f"A {current_status} booking cannot be approved.",
                    )

                if seats_taken >= seats_total:
                    raise AppError(
                        409,
                        "workshop_full",
                        "No seats are left in this workshop.",
                    )

                # 4. Confirm the booking and take one seat.
                cur.execute(
                    """
                    UPDATE public.bookings
                    SET status = 'confirmed'
                    WHERE id = %s
                    """,
                    (booking_id,),
                )
                cur.execute(
                    """
                    UPDATE public.workshops
                    SET seats_taken = seats_taken + 1
                    WHERE id = %s
                    """,
                    (workshop_id,),
                )
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to approve booking")
        raise AppError(503, "database_unavailable", "Unable to approve booking right now.")

    return {"status": "confirmed"}


def reject_booking(booking_id: UUID, admin_id: UUID) -> dict[str, object]:
    """Reject a booking as an admin.

    Rules to enforce when implementing:
    - Lock the workshop row when updating seat counts under concurrency.
    - Rejecting a 'pending' or 'waitlisted' booking must NOT change seats_taken.
    - If rejecting a previously 'confirmed' booking, decrement seats_taken and
      promote the next 'waitlisted' student ordered by created_at ASC (in 'auto' mode).
    - Do not change an 'attended' booking.
    """
    del admin_id
    promoted = 0
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                # 1. Read workshop_id without a lock first.
                cur.execute(
                    """
                    SELECT workshop_id
                    FROM public.bookings
                    WHERE id = %s
                    """,
                    (booking_id,),
                )
                lookup = cur.fetchone()
                if lookup is None:
                    raise AppError(404, "booking_not_found", "Booking not found.")
                workshop_id = lookup[0]

                # 2. Lock the workshop row before locking any booking row.
                cur.execute(
                    """
                    SELECT id
                    FROM public.workshops
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (workshop_id,),
                )
                workshop = cur.fetchone()
                if workshop is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                # 3. Re-read the booking row FOR UPDATE before checking status.
                cur.execute(
                    """
                    SELECT status
                    FROM public.bookings
                    WHERE id = %s
                      AND workshop_id = %s
                    FOR UPDATE
                    """,
                    (booking_id, workshop_id),
                )
                booking_row = cur.fetchone()
                if booking_row is None:
                    raise AppError(404, "booking_not_found", "Booking not found.")

                current_status = booking_row[0]
                if current_status not in ("pending", "waitlisted", "confirmed"):
                    raise AppError(
                        409,
                        "cannot_reject",
                        f"A {current_status} booking cannot be rejected.",
                    )

                # 4. Reject the booking.
                cur.execute(
                    """
                    UPDATE public.bookings
                    SET status = 'rejected'
                    WHERE id = %s
                    """,
                    (booking_id,),
                )

                # 5. Free the seat and promote waitlist only if it was confirmed.
                if current_status == "confirmed":
                    cur.execute(
                        """
                        UPDATE public.workshops
                        SET seats_taken = seats_taken - 1
                        WHERE id = %s
                        """,
                        (workshop_id,),
                    )
                    promoted = promote_waitlist(cur, workshop_id)
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to reject booking")
        raise AppError(503, "database_unavailable", "Unable to reject booking right now.")

    return {"status": "rejected", "promoted": promoted}


def get_booking_for_checkin(booking_id: UUID) -> dict[str, object]:
    """Read-only lookup for the attendance check-in page.

    Returns only student name, roll number, department, year, workshop, and
    booking status (no email or phone). Never modifies any row.
    """
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        b.id,
                        b.status,
                        b.created_at,
                        p.name,
                        p.roll_no,
                        p.department,
                        p.year,
                        w.id,
                        w.title,
                        w.venue,
                        w.starts_at,
                        w.seats_total,
                        w.seats_taken,
                        now() >= w.starts_at - interval '24 hours',
                        now() <= w.starts_at + interval '24 hours'
                    FROM public.bookings b
                    JOIN public.profiles p ON p.id = b.student_id
                    JOIN public.workshops w ON w.id = b.workshop_id
                    WHERE b.id = %s
                    """,
                    (booking_id,),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to look up booking for check-in")
        raise AppError(503, "database_unavailable", "Unable to load pass right now.")

    if row is None:
        raise AppError(
            status_code=404,
            code="booking_not_found",
            message="Unknown pass. No booking matches this code.",
        )

    bid = str(row[0])
    current_status = row[1]
    window_open = bool(row[13]) and bool(row[14])
    return {
        "id": bid,
        "pass_code": bid[:8].upper(),
        "status": current_status,
        "created_at": row[2].isoformat(),
        "student": {
            "name": row[3],
            "roll_no": row[4],
            "department": row[5],
            "year": row[6],
        },
        "workshop": {
            "id": str(row[7]),
            "title": row[8],
            "venue": row[9],
            "starts_at": row[10].isoformat(),
            "seats_total": row[11],
            "seats_taken": row[12],
        },
        "checkin_window_open": window_open,
        "can_mark_attended": current_status == "confirmed" and window_open,
    }


def mark_attended(booking_id: UUID, admin_id: UUID) -> dict[str, object]:
    """Mark a confirmed booking as attended during the check-in window.

    Locking order matches approve_booking and reject_booking:
    1. Read workshop_id without a lock.
    2. Lock the workshop row FOR UPDATE and check the [-24h, +24h] window.
    3. Re-read the booking row FOR UPDATE before checking status.
    Attended keeps its seat: seats_taken is unchanged and no waitlist promotion runs.
    """
    del admin_id
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT workshop_id
                    FROM public.bookings
                    WHERE id = %s
                    """,
                    (booking_id,),
                )
                lookup = cur.fetchone()
                if lookup is None:
                    raise AppError(
                        status_code=404,
                        code="booking_not_found",
                        message="Unknown pass. No booking matches this code.",
                    )
                workshop_id = lookup[0]

                cur.execute(
                    """
                    SELECT
                        now() >= starts_at - interval '24 hours',
                        now() <= starts_at + interval '24 hours'
                    FROM public.workshops
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (workshop_id,),
                )
                workshop = cur.fetchone()
                if workshop is None:
                    raise AppError(404, "workshop_not_found", "Workshop not found.")

                after_window_start, before_window_end = bool(workshop[0]), bool(workshop[1])

                cur.execute(
                    """
                    SELECT status
                    FROM public.bookings
                    WHERE id = %s
                      AND workshop_id = %s
                    FOR UPDATE
                    """,
                    (booking_id, workshop_id),
                )
                booking_row = cur.fetchone()
                if booking_row is None:
                    raise AppError(
                        status_code=404,
                        code="booking_not_found",
                        message="Unknown pass. No booking matches this code.",
                    )

                current_status = booking_row[0]
                if current_status == "attended":
                    raise AppError(
                        status_code=409,
                        code="already_attended",
                        message="This pass has already been checked in.",
                    )
                if current_status != "confirmed":
                    raise AppError(
                        status_code=409,
                        code="not_confirmed",
                        message=(
                            f"Only confirmed bookings can be marked attended "
                            f"(current status: {current_status})."
                        ),
                    )
                if not (after_window_start and before_window_end):
                    raise AppError(
                        status_code=409,
                        code="outside_checkin_window",
                        message=(
                            "Check-in is only allowed from 24 hours before the "
                            "workshop starts until 24 hours after."
                        ),
                    )

                cur.execute(
                    """
                    UPDATE public.bookings
                    SET status = 'attended'
                    WHERE id = %s
                    """,
                    (booking_id,),
                )
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to mark booking attended")
        raise AppError(
            503,
            "database_unavailable",
            "Unable to mark attendance right now.",
        )

    return {"status": "attended"}


@router.post("/workshops/{workshop_id}/book")
def book_seat_route(
    workshop_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, object]:
    enforce_rate_limit("booking", user.id)
    return book_seat(workshop_id=workshop_id, student_id=user.id)


@router.post("/workshops/{workshop_id}/cancel")
def cancel_booking_route(
    workshop_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, object]:
    enforce_rate_limit("booking", user.id)
    return cancel_booking(workshop_id=workshop_id, student_id=user.id)


@router.get("/admin/bookings/{booking_id}")
def get_booking_checkin_route(
    booking_id: UUID,
    _user: AuthenticatedUser = Depends(require_permission("manage_bookings")),
) -> dict[str, object]:
    return get_booking_for_checkin(booking_id=booking_id)


@router.post("/admin/bookings/{booking_id}/attend")
def mark_attended_route(
    booking_id: UUID,
    user: AuthenticatedUser = Depends(require_permission("manage_bookings")),
) -> dict[str, object]:
    return mark_attended(booking_id=booking_id, admin_id=user.id)


@router.post("/admin/bookings/{booking_id}/approve")
def approve_booking_route(
    booking_id: UUID,
    user: AuthenticatedUser = Depends(require_permission("manage_bookings")),
) -> dict[str, object]:
    return approve_booking(booking_id=booking_id, admin_id=user.id)


@router.post("/admin/bookings/{booking_id}/reject")
def reject_booking_route(
    booking_id: UUID,
    user: AuthenticatedUser = Depends(require_permission("manage_bookings")),
) -> dict[str, object]:
    return reject_booking(booking_id=booking_id, admin_id=user.id)
