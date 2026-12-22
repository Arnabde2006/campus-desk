from collections.abc import Iterator
from contextlib import contextmanager

import psycopg

from app.config import get_settings


@contextmanager
def get_connection() -> Iterator[psycopg.Connection]:
    """Open a short-lived PostgreSQL connection suited for serverless runtimes.

    prepare_threshold=None disables server-side prepared statements, which is
    required when connecting through Supabase's Transaction Pooler (port 6543).
    """
    settings = get_settings()
    conn = psycopg.connect(
        settings.database_url,
        prepare_threshold=None,
        connect_timeout=5,
    )
    try:
        yield conn
    finally:
        conn.close()


def check_database() -> bool:
    """Run a lightweight connectivity check using plain parameterised SQL."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT %s::integer", (1,))
            row = cur.fetchone()
            return row is not None and row[0] == 1
