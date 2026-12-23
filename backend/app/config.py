from dataclasses import dataclass
from functools import lru_cache
import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

# Load local .env files when present; real environment variables take precedence.
load_dotenv(REPO_ROOT / ".env", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)

REQUIRED_ENV_VARS = ("DATABASE_URL", "SUPABASE_URL")


@dataclass(frozen=True)
class Settings:
    database_url: str
    supabase_url: str
    supabase_secret_key: str | None = None


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    missing = [name for name in REQUIRED_ENV_VARS if not os.getenv(name, "").strip()]
    if missing:
        names = ", ".join(missing)
        raise RuntimeError(
            f"Missing required environment variable(s): {names}. "
            "Set them in your environment or copy .env.example to .env and fill in the values."
        )

    database_url = os.environ["DATABASE_URL"].strip()
    if not (
        database_url.startswith("postgres://")
        or database_url.startswith("postgresql://")
    ):
        raise RuntimeError(
            "Invalid DATABASE_URL: expected a PostgreSQL connection string "
            "starting with 'postgresql://' or 'postgres://'."
        )

    supabase_url = os.environ["SUPABASE_URL"].strip().rstrip("/")
    if not (
        supabase_url.startswith("https://")
        or supabase_url.startswith("http://")
    ):
        raise RuntimeError(
            "Invalid SUPABASE_URL: expected an HTTP(S) URL such as "
            "'https://<project-ref>.supabase.co'."
        )

    # Optional at startup so health, login, and workshops keep working without it.
    # Storage endpoints check this and return 503 when missing.
    secret_key = os.getenv("SUPABASE_SECRET_KEY", "").strip() or None

    return Settings(
        database_url=database_url,
        supabase_url=supabase_url,
        supabase_secret_key=secret_key,
    )
