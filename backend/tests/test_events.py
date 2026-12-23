from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
from uuid import uuid4

import pytest


@pytest.fixture()
def event_factory(test_db_url: str, db_factory):
    from app.db import get_connection

    created_event_ids: list = []

    def create_event(*, open_in_hours: int = 24, close_in_hours: int = 48):
        now = datetime.now(timezone.utc)
        open_at = now + timedelta(hours=open_in_hours)
        close_at = now + timedelta(hours=close_in_hours)
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.events (title, rules, submissions_open_at, submissions_close_at)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id
                    """,
                    (f"Test Event {uuid4().hex[:6]}", "No names in entry", open_at, close_at),
                )
                event_id = cur.fetchone()[0]
            conn.commit()
        created_event_ids.append(event_id)
        return event_id

    def set_window(event_id, *, open_at: datetime, close_at: datetime):
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE public.events
                    SET submissions_open_at = %s,
                        submissions_close_at = %s
                    WHERE id = %s
                    """,
                    (open_at, close_at, event_id),
                )
            conn.commit()

    def get_submission(event_id, student_id):
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT s.id, s.file_path, s.caption
                    FROM public.submissions s
                    JOIN public.applications a ON a.id = s.application_id
                    WHERE a.event_id = %s AND a.student_id = %s
                    """,
                    (event_id, student_id),
                )
                return cur.fetchone()

    yield {
        "create_event": create_event,
        "set_window": set_window,
        "get_submission": get_submission,
        "create_user": db_factory["create_user"],
        "create_workshop": db_factory["create_workshop"],
    }

    with get_connection() as conn:
        with conn.cursor() as cur:
            if created_event_ids:
                cur.execute(
                    """
                    DELETE FROM public.applications
                    WHERE event_id = ANY(%s)
                    """,
                    (created_event_ids,),
                )
                cur.execute(
                    "DELETE FROM public.events WHERE id = ANY(%s)",
                    (created_event_ids,),
                )
        conn.commit()


def test_apply_only_before_open_and_no_duplicates(event_factory):
    from app import events
    from app.auth import AuthenticatedUser
    from app.errors import AppError

    s1_id, s1_email = event_factory["create_user"]()
    student = AuthenticatedUser(id=s1_id, email=s1_email)

    upcoming_ev = event_factory["create_event"](open_in_hours=24, close_in_hours=48)
    created = events.apply_to_event(upcoming_ev, student)
    assert created["application_id"]

    with pytest.raises(AppError) as exc:
        events.apply_to_event(upcoming_ev, student)
    assert exc.value.status_code == 409
    assert exc.value.code == "already_applied"

    open_ev = event_factory["create_event"](open_in_hours=-1, close_in_hours=24)
    with pytest.raises(AppError) as exc:
        events.apply_to_event(open_ev, student)
    assert exc.value.status_code == 409
    assert exc.value.code == "applications_closed"


def test_upload_finalize_replace_and_cleanup(event_factory, monkeypatch):
    from app import events, storage
    from app.auth import AuthenticatedUser
    from app.errors import AppError

    s1_id, s1_email = event_factory["create_user"]()
    s2_id, s2_email = event_factory["create_user"]()
    s1 = AuthenticatedUser(id=s1_id, email=s1_email)
    s2 = AuthenticatedUser(id=s2_id, email=s2_email)

    ev = event_factory["create_event"](open_in_hours=12, close_in_hours=36)
    events.apply_to_event(ev, s1)

    now = datetime.now(timezone.utc)
    # Non-applicant cannot upload
    event_factory["set_window"](ev, open_at=now - timedelta(hours=1), close_at=now + timedelta(hours=12))

    deleted_paths: list[str] = []
    fake_objects: dict[str, storage.StoredObjectInfo] = {}

    def fake_signed_upload(path):
        return {
            "path": path,
            "signed_url": f"https://storage.test/upload/{path}",
            "token": "tok",
        }

    def fake_info(path):
        if path not in fake_objects:
            raise AppError(400, "file_not_uploaded", "missing")
        return fake_objects[path]

    def fake_delete(path):
        deleted_paths.append(path)

    monkeypatch.setattr(events, "create_signed_upload_url", fake_signed_upload)
    monkeypatch.setattr(events, "get_object_info", fake_info)
    monkeypatch.setattr(events, "delete_object", fake_delete)

    with pytest.raises(AppError) as exc:
        events.request_submission_upload_url(
            ev,
            events.UploadUrlRequest(content_type="application/pdf", file_size=1024),
            s2,
        )
    assert exc.value.status_code == 403

    # Upload 1: valid PDF
    u1 = events.request_submission_upload_url(
        ev,
        events.UploadUrlRequest(content_type="application/pdf", file_size=1024),
        s1,
    )
    assert str(s1_id) not in u1["path"]
    assert u1["max_bytes"] == 2 * 1024 * 1024
    fake_objects[u1["path"]] = storage.StoredObjectInfo(size=1024, content_type="application/pdf")
    saved1 = events.finalize_submission(
        ev,
        events.SubmissionFinalizeRequest(file_path=u1["path"], caption="First draft"),
        s1,
    )
    assert saved1["caption"] == "First draft"

    # Reject wrong MIME type and delete rejected upload
    u_bad_type = events.request_submission_upload_url(
        ev,
        events.UploadUrlRequest(content_type="image/png", file_size=512),
        s1,
    )
    fake_objects[u_bad_type["path"]] = storage.StoredObjectInfo(size=512, content_type="text/html")
    with pytest.raises(AppError) as exc:
        events.finalize_submission(
            ev,
            events.SubmissionFinalizeRequest(file_path=u_bad_type["path"], caption="Bad"),
            s1,
        )
    assert exc.value.status_code == 415
    assert u_bad_type["path"] in deleted_paths

    # Reject oversized file (> 2 MB) and delete rejected upload
    u_big = events.request_submission_upload_url(
        ev,
        events.UploadUrlRequest(content_type="image/png", file_size=512),
        s1,
    )
    fake_objects[u_big["path"]] = storage.StoredObjectInfo(
        size=2 * 1024 * 1024 + 1,
        content_type="image/png",
    )
    with pytest.raises(AppError) as exc:
        events.finalize_submission(
            ev,
            events.SubmissionFinalizeRequest(file_path=u_big["path"], caption="Too big"),
            s1,
        )
    assert exc.value.status_code == 413
    assert u_big["path"] in deleted_paths

    # Replace submission: new random path, old path deleted after commit
    u2 = events.request_submission_upload_url(
        ev,
        events.UploadUrlRequest(content_type="image/webp", file_size=2048),
        s1,
    )
    assert u2["path"] != u1["path"]
    fake_objects[u2["path"]] = storage.StoredObjectInfo(size=2048, content_type="image/webp")
    saved2 = events.finalize_submission(
        ev,
        events.SubmissionFinalizeRequest(file_path=u2["path"], caption="Final entry"),
        s1,
    )
    assert saved2["caption"] == "Final entry"
    assert u1["path"] in deleted_paths

    # Cross-student path rejected without deleting s1's file
    events.apply_to_event(
        event_factory["create_event"](open_in_hours=12, close_in_hours=24), s2
    )
    deleted_before = len(deleted_paths)
    with pytest.raises(AppError) as exc:
        events.finalize_submission(
            ev,
            events.SubmissionFinalizeRequest(file_path=u2["path"], caption="Hijack"),
            s2,
        )
    assert exc.value.status_code == 403
    assert len(deleted_paths) == deleted_before


def test_blind_judging_scoring_publish_and_tied_ranks(event_factory, monkeypatch):
    from app import events, storage
    from app.auth import AuthenticatedUser
    from app.errors import AppError

    admin_id, admin_email = event_factory["create_user"](role="admin", name="Judge One")
    admin2_id, admin2_email = event_factory["create_user"](role="admin", name="Judge Two")
    s1_id, s1_email = event_factory["create_user"](name="Alice UniqueName")
    s2_id, s2_email = event_factory["create_user"](name="Bob UniqueName")
    s3_id, s3_email = event_factory["create_user"](name="Carol UniqueName")

    admin = AuthenticatedUser(id=admin_id, email=admin_email)
    admin2 = AuthenticatedUser(id=admin2_id, email=admin2_email)
    students = [
        AuthenticatedUser(id=s1_id, email=s1_email),
        AuthenticatedUser(id=s2_id, email=s2_email),
        AuthenticatedUser(id=s3_id, email=s3_email),
    ]

    ev = event_factory["create_event"](open_in_hours=12, close_in_hours=36)
    for st in students:
        events.apply_to_event(ev, st)

    now = datetime.now(timezone.utc)
    event_factory["set_window"](ev, open_at=now - timedelta(hours=2), close_at=now + timedelta(hours=12))

    monkeypatch.setattr(
        events,
        "create_signed_upload_url",
        lambda path: {"path": path, "signed_url": f"https://storage.test/{path}", "token": "t"},
    )
    monkeypatch.setattr(
        events,
        "get_object_info",
        lambda _path: storage.StoredObjectInfo(size=1000, content_type="application/pdf"),
    )
    monkeypatch.setattr(
        events,
        "create_signed_view_url",
        lambda path: {"signed_url": f"https://storage.test/view/{path}", "expires_in": 300},
    )

    sub_ids = []
    for st in students:
        u = events.request_submission_upload_url(
            ev,
            events.UploadUrlRequest(content_type="application/pdf", file_size=1000),
            st,
        )
        saved = events.finalize_submission(
            ev,
            events.SubmissionFinalizeRequest(file_path=u["path"], caption="Anonymous work"),
            st,
        )
        sub_ids.append(saved["id"])

    # Blind judging check: NO identity or path leaked before publish
    judging = events.get_admin_event_judging(ev, admin)
    blob = json.dumps(judging)
    for secret in ("Alice UniqueName", "Bob UniqueName", "Carol UniqueName", s1_email, str(s1_id), "file_path"):
        assert secret not in blob

    # Judge view signed URL works
    view = events.get_admin_submission_file_url(sub_ids[0], admin)
    assert view["expires_in"] == 300

    # Results hidden before publishing
    pre_results = events.get_event_results(ev, students[0])
    assert pre_results == {"results_published": False, "my_result": None, "top_three": []}

    # Cannot publish before close
    with pytest.raises(AppError) as exc:
        events.publish_event_results(ev, admin)
    assert exc.value.status_code == 409
    assert exc.value.code == "submissions_still_open"

    # Close event, but refuse publish while any submission is unscored
    event_factory["set_window"](ev, open_at=now - timedelta(hours=5), close_at=now - timedelta(minutes=5))
    events.upsert_submission_score(sub_ids[0], events.ScoreUpsertRequest(score=Decimal("8.5")), admin)
    events.upsert_submission_score(sub_ids[1], events.ScoreUpsertRequest(score=Decimal("8.5")), admin)
    with pytest.raises(AppError) as exc:
        events.publish_event_results(ev, admin)
    assert exc.value.status_code == 409
    assert exc.value.code == "unscored_submissions"

    # Score third submission and add a second judge score on first two (still tied 8.5!)
    events.upsert_submission_score(sub_ids[2], events.ScoreUpsertRequest(score=Decimal("7.0")), admin)
    events.upsert_submission_score(sub_ids[0], events.ScoreUpsertRequest(score=Decimal("8.5")), admin2)
    events.upsert_submission_score(sub_ids[1], events.ScoreUpsertRequest(score=Decimal("8.5")), admin2)

    published = events.publish_event_results(ev, admin)
    assert published["results_published"] is True

    # Scores locked after publishing
    with pytest.raises(AppError) as exc:
        events.upsert_submission_score(sub_ids[0], events.ScoreUpsertRequest(score=Decimal("10")), admin)
    assert exc.value.status_code == 409
    assert exc.value.code == "results_published"

    # Tied averages share rank 1; third gets rank 3 (standard RANK())
    results = events.get_event_results(ev, students[2])
    assert results["results_published"] is True
    assert results["my_result"] == {"rank": 3, "average_score": 7.0}
    ranks = {row["name"]: row["rank"] for row in results["top_three"]}
    assert ranks["Alice UniqueName"] == 1
    assert ranks["Bob UniqueName"] == 1
    assert ranks["Carol UniqueName"] == 3


def test_my_activity_returns_bookings_and_applications(event_factory):
    from app import activity, booking, events
    from app.auth import AuthenticatedUser

    s1_id, s1_email = event_factory["create_user"]()
    student = AuthenticatedUser(id=s1_id, email=s1_email)

    ws = event_factory["create_workshop"](seats_total=2, approval_mode="auto")
    booking.book_seat(ws, s1_id)

    ev = event_factory["create_event"](open_in_hours=12, close_in_hours=24)
    events.apply_to_event(ev, student)

    data = activity.get_my_activity(student)
    assert any(b["workshop_id"] == str(ws) for b in data["bookings"])
    assert any(a["event_id"] == str(ev) for a in data["applications"])
