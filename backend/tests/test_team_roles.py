from datetime import datetime, timedelta, timezone
import json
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


def _create_incomplete_user(test_db_url):
    from app.db import get_connection

    uid = uuid4()
    email = f"incomplete-{uid.hex[:8]}@campus-desk-test.local"
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO auth.users (id, email) VALUES (%s, %s)",
                (uid, email),
            )
            cur.execute(
                """
                INSERT INTO public.profiles (id, name, email, role)
                VALUES (%s, %s, %s, 'student')
                """,
                (uid, "Incomplete User", email),
            )
        conn.commit()
    return uid, email


def _cleanup_user(uid):
    from app.db import get_connection

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM auth.users WHERE id = %s", (uid,))
        conn.commit()


def test_team_management_rules_and_admin_protection(test_db_url, db_factory):
    from app import auth, team
    from app.errors import AppError

    admin_id, admin_email = db_factory["create_user"](role="admin", name="Head Admin")
    student_id, student_email = db_factory["create_user"](role="student", name="Priya Sharma")
    coord_id, coord_email = _make_coord(db_factory, ["manage_workshops"])

    admin = auth.AuthenticatedUser(id=admin_id, email=admin_email)
    student = auth.AuthenticatedUser(id=student_id, email=student_email)
    coord = auth.AuthenticatedUser(id=coord_id, email=coord_email)

    # Non-admins refused on require_admin
    for actor in (student, coord):
        with pytest.raises(AppError) as exc:
            auth.require_admin(actor)
        assert exc.value.status_code == 403

    assert auth.require_admin(admin) == admin

    # Incomplete profile refused on lookup & add
    inc_id, inc_email = _create_incomplete_user(test_db_url)
    try:
        with pytest.raises(AppError) as exc:
            team.lookup_user_by_email(inc_email, admin)
        assert exc.value.status_code == 409
        assert exc.value.code == "profile_incomplete"

        with pytest.raises(AppError) as exc:
            team.add_coordinator(
                team.CoordinatorCreateRequest(
                    email=inc_email,
                    permissions=["manage_workshops"],
                ),
                admin,
            )
        assert exc.value.status_code == 409
        assert exc.value.code == "profile_incomplete"
    finally:
        _cleanup_user(inc_id)

    # Unknown email -> 404
    with pytest.raises(AppError) as exc:
        team.lookup_user_by_email("nobody@campus-desk-test.local", admin)
    assert exc.value.status_code == 404

    # Cannot target an admin via lookup, add, update, or remove
    with pytest.raises(AppError) as exc:
        team.lookup_user_by_email(admin_email, admin)
    assert exc.value.status_code == 409
    assert exc.value.code == "target_is_admin"

    with pytest.raises(AppError) as exc:
        team.update_coordinator_permissions(
            admin_id,
            team.CoordinatorUpdateRequest(permissions=["manage_events"]),
            admin,
        )
    assert exc.value.status_code == 409
    assert exc.value.code == "target_is_admin"

    with pytest.raises(AppError) as exc:
        team.remove_coordinator(admin_id, admin)
    assert exc.value.status_code == 409
    assert exc.value.code == "target_is_admin"

    # Lookup returns name and roll_no for confirmation
    found = team.lookup_user_by_email(student_email, admin)
    assert found["name"] == "Priya Sharma"
    assert found["roll_no"]

    # Add -> update -> remove coordinator
    added = team.add_coordinator(
        team.CoordinatorCreateRequest(
            email=student_email,
            permissions=["manage_events", "judge_entries"],
        ),
        admin,
    )
    assert set(added["permissions"]) == {"manage_events", "judge_entries"}

    updated = team.update_coordinator_permissions(
        student_id,
        team.CoordinatorUpdateRequest(permissions=["judge_entries"]),
        admin,
    )
    assert updated["permissions"] == ["judge_entries"]

    removed = team.remove_coordinator(student_id, admin)
    assert removed == {"id": str(student_id), "role": "student", "permissions": []}


def test_every_permission_allowed_and_refused(test_db_url, db_factory):
    from app import auth
    from app.errors import AppError

    admin_id, admin_email = db_factory["create_user"](role="admin", name="Admin")
    student_id, student_email = db_factory["create_user"](role="student", name="Student")
    admin = auth.AuthenticatedUser(id=admin_id, email=admin_email)
    student = auth.AuthenticatedUser(id=student_id, email=student_email)

    # Admin implicitly passes every permission; student fails every permission.
    for perm in auth.ALL_PERMISSIONS:
        checker = auth.require_permission(perm)
        assert checker(admin) == admin
        with pytest.raises(AppError) as exc:
            checker(student)
        assert exc.value.status_code == 403

    # Each coordinator only passes the exact permission(s) granted.
    for granted in auth.ALL_PERMISSIONS:
        uid, email = _make_coord(db_factory, [granted], name=f"Coord-{granted}")
        actor = auth.AuthenticatedUser(id=uid, email=email)
        for tested in auth.ALL_PERMISSIONS:
            checker = auth.require_permission(tested)
            if tested == granted:
                assert checker(actor) == actor
            else:
                with pytest.raises(AppError) as exc:
                    checker(actor)
                assert exc.value.status_code == 403

    # Multi-permission gate: manage_workshops OR manage_bookings
    ws_checker = auth.require_permission("manage_workshops", "manage_bookings")
    mw_id, mw_email = _make_coord(db_factory, ["manage_workshops"])
    mb_id, mb_email = _make_coord(db_factory, ["manage_bookings"])
    je_id, je_email = _make_coord(db_factory, ["judge_entries"])
    assert ws_checker(auth.AuthenticatedUser(id=mw_id, email=mw_email))
    assert ws_checker(auth.AuthenticatedUser(id=mb_id, email=mb_email))
    with pytest.raises(AppError) as exc:
        ws_checker(auth.AuthenticatedUser(id=je_id, email=je_email))
    assert exc.value.status_code == 403


def test_judge_only_coordinator_cannot_break_blind_judging(test_db_url, db_factory):
    from app import auth, events
    from app.db import get_connection
    from app.errors import AppError

    judge_id, judge_email = _make_coord(db_factory, ["judge_entries"], name="Blind Judge")
    judge = auth.AuthenticatedUser(id=judge_id, email=judge_email)

    s1_id, s1_email = db_factory["create_user"](role="student", name="Secret Identity")
    s1 = auth.AuthenticatedUser(id=s1_id, email=s1_email)

    now = datetime.now(timezone.utc)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO public.events (title, rules, submissions_open_at, submissions_close_at)
                VALUES (%s, %s, %s, %s)
                RETURNING id
                """,
                ("Blind Event", "Blind", now + timedelta(hours=1), now + timedelta(hours=5)),
            )
            event_id = cur.fetchone()[0]
        conn.commit()

    try:
        app_row = events.apply_to_event(event_id, s1)
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE public.events
                    SET submissions_open_at = %s,
                        submissions_close_at = %s
                    WHERE id = %s
                    """,
                    (now - timedelta(hours=1), now + timedelta(hours=5), event_id),
                )
                cur.execute(
                    """
                    INSERT INTO public.submissions (application_id, file_path, caption)
                    VALUES (%s, %s, %s)
                    """,
                    (
                        app_row["application_id"],
                        f"{event_id}/{app_row['application_id']}/0123456789abcdef0123456789abcdef.pdf",
                        "Anonymous caption",
                    ),
                )
            conn.commit()

        # Applicants route requires manage_events -> judge_entries alone gets 403!
        applicants_dep = auth.require_permission("manage_events")
        with pytest.raises(AppError) as exc:
            applicants_dep(judge)
        assert exc.value.status_code == 403

        # Judging payload contains zero identifying fields
        judging_dep = auth.require_permission("judge_entries", "publish_results")
        assert judging_dep(judge) == judge
        judging = events.get_admin_event_judging(event_id, judge)
        blob = json.dumps(judging)
        for forbidden in (
            "Secret Identity",
            s1_email,
            str(s1_id),
            str(app_row["application_id"]),
            "application_id",
            "file_path",
            "0123456789abcdef0123456789abcdef",
        ):
            assert forbidden not in blob
    finally:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.applications WHERE event_id = %s", (event_id,))
                cur.execute("DELETE FROM public.events WHERE id = %s", (event_id,))
            conn.commit()
