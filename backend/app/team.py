import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
import psycopg
from pydantic import BaseModel, ConfigDict, field_validator

from app.auth import ALL_PERMISSIONS, AuthenticatedUser, require_admin
from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.team")

router = APIRouter(prefix="/api/admin/team", tags=["team"])

_PERMISSION_SET = set(ALL_PERMISSIONS)


def _normalize_permissions(values: list[str]) -> list[str]:
    if not values:
        raise ValueError("Select at least one permission.")
    seen: list[str] = []
    for raw in values:
        cleaned = str(raw).strip()
        if cleaned not in _PERMISSION_SET:
            raise ValueError(f"Invalid permission: {cleaned}")
        if cleaned not in seen:
            seen.append(cleaned)
    return seen


def _is_complete_profile_row(row: tuple[Any, ...]) -> bool:
    # Expects (name, roll_no, department, year, phone)
    return all(field not in (None, "") for field in row)


class CoordinatorCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    permissions: list[str]

    @field_validator("email")
    @classmethod
    def check_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not cleaned or "@" not in cleaned:
            raise ValueError("Enter a valid email address.")
        return cleaned

    @field_validator("permissions")
    @classmethod
    def check_permissions(cls, value: list[str]) -> list[str]:
        return _normalize_permissions(value)


class CoordinatorUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    permissions: list[str]

    @field_validator("permissions")
    @classmethod
    def check_permissions(cls, value: list[str]) -> list[str]:
        return _normalize_permissions(value)


def _row_to_member(row: tuple[Any, ...]) -> dict[str, Any]:
    return {
        "id": str(row[0]),
        "name": row[1],
        "email": row[2],
        "roll_no": row[3],
        "department": row[4],
        "year": row[5],
        "permissions": list(row[6] or ()),
    }


@router.get("")
def list_team(
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, name, email, roll_no, department, year, permissions
                    FROM public.profiles
                    WHERE role = 'coordinator'
                    ORDER BY name ASC, email ASC
                    """
                )
                rows = cur.fetchall()
    except (psycopg.Error, OSError):
        logger.exception("Failed to list team coordinators")
        raise AppError(503, "database_unavailable", "Unable to load team right now.")

    return {
        "available_permissions": list(ALL_PERMISSIONS),
        "coordinators": [_row_to_member(row) for row in rows],
    }


@router.get("/lookup")
def lookup_user_by_email(
    email: str = Query(..., min_length=3),
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    normalized = email.strip().lower()
    if "@" not in normalized:
        raise AppError(422, "validation_error", "Enter a valid email address.")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, name, email, roll_no, department, year, phone, role
                    FROM public.profiles
                    WHERE LOWER(email) = %s
                    """,
                    (normalized,),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to look up user by email")
        raise AppError(503, "database_unavailable", "Unable to look up user right now.")

    if row is None:
        raise AppError(
            404,
            "user_not_found",
            "No completed profile found for that email address.",
        )

    user_id, name, found_email, roll_no, department, year, phone, role = row
    if not _is_complete_profile_row((name, roll_no, department, year, phone)):
        raise AppError(
            409,
            "profile_incomplete",
            "This user must complete their profile before becoming a coordinator.",
        )
    if role == "admin":
        raise AppError(
            409,
            "target_is_admin",
            "Admin accounts cannot be changed from the site.",
        )
    if role == "coordinator":
        raise AppError(
            409,
            "already_coordinator",
            "This user is already a coordinator.",
        )

    return {
        "id": str(user_id),
        "name": name,
        "email": found_email,
        "roll_no": roll_no,
        "department": department,
        "year": year,
    }


@router.post("/coordinators", status_code=status.HTTP_201_CREATED)
def add_coordinator(
    payload: CoordinatorCreateRequest,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, name, email, roll_no, department, year, phone, role
                    FROM public.profiles
                    WHERE LOWER(email) = %s
                    FOR UPDATE
                    """,
                    (payload.email,),
                )
                row = cur.fetchone()
                if row is None:
                    raise AppError(
                        404,
                        "user_not_found",
                        "No profile found for that email address.",
                    )

                user_id, name, found_email, roll_no, department, year, phone, role = row
                if not _is_complete_profile_row((name, roll_no, department, year, phone)):
                    raise AppError(
                        409,
                        "profile_incomplete",
                        "This user must complete their profile before becoming a coordinator.",
                    )
                if role == "admin":
                    raise AppError(
                        409,
                        "target_is_admin",
                        "Admin accounts cannot be changed from the site.",
                    )
                if role == "coordinator":
                    raise AppError(
                        409,
                        "already_coordinator",
                        "This user is already a coordinator.",
                    )

                cur.execute(
                    """
                    UPDATE public.profiles
                    SET role = 'coordinator',
                        permissions = %s
                    WHERE id = %s
                    RETURNING id, name, email, roll_no, department, year, permissions
                    """,
                    (payload.permissions, user_id),
                )
                updated = cur.fetchone()
            conn.commit()
    except AppError:
        raise
    except (psycopg.Error, OSError):
        logger.exception("Failed to add coordinator")
        raise AppError(503, "database_unavailable", "Unable to add coordinator right now.")

    return _row_to_member(updated)


@router.patch("/coordinators/{user_id}")
def update_coordinator_permissions(
    user_id: UUID,
    payload: CoordinatorUpdateRequest,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT role
                    FROM public.profiles
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (user_id,),
                )
                row = cur.fetchone()
                if row is None:
                    raise AppError(404, "user_not_found", "User not found.")

                role = row[0]
                if role == "admin":
                    raise AppError(
                        409,
                        "target_is_admin",
                        "Admin accounts cannot be changed from the site.",
                    )
                if role != "coordinator":
                    raise AppError(
                        409,
                        "not_coordinator",
                        "Only coordinators can have their permissions updated.",
                    )

                cur.execute(
                    """
                    UPDATE public.profiles
                    SET permissions = %s
                    WHERE id = %s
                    RETURNING id, name, email, roll_no, department, year, permissions
                    """,
                    (payload.permissions, user_id),
                )
                updated = cur.fetchone()
            conn.commit()
    except AppError:
        raise
    except (psycopg.Error, OSError):
        logger.exception("Failed to update coordinator permissions")
        raise AppError(
            503,
            "database_unavailable",
            "Unable to update coordinator permissions right now.",
        )

    return _row_to_member(updated)


@router.delete("/coordinators/{user_id}")
def remove_coordinator(
    user_id: UUID,
    _admin: AuthenticatedUser = Depends(require_admin),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT role
                    FROM public.profiles
                    WHERE id = %s
                    FOR UPDATE
                    """,
                    (user_id,),
                )
                row = cur.fetchone()
                if row is None:
                    raise AppError(404, "user_not_found", "User not found.")

                role = row[0]
                if role == "admin":
                    raise AppError(
                        409,
                        "target_is_admin",
                        "Admin accounts cannot be removed from the site.",
                    )
                if role != "coordinator":
                    raise AppError(
                        409,
                        "not_coordinator",
                        "This user is not a coordinator.",
                    )

                cur.execute(
                    """
                    UPDATE public.profiles
                    SET role = 'student',
                        permissions = '{}'
                    WHERE id = %s
                    """,
                    (user_id,),
                )
            conn.commit()
    except AppError:
        raise
    except (psycopg.Error, OSError):
        logger.exception("Failed to remove coordinator")
        raise AppError(
            503,
            "database_unavailable",
            "Unable to remove coordinator right now.",
        )

    return {"id": str(user_id), "role": "student", "permissions": []}
