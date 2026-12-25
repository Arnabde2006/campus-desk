from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys
from urllib.parse import urlparse
from uuid import uuid4

from dotenv import dotenv_values
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _normalize_db_identity(dsn: str) -> tuple[str, int, str]:
    parsed = urlparse(dsn.strip())
    host = (parsed.hostname or "").lower()
    port = parsed.port or 5432
    dbname = (parsed.path or "").lstrip("/").lower()
    return (host, port, dbname)


def _read_dotenv_database_url() -> str:
    for env_path in (REPO_ROOT / ".env", BACKEND_DIR / ".env"):
        if env_path.exists():
            values = dotenv_values(env_path)
            raw = (values.get("DATABASE_URL") or "").strip()
            if raw:
                return raw
    return ""


def _resolve_test_database_url() -> str | None:
    test_url = os.getenv("TEST_DATABASE_URL", "").strip()
    if not test_url:
        return None

    env_db_url = _read_dotenv_database_url()
    if env_db_url and _normalize_db_identity(test_url) == _normalize_db_identity(
        env_db_url
    ):
        raise RuntimeError(
            "Refusing to run tests: TEST_DATABASE_URL points to the same database "
            "as DATABASE_URL in .env. Use a separate test database."
        )

    return test_url


_TEST_DB_URL = _resolve_test_database_url()

if _TEST_DB_URL:
    # Set DATABASE_URL BEFORE importing any app module so load_dotenv(override=False)
    # never loads the real DATABASE_URL from .env into the app.
    os.environ["DATABASE_URL"] = _TEST_DB_URL
    os.environ.setdefault("SUPABASE_URL", "https://test.supabase.local")

    from app.config import get_settings

    get_settings.cache_clear()


@pytest.fixture(scope="session")
def test_db_url() -> str:
    if not _TEST_DB_URL:
        pytest.skip("TEST_DATABASE_URL is not set; skipping database tests.")

    # Apply idempotent migrations to the isolated test database.
    migrations_dir = REPO_ROOT / "supabase" / "migrations"
    if migrations_dir.exists():
        import psycopg

        for sql_file in sorted(migrations_dir.glob("*.sql")):
            sql = sql_file.read_text(encoding="utf-8")
            with psycopg.connect(
                _TEST_DB_URL,
                prepare_threshold=None,
                autocommit=True,
                connect_timeout=5,
            ) as conn:
                with conn.cursor() as cur:
                    cur.execute(sql)

    return _TEST_DB_URL


@pytest.fixture()
def db_factory(test_db_url: str):
    """Provides helpers to create isolated test users, profiles, and workshops."""
    from app.db import get_connection

    created_workshop_ids: list = []
    created_user_ids: list = []

    def create_user(role: str = "student", name: str = "Test Student"):
        user_id = uuid4()
        tag = user_id.hex[:10]
        email = f"{role}-{tag}@campus-desk-test.local"
        roll_no = f"T{tag.upper()}"
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO auth.users (id, email)
                    VALUES (%s, %s)
                    """,
                    (user_id, email),
                )
                cur.execute(
                    """
                    INSERT INTO public.profiles (id, name, email, roll_no, department, year, phone, role)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (user_id, name, email, roll_no, "CSE", 3, "9876543210", role),
                )
            conn.commit()
        created_user_ids.append(user_id)
        return user_id, email

    def create_workshop(
        *,
        seats_total: int = 2,
        approval_mode: str = "auto",
        starts_in_hours: int = 48,
        closes_in_hours: int = 24,
    ):
        now = datetime.now(timezone.utc)
        starts_at = now + timedelta(hours=starts_in_hours)
        closes_at = now + timedelta(hours=closes_in_hours)
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.workshops (
                        title, description, venue, starts_at, booking_closes_at,
                        seats_total, approval_mode
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (
                        f"Test Workshop {uuid4().hex[:6]}",
                        "Isolated test workshop",
                        "Test Hall",
                        starts_at,
                        closes_at,
                        seats_total,
                        approval_mode,
                    ),
                )
                workshop_id = cur.fetchone()[0]
            conn.commit()
        created_workshop_ids.append(workshop_id)
        return workshop_id

    def get_counts(workshop_id):
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT seats_total, seats_taken FROM public.workshops WHERE id = %s",
                    (workshop_id,),
                )
                seats_total, seats_taken = cur.fetchone()
                cur.execute(
                    """
                    SELECT COUNT(*)
                    FROM public.bookings
                    WHERE workshop_id = %s
                      AND status IN ('confirmed', 'attended')
                    """,
                    (workshop_id,),
                )
                occupied_count = cur.fetchone()[0]
        return seats_total, seats_taken, occupied_count

    def get_booking(workshop_id, student_id):
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, status, created_at
                    FROM public.bookings
                    WHERE workshop_id = %s AND student_id = %s
                    """,
                    (workshop_id, student_id),
                )
                return cur.fetchone()

    def set_booking_status(booking_id, status: str):
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE public.bookings SET status = %s WHERE id = %s",
                    (status, booking_id),
                )
            conn.commit()

    def set_booking_created_at(booking_id, created_at: datetime):
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE public.bookings SET created_at = %s WHERE id = %s",
                    (created_at, booking_id),
                )
            conn.commit()

    def set_workshop_started(workshop_id):
        past = datetime.now(timezone.utc) - timedelta(hours=1)
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE public.workshops
                    SET booking_closes_at = %s,
                        starts_at = %s
                    WHERE id = %s
                    """,
                    (past - timedelta(hours=1), past, workshop_id),
                )
            conn.commit()

    yield {
        "create_user": create_user,
        "create_workshop": create_workshop,
        "get_counts": get_counts,
        "get_booking": get_booking,
        "set_booking_status": set_booking_status,
        "set_booking_created_at": set_booking_created_at,
        "set_workshop_started": set_workshop_started,
    }

    # Cleanup in FK-safe order.
    with get_connection() as conn:
        with conn.cursor() as cur:
            if created_workshop_ids:
                cur.execute(
                    "DELETE FROM public.bookings WHERE workshop_id = ANY(%s)",
                    (created_workshop_ids,),
                )
                cur.execute(
                    "DELETE FROM public.workshops WHERE id = ANY(%s)",
                    (created_workshop_ids,),
                )
            if created_user_ids:
                cur.execute(
                    "DELETE FROM auth.users WHERE id = ANY(%s)",
                    (created_user_ids,),
                )
        conn.commit()
