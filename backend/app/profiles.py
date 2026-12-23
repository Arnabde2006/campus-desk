import logging
import re
from typing import Any

from fastapi import APIRouter, Depends, status
import psycopg
from pydantic import BaseModel, ConfigDict, field_validator

from app.auth import AuthenticatedUser, get_current_user
from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.profiles")

router = APIRouter(prefix="/api", tags=["profile"])

_ROLL_NO_RE = re.compile(r"^[A-Z0-9/_-]+$")
_PHONE_ALLOWED_RE = re.compile(r"^\+?[0-9\s-]+$")

_UPDATABLE_COLUMNS = {
    "name": "name",
    "roll_no": "roll_no",
    "department": "department",
    "year": "year",
    "phone": "phone",
}


def _validate_name(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2 or len(cleaned) > 100:
        raise ValueError("Name must be between 2 and 100 characters.")
    return cleaned


def _validate_roll_no(value: str) -> str:
    cleaned = value.strip().upper()
    if len(cleaned) < 3 or len(cleaned) > 32 or not _ROLL_NO_RE.match(cleaned):
        raise ValueError(
            "Roll number must be 3 to 32 characters (letters, numbers, /, _, or -)."
        )
    return cleaned


def _validate_department(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 2 or len(cleaned) > 80:
        raise ValueError("Department must be between 2 and 80 characters.")
    return cleaned


def _validate_year(value: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("Year must be a whole number between 1 and 6.")
    if value < 1 or value > 6:
        raise ValueError("Year must be between 1 and 6.")
    return value


def _validate_phone(value: str) -> str:
    cleaned = value.strip()
    if not cleaned or not _PHONE_ALLOWED_RE.match(cleaned):
        raise ValueError("Phone number must contain digits, spaces, hyphens, or a leading +.")

    has_plus = cleaned.startswith("+")
    digits = "".join(ch for ch in cleaned if ch.isdigit())
    if len(digits) < 10 or len(digits) > 15:
        raise ValueError("Phone number must contain 10 to 15 digits.")

    return f"+{digits}" if has_plus else digits


class ProfileCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    roll_no: str
    department: str
    year: int
    phone: str

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        return _validate_name(value)

    @field_validator("roll_no")
    @classmethod
    def check_roll_no(cls, value: str) -> str:
        return _validate_roll_no(value)

    @field_validator("department")
    @classmethod
    def check_department(cls, value: str) -> str:
        return _validate_department(value)

    @field_validator("year", mode="before")
    @classmethod
    def check_year(cls, value: Any) -> int:
        return _validate_year(value)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, value: str) -> str:
        return _validate_phone(value)


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    roll_no: str | None = None
    department: str | None = None
    year: int | None = None
    phone: str | None = None

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Name cannot be empty.")
        return _validate_name(value)

    @field_validator("roll_no")
    @classmethod
    def check_roll_no(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Roll number cannot be empty.")
        return _validate_roll_no(value)

    @field_validator("department")
    @classmethod
    def check_department(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Department cannot be empty.")
        return _validate_department(value)

    @field_validator("year", mode="before")
    @classmethod
    def check_year(cls, value: Any) -> int:
        if value is None:
            raise ValueError("Year cannot be empty.")
        return _validate_year(value)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Phone number cannot be empty.")
        return _validate_phone(value)


def _row_to_profile(row: tuple[Any, ...]) -> dict[str, Any]:
    return {
        "id": str(row[0]),
        "name": row[1],
        "email": row[2],
        "roll_no": row[3],
        "department": row[4],
        "year": row[5],
        "phone": row[6],
        "role": row[7],
        "permissions": list(row[8] or ()),
    }


def _is_profile_complete(profile: dict[str, Any] | None) -> bool:
    if profile is None:
        return False
    return all(
        profile.get(field) not in (None, "")
        for field in ("name", "roll_no", "department", "year", "phone")
    )


def _raise_for_unique_violation(exc: psycopg.errors.UniqueViolation) -> None:
    constraint = getattr(exc.diag, "constraint_name", None)
    if constraint == "profiles_roll_no_key":
        raise AppError(
            status_code=409,
            code="duplicate_roll_no",
            message="A student profile with that roll number already exists.",
        )
    if constraint == "profiles_pkey":
        raise AppError(
            status_code=409,
            code="profile_exists",
            message="A profile already exists for this account.",
        )
    if constraint == "profiles_email_key":
        raise AppError(
            status_code=409,
            code="duplicate_email",
            message="A profile with this email already exists.",
        )
    raise AppError(
        status_code=409,
        code="conflict",
        message="Profile could not be saved due to a duplicate value conflict.",
    )


@router.get("/me")
def get_me(user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, name, email, roll_no, department, year, phone, role, permissions
                    FROM public.profiles
                    WHERE id = %s
                    """,
                    (user.id,),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to fetch profile")
        raise AppError(503, "database_unavailable", "Unable to load profile right now.")

    profile = _row_to_profile(row) if row is not None else None
    return {
        "profile_complete": _is_profile_complete(profile),
        "email": user.email,
        "profile": profile,
    }


@router.post("/me", status_code=status.HTTP_201_CREATED)
def create_me(
    payload: ProfileCreate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.profiles (id, name, email, roll_no, department, year, phone)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING id, name, email, roll_no, department, year, phone, role, permissions
                    """,
                    (
                        user.id,
                        payload.name,
                        user.email,
                        payload.roll_no,
                        payload.department,
                        payload.year,
                        payload.phone,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        _raise_for_unique_violation(exc)
    except (psycopg.Error, OSError):
        logger.exception("Failed to create profile")
        raise AppError(503, "database_unavailable", "Unable to save profile right now.")

    profile = _row_to_profile(row)
    return {
        "profile_complete": _is_profile_complete(profile),
        "email": user.email,
        "profile": profile,
    }


@router.patch("/me")
def update_me(
    payload: ProfileUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise AppError(
            status_code=422,
            code="validation_error",
            message="Provide at least one profile field to update.",
        )

    set_clauses: list[str] = []
    params: list[Any] = []
    for field, value in updates.items():
        column = _UPDATABLE_COLUMNS[field]
        set_clauses.append(f"{column} = %s")
        params.append(value)

    params.append(user.id)
    query = (
        f"UPDATE public.profiles SET {', '.join(set_clauses)} "
        "WHERE id = %s "
        "RETURNING id, name, email, roll_no, department, year, phone, role, permissions"
    )

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(query, tuple(params))
                row = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        _raise_for_unique_violation(exc)
    except (psycopg.Error, OSError):
        logger.exception("Failed to update profile")
        raise AppError(503, "database_unavailable", "Unable to update profile right now.")

    if row is None:
        raise AppError(
            status_code=404,
            code="profile_not_found",
            message="Profile not found. Complete your profile first.",
        )

    profile = _row_to_profile(row)
    return {
        "profile_complete": _is_profile_complete(profile),
        "email": user.email,
        "profile": profile,
    }
