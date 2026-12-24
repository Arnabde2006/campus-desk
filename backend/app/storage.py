"""Supabase Storage helper for the private 'submissions' bucket.

All storage operations run strictly on the backend using SUPABASE_SECRET_KEY
sent via the apikey header (not as a Bearer JWT for sb_secret_... keys).
If SUPABASE_SECRET_KEY is missing, only storage operations raise 503.
"""

from dataclasses import dataclass
import logging
import re
from uuid import UUID, uuid4

import httpx

from app.config import get_settings
from app.errors import AppError

logger = logging.getLogger("campus_desk.storage")

SUBMISSIONS_BUCKET = "submissions"
MAX_UPLOAD_BYTES = 2 * 1024 * 1024  # 2 MB, matching the bucket limit.
SIGNED_VIEW_TTL_SECONDS = 300  # 5 minutes for judge/student viewing.

ALLOWED_CONTENT_TYPES: dict[str, str] = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
}

_ALLOWED_EXTENSIONS = set(ALLOWED_CONTENT_TYPES.values())
_SUBMISSION_PATH_RE = re.compile(
    r"^[0-9a-f-]+/[0-9a-f-]+/[0-9a-f]{32}\.(pdf|png|jpg|webp)$"
)


@dataclass(frozen=True)
class StoredObjectInfo:
    size: int
    content_type: str


def _get_storage_base_and_headers() -> tuple[str, dict[str, str]]:
    settings = get_settings()
    if not settings.supabase_secret_key:
        raise AppError(
            status_code=503,
            code="storage_not_configured",
            message="File storage is not configured on the server.",
        )

    headers = {
        "apikey": settings.supabase_secret_key,
    }
    # Legacy service_role keys are JWTs and also accept Authorization: Bearer.
    # New sb_secret_... keys must only be sent in the apikey header.
    if settings.supabase_secret_key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {settings.supabase_secret_key}"

    return f"{settings.supabase_url}/storage/v1", headers


def _absolute_storage_url(supabase_url: str, raw_url: str) -> str:
    if raw_url.startswith("http://") or raw_url.startswith("https://"):
        return raw_url
    path = raw_url if raw_url.startswith("/") else f"/{raw_url}"
    if not path.startswith("/storage/v1/"):
        path = f"/storage/v1{path}"
    return f"{supabase_url}{path}"


def build_submission_path(event_id: UUID, application_id: UUID, content_type: str) -> str:
    ext = ALLOWED_CONTENT_TYPES.get(content_type.strip().lower())
    if ext is None or ext not in _ALLOWED_EXTENSIONS:
        raise AppError(
            status_code=415,
            code="unsupported_file_type",
            message="Only PDF, PNG, JPG, and WebP files are allowed.",
        )
    # Opaque random path: no student_id, roll_no, email, or original filename.
    return f"{event_id}/{application_id}/{uuid4().hex}.{ext}"


def validate_submission_path(file_path: str, event_id: UUID, application_id: UUID) -> str:
    cleaned = file_path.strip()
    expected_prefix = f"{event_id}/{application_id}/"
    if not cleaned.startswith(expected_prefix) or not _SUBMISSION_PATH_RE.match(cleaned):
        raise AppError(
            status_code=403,
            code="invalid_file_path",
            message="That uploaded file path does not belong to your application.",
        )
    return cleaned


def create_signed_upload_url(file_path: str) -> dict[str, str]:
    base_url, headers = _get_storage_base_and_headers()
    settings = get_settings()
    endpoint = f"{base_url}/object/upload/sign/{SUBMISSIONS_BUCKET}/{file_path}"

    try:
        response = httpx.post(
            endpoint,
            headers={**headers, "x-upsert": "false"},
            timeout=10.0,
        )
    except httpx.HTTPError:
        logger.exception("Failed to reach Supabase Storage for signed upload URL")
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Unable to prepare file upload right now.",
        )

    if response.status_code >= 400:
        logger.warning(
            "Supabase signed upload URL failed with status %s", response.status_code
        )
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Unable to prepare file upload right now.",
        )

    data = response.json()
    raw_url = data.get("url") or data.get("signedUrl") or data.get("signedURL")
    token = data.get("token") or ""
    if not raw_url:
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Storage returned an invalid upload URL.",
        )

    return {
        "path": file_path,
        "signed_url": _absolute_storage_url(settings.supabase_url, raw_url),
        "token": token,
    }


def create_signed_view_url(
    file_path: str, expires_in: int = SIGNED_VIEW_TTL_SECONDS
) -> dict[str, object]:
    base_url, headers = _get_storage_base_and_headers()
    settings = get_settings()
    endpoint = f"{base_url}/object/sign/{SUBMISSIONS_BUCKET}/{file_path}"

    try:
        response = httpx.post(
            endpoint,
            headers=headers,
            json={"expiresIn": expires_in},
            timeout=10.0,
        )
    except httpx.HTTPError:
        logger.exception("Failed to reach Supabase Storage for signed view URL")
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Unable to generate file preview link right now.",
        )

    if response.status_code == 404:
        raise AppError(404, "file_not_found", "Submitted file was not found in storage.")
    if response.status_code >= 400:
        logger.warning(
            "Supabase signed view URL failed with status %s", response.status_code
        )
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Unable to generate file preview link right now.",
        )

    data = response.json()
    raw_url = data.get("signedURL") or data.get("signedUrl") or data.get("url")
    if not raw_url:
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Storage returned an invalid view URL.",
        )

    return {
        "signed_url": _absolute_storage_url(settings.supabase_url, raw_url),
        "expires_in": expires_in,
    }


def get_object_info(file_path: str) -> StoredObjectInfo:
    base_url, headers = _get_storage_base_and_headers()
    endpoint = f"{base_url}/object/info/authenticated/{SUBMISSIONS_BUCKET}/{file_path}"

    try:
        response = httpx.get(endpoint, headers=headers, timeout=10.0)
    except httpx.HTTPError:
        logger.exception("Failed to reach Supabase Storage for object info")
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Unable to verify uploaded file right now.",
        )

    if response.status_code in (400, 404):
        raise AppError(
            status_code=400,
            code="file_not_uploaded",
            message="Uploaded file was not found in storage.",
        )
    if response.status_code >= 400:
        logger.warning("Supabase object info failed with status %s", response.status_code)
        raise AppError(
            status_code=503,
            code="storage_unavailable",
            message="Unable to verify uploaded file right now.",
        )

    data = response.json()
    metadata = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
    raw_size = data.get("size", metadata.get("size"))
    raw_type = (
        data.get("content_type")
        or data.get("contentType")
        or metadata.get("mimetype")
        or ""
    )

    try:
        size = int(raw_size)
    except (TypeError, ValueError):
        size = 0

    content_type = str(raw_type).split(";", 1)[0].strip().lower()
    return StoredObjectInfo(size=size, content_type=content_type)


def delete_object(file_path: str) -> None:
    """Best-effort delete for replaced or rejected uploads.

    Failures are logged and never break the calling request.
    """
    try:
        base_url, headers = _get_storage_base_and_headers()
        endpoint = f"{base_url}/object/{SUBMISSIONS_BUCKET}/{file_path}"
        response = httpx.delete(endpoint, headers=headers, timeout=10.0)
        if response.status_code >= 400:
            logger.warning(
                "Best-effort delete failed for storage path %s (HTTP %s)",
                file_path,
                response.status_code,
            )
    except Exception:
        logger.exception("Best-effort delete failed for storage path %s", file_path)
