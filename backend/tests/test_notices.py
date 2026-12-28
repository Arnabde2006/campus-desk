from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest


@pytest.fixture()
def notice_cleanup(test_db_url: str):
    from app.db import get_connection

    created_ids: list = []
    yield created_ids
    if created_ids:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM public.notices WHERE id = ANY(%s::uuid[])",
                    (created_ids,),
                )
            conn.commit()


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


def test_notices_admin_permission_required(db_factory):
    from app import auth
    from app.errors import AppError

    admin_id, admin_email = db_factory["create_user"](role="admin")
    student_id, student_email = db_factory["create_user"](role="student")
    coord_id, coord_email = _make_coord(
        db_factory,
        [
            "manage_workshops",
            "manage_bookings",
            "manage_events",
            "judge_entries",
            "publish_results",
        ],
    )

    for uid, email in ((student_id, student_email), (coord_id, coord_email)):
        actor = auth.AuthenticatedUser(id=uid, email=email)
        with pytest.raises(AppError) as exc:
            auth.require_admin(actor)
        assert exc.value.status_code == 403

    admin = auth.AuthenticatedUser(id=admin_id, email=admin_email)
    assert auth.require_admin(admin) == admin


def test_notices_validation(test_db_url, notice_cleanup):
    from pydantic import ValidationError

    from app import notices
    from app.errors import AppError

    future = datetime.now(timezone.utc) + timedelta(days=2)
    past = datetime.now(timezone.utc) - timedelta(hours=1)

    with pytest.raises(ValidationError):
        notices.NoticeCreate(title="   ", body="Valid body", show_until=future)

    with pytest.raises(ValidationError):
        notices.NoticeCreate(title="x" * 101, body="Valid body", show_until=future)

    with pytest.raises(ValidationError):
        notices.NoticeCreate(title="Valid title", body="   ", show_until=future)

    with pytest.raises(ValidationError):
        notices.NoticeCreate(title="Valid title", body="y" * 501, show_until=future)

    with pytest.raises(ValidationError):
        notices.NoticeCreate(
            title="Naive time",
            body="Body",
            show_until=datetime(2030, 1, 1, 12, 0),
        )

    # Creating a notice with show_until in the past must be rejected.
    with pytest.raises(AppError) as exc:
        notices.create_notice(
            notices.NoticeCreate(
                title="Already expired",
                body="Should fail",
                show_until=past,
            )
        )
    assert exc.value.status_code == 422
    assert exc.value.code == "invalid_show_until"

    # Empty patch payload is rejected.
    with pytest.raises(AppError) as exc:
        notices.update_notice(uuid4(), notices.NoticeUpdate())
    assert exc.value.status_code == 422


def test_notices_crud_expiry_and_limit_three(test_db_url, notice_cleanup):
    from app import notices
    from app.errors import AppError

    now = datetime.now(timezone.utc)
    future = now + timedelta(days=3)
    past = now - timedelta(hours=2)

    # Create 4 active notices so we can verify the limit of 3 newest active ones.
    created_ids = []
    for i in range(4):
        item = notices.create_notice(
            notices.NoticeCreate(
                title=f"Notice {i + 1}",
                body=f"Announcement body {i + 1}",
                event_date=date(2027, 1, 10 + i) if i == 3 else None,
                show_until=future,
            )
        )
        created_ids.append(item["id"])
        notice_cleanup.append(item["id"])

    active = notices.list_active_notices()
    assert len(active) == 3
    assert [n["title"] for n in active] == ["Notice 4", "Notice 3", "Notice 2"]
    assert active[0]["event_date"] == "2027-01-13"
    assert active[1]["event_date"] is None

    # Editing an existing notice MAY set show_until to the past to hide/expire it.
    updated = notices.update_notice(
        created_ids[3],
        notices.NoticeUpdate(
            title="Notice 4 hidden",
            event_date=None,
            show_until=past,
        ),
    )
    assert updated["title"] == "Notice 4 hidden"
    assert updated["event_date"] is None
    assert updated["is_active"] is False

    # Now active list excludes Notice 4 and includes Notice 1 instead.
    active_after_expire = notices.list_active_notices()
    assert len(active_after_expire) == 3
    assert [n["title"] for n in active_after_expire] == [
        "Notice 3",
        "Notice 2",
        "Notice 1",
    ]

    # Admin list still includes all 4 with accurate is_active flags.
    admin_list = notices.list_admin_notices()
    by_id = {n["id"]: n for n in admin_list}
    assert by_id[created_ids[3]]["is_active"] is False
    assert by_id[created_ids[2]]["is_active"] is True

    # Delete works and removes the notice.
    deleted = notices.delete_notice(created_ids[0])
    assert deleted == {"deleted": True, "id": created_ids[0]}
    with pytest.raises(AppError) as exc:
        notices.delete_notice(created_ids[0])
    assert exc.value.status_code == 404
    assert exc.value.code == "notice_not_found"

    with pytest.raises(AppError) as exc:
        notices.update_notice(uuid4(), notices.NoticeUpdate(title="Missing"))
    assert exc.value.status_code == 404
    assert exc.value.code == "notice_not_found"
