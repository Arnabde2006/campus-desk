from datetime import datetime, timezone
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, status
import psycopg
from pydantic import BaseModel, ConfigDict, field_validator

from app.auth import AuthenticatedUser, require_admin, require_complete_profile
from app.db import get_connection
from app.errors import AppError
from app.storage import (
    ALLOWED_CONTENT_TYPES,
    MAX_UPLOAD_BYTES,
    build_submission_path,
    create_signed_upload_url,
    create_signed_view_url,
    delete_object,
    get_object_info,
    validate_submission_path,
)

logger = logging.getLogger("campus_desk.events")

router = APIRouter(prefix="/api", tags=["events"])

_UPDATABLE_EVENT_COLUMNS = {
    "title": "title",
    "rules": "rules",
    "submissions_open_at": "submissions_open_at",
    "submissions_close_at": "submissions_close_at",
}


def _validate_title(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2 or len(cleaned) > 120:
        raise ValueError("Title must be between 2 and 120 characters.")
    return cleaned


def _validate_rules(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) > 4000:
        raise ValueError("Rules cannot exceed 4000 characters.")
    return cleaned


def _validate_caption(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) > 500:
        raise ValueError("Caption cannot exceed 500 characters.")
    return cleaned


def _validate_aware_datetime(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timestamps must include a timezone offset.")
    return value.astimezone(timezone.utc)


def _format_ts(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def _event_phase(
    now_utc: datetime,
    open_at: datetime,
    close_at: datetime,
    results_published: bool,
) -> str:
    if results_published:
        return "published"
    if now_utc < open_at:
        return "upcoming"
    if now_utc <= close_at:
        return "open"
    return "closed"


class EventCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    rules: str = ""
    submissions_open_at: datetime
    submissions_close_at: datetime

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str) -> str:
        return _validate_title(value)

    @field_validator("rules")
    @classmethod
    def check_rules(cls, value: str) -> str:
        return _validate_rules(value)

    @field_validator("submissions_open_at", "submissions_close_at")
    @classmethod
    def check_timestamps(cls, value: datetime) -> datetime:
        return _validate_aware_datetime(value)


class EventUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = None
    rules: str | None = None
    submissions_open_at: datetime | None = None
    submissions_close_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Title cannot be empty.")
        return _validate_title(value)

    @field_validator("rules")
    @classmethod
    def check_rules(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Rules cannot be null.")
        return _validate_rules(value)

    @field_validator("submissions_open_at", "submissions_close_at")
    @classmethod
    def check_timestamps(cls, value: datetime | None) -> datetime:
        if value is None:
            raise ValueError("Timestamp cannot be empty.")
        return _validate_aware_datetime(value)


class UploadUrlRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content_type: str
    file_size: int

    @field_validator("content_type")
    @classmethod
    def check_content_type(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if cleaned not in ALLOWED_CONTENT_TYPES:
            raise ValueError("Only PDF, PNG, JPG, and WebP files are allowed.")
        return cleaned

    @field_validator("file_size", mode="before")
    @classmethod
    def check_file_size(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("File size must be a whole number of bytes.")
        if value <= 0 or value > MAX_UPLOAD_BYTES:
            raise ValueError("File must be between 1 byte and 2 MB.")
        return value


class SubmissionFinalizeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_path: str
    caption: str = ""

    @field_validator("file_path")
    @classmethod
    def check_file_path(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("file_path is required.")
        return cleaned

    @field_validator("caption")
    @classmethod
    def check_caption(cls, value: str) -> str:
        return _validate_caption(value)


def _student_event_dict(row: tuple[Any, ...], now_utc: datetime) -> dict[str, Any]:
    open_at: datetime = row[3]
    close_at: datetime = row[4]
    results_published: bool = bool(row[5])
    application_id = row[6]
    submission_id = row[8]

    return {
        "id": str(row[0]),
        "title": row[1],
        "rules": row[2],
        "submissions_open_at": _format_ts(open_at),
        "submissions_close_at": _format_ts(close_at),
        "results_published": results_published,
        "phase": _event_phase(now_utc, open_at, close_at, results_published),
        "can_apply": now_utc < open_at and application_id is None,
        "can_submit": (
            application_id is not None and open_at <= now_utc <= close_at
        ),
        "application": (
            {
                "id": str(application_id),
                "created_at": _format_ts(row[7]),
            }
            if application_id is not None
            else None
        ),
        "submission": (
            {
                "id": str(submission_id),
                "caption": row[9],
                "updated_at": _format_ts(row[10]),
            }
            if submission_id is not None
            else None
        ),
    }


def _admin_event_dict(row: tuple[Any, ...], now_utc: datetime) -> dict[str, Any]:
    open_at: datetime = row[3]
    close_at: datetime = row[4]
    results_published: bool = bool(row[5])
    return {
        "id": str(row[0]),
        "title": row[1],
        "rules": row[2],
        "submissions_open_at": _format_ts(open_at),
        "submissions_close_at": _format_ts(close_at),
        "results_published": results_published,
        "phase": _event_phase(now_utc, open_at, close_at, results_published),
        "applicant_count": row[6],
        "submission_count": row[7],
        "unscored_count": row[8],
    }


# ---------------------------------------------------------------------------
# Student endpoints (complete profile required)
# ---------------------------------------------------------------------------
@router.get("/events")
def list_student_events(
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> list[dict[str, Any]]:
    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        e.id,
                        e.title,
                        e.rules,
                        e.submissions_open_at,
                        e.submissions_close_at,
                        e.results_published,
                        a.id,
                        a.created_at,
                        s.id,
                        s.caption,
                        s.updated_at
                    FROM public.events e
                    LEFT JOIN public.applications a
                      ON a.event_id = e.id
                     AND a.student_id = %s
                    LEFT JOIN public.submissions s
                      ON s.application_id = a.id
                    ORDER BY e.submissions_open_at ASC
                    """,
                    (user.id,),
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list student events")
        raise AppError(503, "database_unavailable", "Unable to load events right now.")

    return [_student_event_dict(row, now_utc) for row in rows]


@router.get("/events/{event_id}")
def get_student_event(
    event_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        e.id,
                        e.title,
                        e.rules,
                        e.submissions_open_at,
                        e.submissions_close_at,
                        e.results_published,
                        a.id,
                        a.created_at,
                        s.id,
                        s.caption,
                        s.updated_at
                    FROM public.events e
                    LEFT JOIN public.applications a
                      ON a.event_id = e.id
                     AND a.student_id = %s
                    LEFT JOIN public.submissions s
                      ON s.application_id = a.id
                    WHERE e.id = %s
                    """,
                    (user.id, event_id),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to load student event")
        raise AppError(503, "database_unavailable", "Unable to load event right now.")

    if row is None:
        raise AppError(404, "event_not_found", "Event not found.")

    return _student_event_dict(row, now_utc)


@router.post("/events/{event_id}/apply", status_code=status.HTTP_201_CREATED)
def apply_to_event(
    event_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT now() < submissions_open_at
                    FROM public.events
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (event_id,),
                )
                event_row = cur.fetchone()
                if event_row is None:
                    raise AppError(404, "event_not_found", "Event not found.")

                before_open = bool(event_row[0])
                if not before_open:
                    raise AppError(
                        status_code=409,
                        code="applications_closed",
                        message="Applications close once submissions open for this event.",
                    )

                cur.execute(
                    """
                    INSERT INTO public.applications (event_id, student_id)
                    VALUES (%s, %s)
                    RETURNING id, created_at
                    """,
                    (event_id, user.id),
                )
                app_row = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        constraint = getattr(exc.diag, "constraint_name", None)
        if constraint == "applications_event_student_unique":
            raise AppError(
                status_code=409,
                code="already_applied",
                message="You have already applied to this event.",
            )
        raise AppError(409, "conflict", "Could not apply to this event.")
    except (psycopg.Error, OSError):
        logger.exception("Failed to apply to event")
        raise AppError(503, "database_unavailable", "Unable to apply right now.")

    return {
        "application_id": str(app_row[0]),
        "created_at": _format_ts(app_row[1]),
    }


@router.post("/events/{event_id}/submission/upload-url")
def request_submission_upload_url(
    event_id: UUID,
    payload: UploadUrlRequest,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        e.submissions_open_at <= now() AND now() <= e.submissions_close_at,
                        a.id
                    FROM public.events e
                    LEFT JOIN public.applications a
                      ON a.event_id = e.id
                     AND a.student_id = %s
                    WHERE e.id = %s
                    """,
                    (user.id, event_id),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to check submission eligibility")
        raise AppError(503, "database_unavailable", "Unable to prepare upload right now.")

    if row is None:
        raise AppError(404, "event_not_found", "Event not found.")

    window_open, application_id = row
    if application_id is None:
        raise AppError(
            status_code=403,
            code="not_applied",
            message="Only applicants can submit entries for this event.",
        )
    if not bool(window_open):
        raise AppError(
            status_code=409,
            code="submission_window_closed",
            message="Submissions are only accepted between the open and close times.",
        )

    file_path = build_submission_path(event_id, application_id, payload.content_type)
    upload = create_signed_upload_url(file_path)
    return {
        **upload,
        "max_bytes": MAX_UPLOAD_BYTES,
    }


@router.post("/events/{event_id}/submission")
def finalize_submission(
    event_id: UUID,
    payload: SubmissionFinalizeRequest,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, Any]:
    # 1. Verify applicant, event existence, and path ownership first (never delete someone else's file).
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        e.submissions_open_at <= now() AND now() <= e.submissions_close_at,
                        a.id,
                        s.file_path
                    FROM public.events e
                    LEFT JOIN public.applications a
                      ON a.event_id = e.id
                     AND a.student_id = %s
                    LEFT JOIN public.submissions s
                      ON s.application_id = a.id
                    WHERE e.id = %s
                    """,
                    (user.id, event_id),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to check submission eligibility on finalize")
        raise AppError(503, "database_unavailable", "Unable to save submission right now.")

    if row is None:
        raise AppError(404, "event_not_found", "Event not found.")

    window_open, application_id, existing_file_path = row
    if application_id is None:
        raise AppError(
            status_code=403,
            code="not_applied",
            message="Only applicants can submit entries for this event.",
        )

    safe_path = validate_submission_path(payload.file_path, event_id, application_id)

    if not bool(window_open):
        if safe_path != existing_file_path:
            delete_object(safe_path)
        raise AppError(
            status_code=409,
            code="submission_window_closed",
            message="Submissions are only accepted between the open and close times.",
        )

    # 2. Verify actual stored file size and MIME type in Supabase Storage.
    info = get_object_info(safe_path)
    if info.content_type not in ALLOWED_CONTENT_TYPES:
        if safe_path != existing_file_path:
            delete_object(safe_path)
        raise AppError(
            status_code=415,
            code="unsupported_file_type",
            message="Only PDF, PNG, JPG, and WebP files are allowed.",
        )
    if info.size <= 0 or info.size > MAX_UPLOAD_BYTES:
        if safe_path != existing_file_path:
            delete_object(safe_path)
        raise AppError(
            status_code=413,
            code="file_too_large",
            message="Uploaded file must be between 1 byte and 2 MB.",
        )

    # 3. Lock event + upsert submission inside one transaction; re-check deadline.
    old_file_to_delete: str | None = None
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT submissions_open_at <= now() AND now() <= submissions_close_at
                    FROM public.events
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (event_id,),
                )
                lock_row = cur.fetchone()
                if lock_row is None:
                    raise AppError(404, "event_not_found", "Event not found.")
                if not bool(lock_row[0]):
                    raise AppError(
                        status_code=409,
                        code="submission_window_closed",
                        message="Submissions closed before your entry could be saved.",
                    )

                cur.execute(
                    """
                    SELECT id, file_path
                    FROM public.submissions
                    WHERE application_id = %s
                    FOR UPDATE
                    """,
                    (application_id,),
                )
                existing = cur.fetchone()
                if existing is not None:
                    old_file_to_delete = existing[1]
                    cur.execute(
                        """
                        UPDATE public.submissions
                        SET file_path = %s,
                            caption = %s,
                            updated_at = now()
                        WHERE id = %s
                        RETURNING id, caption, updated_at
                        """,
                        (safe_path, payload.caption, existing[0]),
                    )
                else:
                    cur.execute(
                        """
                        INSERT INTO public.submissions (application_id, file_path, caption)
                        VALUES (%s, %s, %s)
                        RETURNING id, caption, updated_at
                        """,
                        (application_id, safe_path, payload.caption),
                    )
                saved = cur.fetchone()
            conn.commit()
    except AppError as exc:
        if exc.code == "submission_window_closed" and safe_path != existing_file_path:
            delete_object(safe_path)
        raise
    except (psycopg.Error, OSError):
        logger.exception("Failed to save submission")
        raise AppError(503, "database_unavailable", "Unable to save submission right now.")

    # 4. Best-effort delete of the replaced file AFTER commit.
    if old_file_to_delete and old_file_to_delete != safe_path:
        delete_object(old_file_to_delete)

    return {
        "id": str(saved[0]),
        "caption": saved[1],
        "updated_at": _format_ts(saved[2]),
    }


@router.get("/events/{event_id}/submission/file-url")
def get_own_submission_file_url(
    event_id: UUID,
    user: AuthenticatedUser = Depends(require_complete_profile),
) -> dict[str, object]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT s.file_path
                    FROM public.submissions s
                    JOIN public.applications a ON a.id = s.application_id
                    WHERE a.event_id = %s
                      AND a.student_id = %s
                    """,
                    (event_id, user.id),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to fetch own submission file path")
        raise AppError(503, "database_unavailable", "Unable to load file link right now.")

    if row is None:
        raise AppError(404, "submission_not_found", "You have not submitted an entry yet.")

    return create_signed_view_url(row[0])


# ---------------------------------------------------------------------------
# Admin event management & applicants (no DELETE route)
# ---------------------------------------------------------------------------
@router.get("/admin/events")
def list_admin_events(
    _admin: AuthenticatedUser = Depends(require_admin),
) -> list[dict[str, Any]]:
    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        e.id,
                        e.title,
                        e.rules,
                        e.submissions_open_at,
                        e.submissions_close_at,
                        e.results_published,
                        COUNT(DISTINCT a.id) AS applicant_count,
                        COUNT(DISTINCT s.id) AS submission_count,
                        COUNT(DISTINCT s.id) FILTER (
                            WHERE NOT EXISTS (
                                SELECT 1 FROM public.scores sc WHERE sc.submission_id = s.id
                            )
                        ) AS unscored_count
                    FROM public.events e
                    LEFT JOIN public.applications a ON a.event_id = e.id
                    LEFT JOIN public.submissions s ON s.application_id = a.id
                    GROUP BY e.id
                    ORDER BY e.submissions_open_at ASC
                    """
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list admin events")
        raise AppError(503, "database_unavailable", "Unable to load events right now.")

    return [_admin_event_dict(row, now_utc) for row in rows]


@router.post("/admin/events", status_code=status.HTTP_201_CREATED)
def create_admin_event(
    payload: EventCreate,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    if payload.submissions_open_at >= payload.submissions_close_at:
        raise AppError(
            status_code=422,
            code="invalid_submission_window",
            message="Submissions close time must be after the open time.",
        )

    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.events (
                        title,
                        rules,
                        submissions_open_at,
                        submissions_close_at
                    )
                    VALUES (%s, %s, %s, %s)
                    RETURNING
                        id,
                        title,
                        rules,
                        submissions_open_at,
                        submissions_close_at,
                        results_published
                    """,
                    (
                        payload.title,
                        payload.rules,
                        payload.submissions_open_at,
                        payload.submissions_close_at,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to create event")
        raise AppError(503, "database_unavailable", "Unable to create event right now.")

    return _admin_event_dict((*row, 0, 0, 0), now_utc)


@router.patch("/admin/events/{event_id}")
def update_admin_event(
    event_id: UUID,
    payload: EventUpdate,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise AppError(
            status_code=422,
            code="validation_error",
            message="Provide at least one event field to update.",
        )

    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT submissions_open_at, submissions_close_at, results_published
                    FROM public.events
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (event_id,),
                )
                current = cur.fetchone()
                if current is None:
                    raise AppError(404, "event_not_found", "Event not found.")

                current_open, current_close, results_published = current
                if results_published and (
                    "submissions_open_at" in updates
                    or "submissions_close_at" in updates
                ):
                    raise AppError(
                        status_code=409,
                        code="results_published",
                        message="Submission dates cannot be changed after results are published.",
                    )

                effective_open = updates.get("submissions_open_at", current_open)
                effective_close = updates.get("submissions_close_at", current_close)
                if effective_open >= effective_close:
                    raise AppError(
                        status_code=422,
                        code="invalid_submission_window",
                        message="Submissions close time must be after the open time.",
                    )

                set_clauses: list[str] = []
                params: list[Any] = []
                for field, value in updates.items():
                    column = _UPDATABLE_EVENT_COLUMNS[field]
                    set_clauses.append(f"{column} = %s")
                    params.append(value)

                params.append(event_id)
                cur.execute(
                    f"""
                    UPDATE public.events
                    SET {", ".join(set_clauses)}
                    WHERE id = %s
                    RETURNING
                        id,
                        title,
                        rules,
                        submissions_open_at,
                        submissions_close_at,
                        results_published
                    """,
                    tuple(params),
                )
                updated_row = cur.fetchone()

                cur.execute(
                    """
                    SELECT
                        COUNT(DISTINCT a.id),
                        COUNT(DISTINCT s.id),
                        COUNT(DISTINCT s.id) FILTER (
                            WHERE NOT EXISTS (
                                SELECT 1 FROM public.scores sc WHERE sc.submission_id = s.id
                            )
                        )
                    FROM public.applications a
                    LEFT JOIN public.submissions s ON s.application_id = a.id
                    WHERE a.event_id = %s
                    """,
                    (event_id,),
                )
                counts = cur.fetchone()
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to update event")
        raise AppError(503, "database_unavailable", "Unable to update event right now.")

    return _admin_event_dict((*updated_row, *counts), now_utc)


@router.get("/admin/events/{event_id}/applicants")
def list_admin_event_applicants(
    event_id: UUID,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        id,
                        title,
                        rules,
                        submissions_open_at,
                        submissions_close_at,
                        results_published
                    FROM public.events
                    WHERE id = %s
                    """,
                    (event_id,),
                )
                event_row = cur.fetchone()
                if event_row is None:
                    raise AppError(404, "event_not_found", "Event not found.")

                cur.execute(
                    """
                    SELECT
                        a.id,
                        a.created_at,
                        p.name,
                        p.email,
                        p.roll_no,
                        p.department,
                        p.year,
                        p.phone,
                        s.id,
                        s.updated_at
                    FROM public.applications a
                    JOIN public.profiles p ON p.id = a.student_id
                    LEFT JOIN public.submissions s ON s.application_id = a.id
                    WHERE a.event_id = %s
                    ORDER BY a.created_at ASC
                    """,
                    (event_id,),
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list event applicants")
        raise AppError(503, "database_unavailable", "Unable to load applicants right now.")

    submission_count = sum(1 for r in rows if r[8] is not None)
    return {
        "event": _admin_event_dict((*event_row, len(rows), submission_count, 0), now_utc),
        "applicants": [
            {
                "application_id": str(r[0]),
                "applied_at": _format_ts(r[1]),
                "student": {
                    "name": r[2],
                    "email": r[3],
                    "roll_no": r[4],
                    "department": r[5],
                    "year": r[6],
                    "phone": r[7],
                },
                "has_submitted": r[8] is not None,
                "submitted_at": _format_ts(r[9]) if r[9] is not None else None,
            }
            for r in rows
        ],
    }
