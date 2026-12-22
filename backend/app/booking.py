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

from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth import AuthenticatedUser, require_admin, require_complete_profile
from app.errors import AppError

router = APIRouter(prefix="/api", tags=["bookings"])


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
    raise AppError(
        status_code=501,
        code="not_implemented",
        message="Seat booking is not implemented yet.",
    )


def cancel_booking(workshop_id: UUID, student_id: UUID) -> dict[str, object]:
    """Cancel a student's booking for a workshop.

    Rules to enforce when implementing:
    - Prevent overbooking/underflow under concurrency (lock workshop row).
    - Cancelling a 'confirmed' booking decrements seats_taken and frees the seat,
      then promotes the next 'waitlisted' student ordered by created_at ASC.
    - Cancelling a 'pending' or 'waitlisted' booking must NOT change seats_taken.
    - Do not allow cancelling an 'attended' booking.
    """
    raise AppError(
        status_code=501,
        code="not_implemented",
        message="Booking cancellation is not implemented yet.",
    )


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
    raise AppError(
        status_code=501,
        code="not_implemented",
        message="Booking approval is not implemented yet.",
    )


def reject_booking(booking_id: UUID, admin_id: UUID) -> dict[str, object]:
    """Reject a booking as an admin.

    Rules to enforce when implementing:
    - Lock the workshop row when updating seat counts under concurrency.
    - Rejecting a 'pending' or 'waitlisted' booking must NOT change seats_taken.
    - If rejecting a previously 'confirmed' booking, decrement seats_taken and
      promote the next 'waitlisted' student ordered by created_at ASC (in 'auto' mode).
    - Do not change an 'attended' booking.
    """
    raise AppError(
        status_code=501,
        code="not_implemented",
        message="Booking rejection is not implemented yet.",
    )


@router.post("/workshops/{workshop_id}/book")
def book_seat_route(
    workshop_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, object]:
    return book_seat(workshop_id=workshop_id, student_id=user.id)


@router.post("/workshops/{workshop_id}/cancel")
def cancel_booking_route(
    workshop_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, object]:
    return cancel_booking(workshop_id=workshop_id, student_id=user.id)


@router.post("/admin/bookings/{booking_id}/approve")
def approve_booking_route(
    booking_id: UUID,
    user: AuthenticatedUser = Depends(require_admin),
) -> dict[str, object]:
    return approve_booking(booking_id=booking_id, admin_id=user.id)


@router.post("/admin/bookings/{booking_id}/reject")
def reject_booking_route(
    booking_id: UUID,
    user: AuthenticatedUser = Depends(require_admin),
) -> dict[str, object]:
    return reject_booking(booking_id=booking_id, admin_id=user.id)
