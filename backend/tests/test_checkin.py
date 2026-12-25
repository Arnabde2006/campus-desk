from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest


def _make_coord(db_factory, permissions: list[str], name: str = "Coordinator"):
    from app.db import get_connection

    uid, email = db_factory["create_user"](role="student", name=name)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE public.profiles
                SET role = 'coordinator',
                    permissions = %s
                WHERE id = %s
                """,
                (permissions, uid),
            )
        conn.commit()
    return uid, email


def _set_workshop_times(workshop_id, *, starts_at: datetime, closes_at: datetime):
    from app.db import get_connection

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE public.workshops
                SET starts_at = %s,
                    booking_closes_at = %s
                WHERE id = %s
                """,
                (starts_at, closes_at, workshop_id),
            )
        conn.commit()


def test_checkin_lookup_read_only_and_hides_contact_info(db_factory):
    from app import booking
    from app.errors import AppError

    student_id, _ = db_factory["create_user"](role="student", name="Asha Rao")
    workshop_id = db_factory["create_workshop"](
        seats_total=2,
        approval_mode="auto",
        starts_in_hours=12,
        closes_in_hours=6,
    )

    assert booking.book_seat(workshop_id, student_id)["status"] == "confirmed"
    booking_id, status_before, _ = db_factory["get_booking"](workshop_id, student_id)
    assert status_before == "confirmed"

    details = booking.get_booking_for_checkin(booking_id)
    assert details["id"] == str(booking_id)
    assert details["pass_code"] == str(booking_id)[:8].upper()
    assert details["status"] == "confirmed"
    assert details["checkin_window_open"] is True
    assert details["can_mark_attended"] is True

    # Strictly omit email and phone from the check-in lookup.
    assert set(details["student"].keys()) == {"name", "roll_no", "department", "year"}
    assert "email" not in details["student"]
    assert "phone" not in details["student"]

    # Opening/looking up the pass must not mutate status or seat count.
    _, status_after, _ = db_factory["get_booking"](workshop_id, student_id)
    assert status_after == "confirmed"
    _, seats_taken, occupied = db_factory["get_counts"](workshop_id)
    assert seats_taken == 1
    assert occupied == 1

    with pytest.raises(AppError) as exc:
        booking.get_booking_for_checkin(uuid4())
    assert exc.value.status_code == 404
    assert exc.value.code == "booking_not_found"


def test_mark_attended_keeps_seat_and_does_not_promote_waitlist(db_factory):
    from app import booking
    from app.errors import AppError

    admin_id, _ = db_factory["create_user"](role="admin", name="Head Admin")
    s1, _ = db_factory["create_user"](role="student", name="Student One")
    s2, _ = db_factory["create_user"](role="student", name="Student Two")
    workshop_id = db_factory["create_workshop"](
        seats_total=1,
        approval_mode="auto",
        starts_in_hours=12,
        closes_in_hours=6,
    )

    assert booking.book_seat(workshop_id, s1)["status"] == "confirmed"
    assert booking.book_seat(workshop_id, s2)["status"] == "waitlisted"
    b1_id, _, _ = db_factory["get_booking"](workshop_id, s1)
    _, s2_status_before, _ = db_factory["get_booking"](workshop_id, s2)
    assert s2_status_before == "waitlisted"

    result = booking.mark_attended(b1_id, admin_id)
    assert result == {"status": "attended"}

    # Attended keeps its seat and does not promote the waitlisted student.
    seats_total, seats_taken, occupied = db_factory["get_counts"](workshop_id)
    assert seats_total == 1
    assert seats_taken == 1
    assert occupied == 1
    _, s1_status, _ = db_factory["get_booking"](workshop_id, s1)
    _, s2_status_after, _ = db_factory["get_booking"](workshop_id, s2)
    assert s1_status == "attended"
    assert s2_status_after == "waitlisted"

    # Lookup reflects already attended and disables marking again.
    details = booking.get_booking_for_checkin(b1_id)
    assert details["status"] == "attended"
    assert details["can_mark_attended"] is False

    # Re-marking attended returns 409 already_attended.
    with pytest.raises(AppError) as exc:
        booking.mark_attended(b1_id, admin_id)
    assert exc.value.status_code == 409
    assert exc.value.code == "already_attended"

    # Existing booking actions still refuse attended bookings.
    with pytest.raises(AppError) as exc:
        booking.cancel_booking(workshop_id, s1)
    assert exc.value.status_code == 409
    with pytest.raises(AppError) as exc:
        booking.reject_booking(b1_id, admin_id)
    assert exc.value.status_code == 409
    with pytest.raises(AppError) as exc:
        booking.book_seat(workshop_id, s1)
    assert exc.value.status_code == 409


def test_mark_attended_window_boundaries(db_factory):
    from app import booking
    from app.errors import AppError

    admin_id, _ = db_factory["create_user"](role="admin")
    s1, _ = db_factory["create_user"](role="student")
    workshop_id = db_factory["create_workshop"](
        seats_total=2,
        approval_mode="auto",
        starts_in_hours=30,
        closes_in_hours=12,
    )

    assert booking.book_seat(workshop_id, s1)["status"] == "confirmed"
    b1_id, _, _ = db_factory["get_booking"](workshop_id, s1)

    # More than 24 hours before start -> refused.
    early_info = booking.get_booking_for_checkin(b1_id)
    assert early_info["checkin_window_open"] is False
    assert early_info["can_mark_attended"] is False
    with pytest.raises(AppError) as exc:
        booking.mark_attended(b1_id, admin_id)
    assert exc.value.status_code == 409
    assert exc.value.code == "outside_checkin_window"

    # More than 24 hours after start -> refused.
    now = datetime.now(timezone.utc)
    _set_workshop_times(
        workshop_id,
        starts_at=now - timedelta(hours=30),
        closes_at=now - timedelta(hours=32),
    )
    late_info = booking.get_booking_for_checkin(b1_id)
    assert late_info["checkin_window_open"] is False
    assert late_info["can_mark_attended"] is False
    with pytest.raises(AppError) as exc:
        booking.mark_attended(b1_id, admin_id)
    assert exc.value.status_code == 409
    assert exc.value.code == "outside_checkin_window"

    # Within 24 hours after start -> allowed.
    _set_workshop_times(
        workshop_id,
        starts_at=now - timedelta(hours=12),
        closes_at=now - timedelta(hours=14),
    )
    ok_info = booking.get_booking_for_checkin(b1_id)
    assert ok_info["checkin_window_open"] is True
    assert ok_info["can_mark_attended"] is True
    assert booking.mark_attended(b1_id, admin_id) == {"status": "attended"}


@pytest.mark.parametrize("bad_status", ["pending", "waitlisted", "cancelled", "rejected"])
def test_mark_attended_rejects_non_confirmed_and_unknown(db_factory, bad_status):
    from app import booking
    from app.errors import AppError

    admin_id, _ = db_factory["create_user"](role="admin")
    student_id, _ = db_factory["create_user"](role="student")
    workshop_id = db_factory["create_workshop"](
        seats_total=2,
        approval_mode="manual",
        starts_in_hours=12,
        closes_in_hours=6,
    )

    booking.book_seat(workshop_id, student_id)
    booking_id, _, _ = db_factory["get_booking"](workshop_id, student_id)
    db_factory["set_booking_status"](booking_id, bad_status)

    info = booking.get_booking_for_checkin(booking_id)
    assert info["can_mark_attended"] is False

    with pytest.raises(AppError) as exc:
        booking.mark_attended(booking_id, admin_id)
    assert exc.value.status_code == 409
    assert exc.value.code == "not_confirmed"

    with pytest.raises(AppError) as exc:
        booking.mark_attended(uuid4(), admin_id)
    assert exc.value.status_code == 404
    assert exc.value.code == "booking_not_found"


def test_checkin_requires_manage_bookings_permission(db_factory):
    from app import auth
    from app.errors import AppError

    admin_id, admin_email = db_factory["create_user"](role="admin")
    student_id, student_email = db_factory["create_user"](role="student")
    coord_ok_id, coord_ok_email = _make_coord(db_factory, ["manage_bookings"])
    coord_other_id, coord_other_email = _make_coord(
        db_factory, ["manage_workshops", "judge_entries"]
    )

    dep = auth.require_permission("manage_bookings")

    for uid, email in ((student_id, student_email), (coord_other_id, coord_other_email)):
        actor = auth.AuthenticatedUser(id=uid, email=email)
        with pytest.raises(AppError) as exc:
            dep(actor)
        assert exc.value.status_code == 403

    for uid, email in ((coord_ok_id, coord_ok_email), (admin_id, admin_email)):
        actor = auth.AuthenticatedUser(id=uid, email=email)
        assert dep(actor) == actor


def test_concurrent_mark_attended(db_factory):
    from app import booking
    from app.errors import AppError

    admin_id, _ = db_factory["create_user"](role="admin")
    s1, _ = db_factory["create_user"](role="student")
    s2, _ = db_factory["create_user"](role="student")
    workshop_id = db_factory["create_workshop"](
        seats_total=1,
        approval_mode="auto",
        starts_in_hours=12,
        closes_in_hours=6,
    )

    assert booking.book_seat(workshop_id, s1)["status"] == "confirmed"
    assert booking.book_seat(workshop_id, s2)["status"] == "waitlisted"
    b1_id, _, _ = db_factory["get_booking"](workshop_id, s1)

    def attempt(_idx: int):
        try:
            booking.mark_attended(b1_id, admin_id)
            return "ok"
        except AppError as exc:
            return f"{exc.status_code}:{exc.code}"

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt, range(8)))

    assert results.count("ok") == 1
    assert results.count("409:already_attended") == 7

    seats_total, seats_taken, occupied = db_factory["get_counts"](workshop_id)
    assert seats_total == 1
    assert seats_taken == 1
    assert occupied == 1
    _, s2_status, _ = db_factory["get_booking"](workshop_id, s2)
    assert s2_status == "waitlisted"
