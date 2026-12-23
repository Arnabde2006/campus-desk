import asyncio
from collections.abc import Callable
from dataclasses import dataclass
import logging
from uuid import UUID

from fastapi import Depends, Header
import jwt
from jwt import PyJWKClient
from jwt.exceptions import (
    ExpiredSignatureError,
    InvalidTokenError,
    PyJWKClientConnectionError,
    PyJWKClientError,
)
import psycopg

from app.config import get_settings
from app.db import get_connection
from app.errors import AppError

logger = logging.getLogger("campus_desk.auth")

ALLOWED_ALGORITHMS = ("ES256", "RS256")
ALL_PERMISSIONS = (
    "manage_workshops",
    "manage_bookings",
    "manage_events",
    "judge_entries",
    "publish_results",
)

_settings = get_settings()
SUPABASE_ISSUER = f"{_settings.supabase_url}/auth/v1"
JWKS_URL = f"{SUPABASE_ISSUER}/.well-known/jwks.json"

# Created once at module level so JWKS keys stay cached across requests.
# lifespan=600 aligns with Supabase's 10-minute JWKS edge cache.
_jwks_client = PyJWKClient(
    JWKS_URL,
    cache_keys=True,
    lifespan=600,
    timeout=5,
)


@dataclass(frozen=True)
class AuthenticatedUser:
    id: UUID
    email: str


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise AppError(401, "unauthorized", "Authentication token is required.")

    parts = authorization.strip().split()
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1]:
        raise AppError(401, "unauthorized", "Invalid Authorization header format.")

    return parts[1]


def _get_signing_key(token: str) -> object:
    return _jwks_client.get_signing_key_from_jwt(token)


async def verify_access_token(token: str) -> AuthenticatedUser:
    try:
        header = jwt.get_unverified_header(token)
    except InvalidTokenError:
        raise AppError(401, "unauthorized", "Invalid access token.")

    alg = header.get("alg")
    if alg not in ALLOWED_ALGORITHMS:
        raise AppError(401, "unauthorized", "Unsupported token signing algorithm.")

    try:
        # Run potentially blocking JWKS fetch off the async event loop.
        signing_key = await asyncio.to_thread(_get_signing_key, token)
    except PyJWKClientConnectionError:
        logger.exception("Failed to fetch Supabase JWKS from %s", JWKS_URL)
        raise AppError(
            503,
            "auth_service_unavailable",
            "Unable to verify authentication right now.",
        )
    except PyJWKClientError:
        raise AppError(401, "unauthorized", "Invalid access token.")

    try:
        payload = jwt.decode(
            token,
            key=signing_key.key,
            algorithms=list(ALLOWED_ALGORITHMS),
            audience="authenticated",
            issuer=SUPABASE_ISSUER,
            options={"require": ["exp", "sub", "email"]},
        )
    except ExpiredSignatureError:
        raise AppError(401, "token_expired", "Session expired. Please sign in again.")
    except InvalidTokenError:
        raise AppError(401, "unauthorized", "Invalid access token.")

    raw_sub = payload.get("sub")
    raw_email = payload.get("email")

    if not isinstance(raw_sub, str) or not isinstance(raw_email, str):
        raise AppError(401, "unauthorized", "Invalid token claims.")

    email = raw_email.strip().lower()
    if not email:
        raise AppError(401, "unauthorized", "Token is missing a valid email claim.")

    try:
        user_id = UUID(raw_sub)
    except ValueError:
        raise AppError(401, "unauthorized", "Token is missing a valid user ID.")

    return AuthenticatedUser(id=user_id, email=email)


async def get_current_user(
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    token = _extract_bearer_token(authorization)
    return await verify_access_token(token)


def require_admin(
    user: AuthenticatedUser = Depends(get_current_user),
) -> AuthenticatedUser:
    """Verify admin role directly from the database, never from token metadata."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT role FROM public.profiles WHERE id = %s",
                    (user.id,),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to check admin role")
        raise AppError(503, "database_unavailable", "Unable to verify access right now.")

    if row is None or row[0] != "admin":
        raise AppError(403, "forbidden", "Admin access is required.")

    return user


def require_permission(*allowed_permissions: str) -> Callable:
    """Build a dependency verifying DB role and permissions on every request.

    Allows 'admin' unconditionally, or a 'coordinator' holding at least one of
    allowed_permissions. Never reads role or permissions from token metadata.
    """
    if not allowed_permissions or any(p not in ALL_PERMISSIONS for p in allowed_permissions):
        raise ValueError(f"Invalid permission(s): {allowed_permissions!r}")

    allowed_set = set(allowed_permissions)

    def _check_permission(
        user: AuthenticatedUser = Depends(get_current_user),
    ) -> AuthenticatedUser:
        try:
            with get_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT role, permissions FROM public.profiles WHERE id = %s",
                        (user.id,),
                    )
                    row = cur.fetchone()
        except (psycopg.Error, OSError):
            logger.exception("Failed to check role permissions")
            raise AppError(
                503,
                "database_unavailable",
                "Unable to verify permissions right now.",
            )

        if row is None:
            raise AppError(403, "forbidden", "You do not have permission for this action.")

        role, raw_permissions = row
        if role == "admin":
            return user

        if role == "coordinator":
            perms = set(raw_permissions or ())
            if perms & allowed_set:
                return user

        raise AppError(403, "forbidden", "You do not have permission for this action.")

    return _check_permission


def require_complete_profile(
    user: AuthenticatedUser = Depends(get_current_user),
) -> AuthenticatedUser:
    """Require a saved student profile with all required fields populated."""
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT name, roll_no, department, year, phone
                    FROM public.profiles
                    WHERE id = %s
                    """,
                    (user.id,),
                )
                row = cur.fetchone()
    except (psycopg.Error, OSError):
        logger.exception("Failed to verify profile completeness")
        raise AppError(503, "database_unavailable", "Unable to verify profile right now.")

    if row is None or any(field in (None, "") for field in row):
        raise AppError(
            403,
            "profile_incomplete",
            "Complete your student profile before accessing workshops.",
        )

    return user
