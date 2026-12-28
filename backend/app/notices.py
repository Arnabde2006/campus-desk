from datetime import date, datetime, timezone
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, status
import psycopg
from pydantic import BaseModel, ConfigDict, field_validator

from app.auth import AuthenticatedUser, get_current_user, require_admin
from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.notices")

router = APIRouter(prefix="/api", tags=["notices"])

_UPDATABLE_COLUMNS = {
    "title": "title",
    "body": "body",
    "event_date": "event_date",
    "show_until": "show_until",
}


def _validate_title(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 1 or len(cleaned) > 100:
        raise ValueError("Title must be between 1 and 100 characters.")
    return cleaned


def _validate_body(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 1 or len(cleaned) > 500:
        raise ValueError("Body must be between 1 and 500 characters.")
    return cleaned


def _validate_aware_datetime(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timestamps must include a timezone offset.")
    return value.astimezone(timezone.utc)


def _format_ts(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def _format_date(value: date | None) -> str | None:
    return value.isoformat() if value is not None else None


class NoticeCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    body: str
    event_date: date | None = None
    show_until: datetime

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str) -> str:
        return _validate_title(value)

    @field_validator("body")
    @classmethod
    def check_body(cls, value: str) -> str:
        return _validate_body(value)

    @field_validator("show_until")
    @classmethod
    def check_show_until(cls, value: datetime) -> datetime:
        return _validate_aware_datetime(value)


class NoticeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = None
    body: str | None = None
    event_date: date | None = None
    show_until: datetime | None = None

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Title cannot be empty.")
        return _validate_title(value)

    @field_validator("body")
    @classmethod
    def check_body(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Body cannot be empty.")
        return _validate_body(value)

    @field_validator("show_until")
    @classmethod
    def check_show_until(cls, value: datetime | None) -> datetime:
        if value is None:
            raise ValueError("Show until time cannot be empty.")
        return _validate_aware_datetime(value)


def _row_to_public_notice(row: tuple[Any, ...]) -> dict[str, Any]:
    return {
        "id": str(row[0]),
        "title": row[1],
        "body": row[2],
        "event_date": _format_date(row[3]),
        "show_until": _format_ts(row[4]),
        "created_at": _format_ts(row[5]),
    }


def _row_to_admin_notice(row: tuple[Any, ...]) -> dict[str, Any]:
    item = _row_to_public_notice(row)
    item["is_active"] = bool(row[6])
    return item


def _raise_for_check_violation(exc: psycopg.errors.CheckViolation) -> None:
    constraint = getattr(exc.diag, "constraint_name", None)
    raise AppError(
        status_code=422,
        code="validation_error",
        message=f"Notice details failed validation ({constraint or 'constraint'}).",
    )


def list_active_notices() -> list[dict[str, Any]]:
    """Return up to the newest 3 active notices using the database clock."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, title, body, event_date, show_until, created_at
                    FROM public.notices
                    WHERE show_until > now()
                    ORDER BY created_at DESC, id DESC
                    LIMIT 3
                    """
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list active notices")
        raise AppError(503, "database_unavailable", "Unable to load notices right now.")

    return [_row_to_public_notice(row) for row in rows]


def list_admin_notices() -> list[dict[str, Any]]:
    """Return all notices newest first, flagging active vs expired via DB clock."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        id,
                        title,
                        body,
                        event_date,
                        show_until,
                        created_at,
                        show_until > now() AS is_active
                    FROM public.notices
                    ORDER BY created_at DESC, id DESC
                    """
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list admin notices")
        raise AppError(503, "database_unavailable", "Unable to load notices right now.")

    return [_row_to_admin_notice(row) for row in rows]


def create_notice(payload: NoticeCreate) -> dict[str, Any]:
    """Create a notice, requiring show_until to be in the future (DB clock)."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT %s > now()", (payload.show_until,))
                is_future = bool(cur.fetchone()[0])
                if not is_future:
                    raise AppError(
                        status_code=422,
                        code="invalid_show_until",
                        message="Show until time must be in the future.",
                    )

                cur.execute(
                    """
                    INSERT INTO public.notices (title, body, event_date, show_until)
                    VALUES (%s, %s, %s, %s)
                    RETURNING
                        id,
                        title,
                        body,
                        event_date,
                        show_until,
                        created_at,
                        show_until > now() AS is_active
                    """,
                    (
                        payload.title,
                        payload.body,
                        payload.event_date,
                        payload.show_until,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
    except AppError:
        raise
    except psycopg.errors.CheckViolation as exc:
        _raise_for_check_violation(exc)
    except (psycopg.Error, OSError):
        logger.exception("Failed to create notice")
        raise AppError(503, "database_unavailable", "Unable to create notice right now.")

    return _row_to_admin_notice(row)


def update_notice(notice_id: UUID, payload: NoticeUpdate) -> dict[str, Any]:
    """Update a notice. Editing may set show_until to the past to hide/expire it."""
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise AppError(
            status_code=422,
            code="validation_error",
            message="Provide at least one notice field to update.",
        )

    set_clauses: list[str] = []
    params: list[Any] = []
    for field, value in updates.items():
        column = _UPDATABLE_COLUMNS[field]
        set_clauses.append(f"{column} = %s")
        params.append(value)
    params.append(notice_id)

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    UPDATE public.notices
                    SET {", ".join(set_clauses)}
                    WHERE id = %s
                    RETURNING
                        id,
                        title,
                        body,
                        event_date,
                        show_until,
                        created_at,
                        show_until > now() AS is_active
                    """,
                    tuple(params),
                )
                row = cur.fetchone()
            conn.commit()
    except psycopg.errors.CheckViolation as exc:
        _raise_for_check_violation(exc)
    except (psycopg.Error, OSError):
        logger.exception("Failed to update notice")
        raise AppError(503, "database_unavailable", "Unable to update notice right now.")

    if row is None:
        raise AppError(404, "notice_not_found", "Notice not found.")

    return _row_to_admin_notice(row)


def delete_notice(notice_id: UUID) -> dict[str, Any]:
    """Delete a notice by ID."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM public.notices WHERE id = %s RETURNING id",
                    (notice_id,),
                )
                row = cur.fetchone()
            conn.commit()
    except (psycopg.Error, OSError):
        logger.exception("Failed to delete notice")
        raise AppError(503, "database_unavailable", "Unable to delete notice right now.")

    if row is None:
        raise AppError(404, "notice_not_found", "Notice not found.")

    return {"deleted": True, "id": str(row[0])}


@router.get("/notices")
def list_active_notices_route(
    _user: AuthenticatedUser = Depends(get_current_user),
) -> list[dict[str, Any]]:
    return list_active_notices()


@router.get("/admin/notices")
def list_admin_notices_route(
    _admin: AuthenticatedUser = Depends(require_admin),
) -> list[dict[str, Any]]:
    return list_admin_notices()


@router.post("/admin/notices", status_code=status.HTTP_201_CREATED)
def create_notice_route(
    payload: NoticeCreate,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    return create_notice(payload)


@router.patch("/admin/notices/{notice_id}")
def update_notice_route(
    notice_id: UUID,
    payload: NoticeUpdate,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    return update_notice(notice_id, payload)


@router.delete("/admin/notices/{notice_id}")
def delete_notice_route(
    notice_id: UUID,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    return delete_notice(notice_id)
