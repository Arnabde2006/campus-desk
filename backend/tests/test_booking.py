from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest


def test_cancel_pending_and_waitlisted_do_not_change_seats(db_factory):
    from app import booking

    s1, _ = db_factory["create_user"]()
    s2, _ = db_factory["create_user"]()
    s3, _ = db_factory["create_user"]()

    auto_ws = db_factory["create_workshop"](seats_total=1, approval_mode="auto")
    assert booking.book_seat(auto_ws, s1)["status"] == "confirmed"
    assert booking.book_seat(auto_ws, s2)["status"] == "waitlisted"
    res = booking.cancel_booking(auto_ws, s2)
    assert res == {"status": "cancelled", "promoted": 0}
    _, seats_taken, confirmed = db_factory["get_counts"](auto_ws)
    assert seats_taken == 1 == confirmed

    manual_ws = db_factory["create_workshop"](seats_total=1, approval_mode="manual")
    assert booking.book_seat(manual_ws, s3)["status"] == "pending"
    res = booking.cancel_booking(manual_ws, s3)
    assert res == {"status": "cancelled", "promoted": 0}
    _, seats_taken, confirmed = db_factory["get_counts"](manual_ws)
    assert seats_taken == 0 == confirmed


def test_cancel_confirmed_frees_seat_and_promotes_oldest_waitlisted(db_factory):
    from app import booking

    s1, _ = db_factory["create_user"]()
    s2, _ = db_factory["create_user"]()
    s3, _ = db_factory["create_user"]()
    ws = db_factory["create_workshop"](seats_total=1, approval_mode="auto")

    assert booking.book_seat(ws, s1)["status"] == "confirmed"
    assert booking.book_seat(ws, s2)["status"] == "waitlisted"
    assert booking.book_seat(ws, s3)["status"] == "waitlisted"

    b2_id = db_factory["get_booking"](ws, s2)[0]
    b3_id = db_factory["get_booking"](ws, s3)[0]
    now = datetime.now(timezone.utc)
    # Make s3 older so s3 must be promoted first.
    db_factory["set_booking_created_at"](b3_id, now - timedelta(minutes=10))
    db_factory["set_booking_created_at"](b2_id, now - timedelta(minutes=5))

    res = booking.cancel_booking(ws, s1)
    assert res == {"status": "cancelled", "promoted": 1}
    assert db_factory["get_booking"](ws, s3)[1] == "confirmed"
    assert db_factory["get_booking"](ws, s2)[1] == "waitlisted"
    _, seats_taken, confirmed = db_factory["get_counts"](ws)
    assert seats_taken == 1 == confirmed


def test_cancel_invalid_states_and_after_start(db_factory):
    from app import booking
    from app.errors import AppError

    s1, _ = db_factory["create_user"]()
    ws = db_factory["create_workshop"](seats_total=2, approval_mode="auto")

    # Missing workshop / booking -> 404
    with pytest.raises(AppError) as exc:
        booking.cancel_booking(uuid4(), s1)
    assert exc.value.status_code == 404
    with pytest.raises(AppError) as exc:
        booking.cancel_booking(ws, s1)
    assert exc.value.status_code == 404

    # Attended / cancelled / rejected -> 409
    booking.book_seat(ws, s1)
    b_id = db_factory["get_booking"](ws, s1)[0]
    for status in ("cancelled", "rejected", "attended"):
        db_factory["set_booking_status"](b_id, status)
        with pytest.raises(AppError) as exc:
            booking.cancel_booking(ws, s1)
        assert exc.value.status_code == 409

    # After start -> 409
    db_factory["set_booking_status"](b_id, "confirmed")
    db_factory["set_workshop_started"](ws)
    with pytest.raises(AppError) as exc:
        booking.cancel_booking(ws, s1)
    assert exc.value.status_code == 409


def test_approve_booking_rules(db_factory):
    from app import booking
    from app.errors import AppError

    admin, _ = db_factory["create_user"](role="admin", name="Admin")
    s1, _ = db_factory["create_user"]()
    s2, _ = db_factory["create_user"]()
    ws = db_factory["create_workshop"](seats_total=1, approval_mode="manual")

    assert booking.book_seat(ws, s1)["status"] == "pending"
    assert booking.book_seat(ws, s2)["status"] == "pending"
    b1_id = db_factory["get_booking"](ws, s1)[0]
    b2_id = db_factory["get_booking"](ws, s2)[0]

    # Missing booking -> 404
    with pytest.raises(AppError) as exc:
        booking.approve_booking(uuid4(), admin)
    assert exc.value.status_code == 404

    # Approve first fills the workshop
    assert booking.approve_booking(b1_id, admin) == {"status": "confirmed"}
    _, seats_taken, confirmed = db_factory["get_counts"](ws)
    assert seats_taken == 1 == confirmed

    # Approving already confirmed -> 409
    with pytest.raises(AppError) as exc:
        booking.approve_booking(b1_id, admin)
    assert exc.value.status_code == 409

    # Approving second when full -> 409 workshop_full
    with pytest.raises(AppError) as exc:
        booking.approve_booking(b2_id, admin)
    assert exc.value.status_code == 409
    assert exc.value.code == "workshop_full"

    # Approving after workshop started -> 409
    ws_started = db_factory["create_workshop"](seats_total=2, approval_mode="manual")
    booking.book_seat(ws_started, s1)
    bs_id = db_factory["get_booking"](ws_started, s1)[0]
    db_factory["set_workshop_started"](ws_started)
    with pytest.raises(AppError) as exc:
        booking.approve_booking(bs_id, admin)
    assert exc.value.status_code == 409


def test_reject_booking_rules_and_promotion(db_factory):
    from app import booking
    from app.errors import AppError

    admin, _ = db_factory["create_user"](role="admin", name="Admin")
    s1, _ = db_factory["create_user"]()
    s2, _ = db_factory["create_user"]()

    # Auto mode: rejecting confirmed frees seat and promotes waitlisted
    ws_auto = db_factory["create_workshop"](seats_total=1, approval_mode="auto")
    booking.book_seat(ws_auto, s1)
    booking.book_seat(ws_auto, s2)
    b1 = db_factory["get_booking"](ws_auto, s1)[0]
    assert booking.reject_booking(b1, admin) == {"status": "rejected", "promoted": 1}
    assert db_factory["get_booking"](ws_auto, s2)[1] == "confirmed"
    _, seats_taken, confirmed = db_factory["get_counts"](ws_auto)
    assert seats_taken == 1 == confirmed

    # Manual mode: rejecting pending does not change seats_taken
    ws_manual = db_factory["create_workshop"](seats_total=1, approval_mode="manual")
    booking.book_seat(ws_manual, s1)
    bm1 = db_factory["get_booking"](ws_manual, s1)[0]
    assert booking.reject_booking(bm1, admin) == {"status": "rejected", "promoted": 0}
    _, seats_taken, confirmed = db_factory["get_counts"](ws_manual)
    assert seats_taken == 0 == confirmed

    # Attended / missing -> 409 / 404
    with pytest.raises(AppError) as exc:
        booking.reject_booking(uuid4(), admin)
    assert exc.value.status_code == 404

    db_factory["set_booking_status"](bm1, "attended")
    with pytest.raises(AppError) as exc:
        booking.reject_booking(bm1, admin)
    assert exc.value.status_code == 409


def test_increase_seats_total_promotes_waitlist_in_auto_mode_only(db_factory):
    from app import booking, workshops
    from app.auth import AuthenticatedUser

    admin_id, admin_email = db_factory["create_user"](role="admin", name="Admin")
    admin_user = AuthenticatedUser(id=admin_id, email=admin_email)
    s1, _ = db_factory["create_user"]()
    s2, _ = db_factory["create_user"]()
    s3, _ = db_factory["create_user"]()

    ws = db_factory["create_workshop"](seats_total=1, approval_mode="auto")
    booking.book_seat(ws, s1)
    booking.book_seat(ws, s2)
    booking.book_seat(ws, s3)

    b2 = db_factory["get_booking"](ws, s2)[0]
    b3 = db_factory["get_booking"](ws, s3)[0]
    now = datetime.now(timezone.utc)
    db_factory["set_booking_created_at"](b2, now - timedelta(minutes=10))
    db_factory["set_booking_created_at"](b3, now - timedelta(minutes=5))

    updated = workshops.update_admin_workshop(
        ws,
        workshops.WorkshopUpdate(seats_total=2),
        admin_user,
    )
    assert updated["seats_total"] == 2
    assert updated["seats_taken"] == 2
    assert db_factory["get_booking"](ws, s2)[1] == "confirmed"
    assert db_factory["get_booking"](ws, s3)[1] == "waitlisted"
    _, seats_taken, confirmed = db_factory["get_counts"](ws)
    assert seats_taken == 2 == confirmed

    # Manual mode must NOT auto-promote when raising seats_total
    ws_manual = db_factory["create_workshop"](seats_total=1, approval_mode="manual")
    booking.book_seat(ws_manual, s1)
    bm1 = db_factory["get_booking"](ws_manual, s1)[0]
    db_factory["set_booking_status"](bm1, "waitlisted")
    updated_manual = workshops.update_admin_workshop(
        ws_manual,
        workshops.WorkshopUpdate(seats_total=3),
        admin_user,
    )
    assert updated_manual["seats_taken"] == 0
    assert db_factory["get_booking"](ws_manual, s1)[1] == "waitlisted"


def test_promote_waitlist_does_not_run_after_start(db_factory):
    from app import booking
    from app.db import get_connection

    s1, _ = db_factory["create_user"]()
    ws = db_factory["create_workshop"](seats_total=2, approval_mode="auto")
    booking.book_seat(ws, s1)
    b1 = db_factory["get_booking"](ws, s1)[0]
    db_factory["set_booking_status"](b1, "waitlisted")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("UPDATE public.workshops SET seats_taken = 0 WHERE id = %s", (ws,))
        conn.commit()
    db_factory["set_workshop_started"](ws)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id FROM public.workshops WHERE id = %s FOR UPDATE",
                (ws,),
            )
            promoted = booking.promote_waitlist(cur, ws)
        conn.commit()

    assert promoted == 0
    assert db_factory["get_booking"](ws, s1)[1] == "waitlisted"


def test_concurrent_cancel_and_book_on_full_workshop(db_factory):
    from app import booking

    confirmed_users = [db_factory["create_user"]()[0] for _ in range(3)]
    waitlisted_users = [db_factory["create_user"]()[0] for _ in range(3)]
    new_users = [db_factory["create_user"]()[0] for _ in range(5)]

    ws = db_factory["create_workshop"](seats_total=3, approval_mode="auto")
    for uid in confirmed_users + waitlisted_users:
        booking.book_seat(ws, uid)

    tasks = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for uid in confirmed_users:
            tasks.append(pool.submit(booking.cancel_booking, ws, uid))
        for uid in new_users:
            tasks.append(pool.submit(booking.book_seat, ws, uid))

        for future in as_completed(tasks):
            result = future.result()
            assert result["status"] in ("cancelled", "confirmed", "waitlisted")

    seats_total, seats_taken, confirmed = db_factory["get_counts"](ws)
    assert 0 <= seats_taken <= seats_total
    assert seats_taken == confirmed


def test_concurrent_approves_compete_for_last_seat(db_factory):
    from app import booking
    from app.errors import AppError

    admin, _ = db_factory["create_user"](role="admin", name="Admin")
    students = [db_factory["create_user"]()[0] for _ in range(8)]
    ws = db_factory["create_workshop"](seats_total=1, approval_mode="manual")

    booking_ids = []
    for uid in students:
        booking.book_seat(ws, uid)
        booking_ids.append(db_factory["get_booking"](ws, uid)[0])

    successes = 0
    full_errors = 0

    def try_approve(bid):
        try:
            return booking.approve_booking(bid, admin)
        except AppError as exc:
            return exc

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(try_approve, booking_ids))

    for res in results:
        if isinstance(res, dict) and res.get("status") == "confirmed":
            successes += 1
        elif isinstance(res, AppError) and res.status_code == 409 and res.code == "workshop_full":
            full_errors += 1
        else:
            raise AssertionError(f"Unexpected result: {res!r}")

    assert successes == 1
    assert full_errors == len(booking_ids) - 1
    seats_total, seats_taken, confirmed = db_factory["get_counts"](ws)
    assert seats_total == 1
    assert seats_taken == 1 == confirmed
