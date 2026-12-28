import logging

from fastapi import FastAPI
import psycopg

from app.activity import router as activity_router
from app.booking import router as booking_router
from app.config import get_settings
from app.db import check_database
from app.errors import AppError, register_error_handlers
from app.events import router as events_router
from app.notices import router as notices_router
from app.profiles import router as profiles_router
from app.team import router as team_router
from app.workshops import router as workshops_router

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("campus_desk")

# Fail fast and clearly at startup if required environment variables are missing.
get_settings()

app = FastAPI(
    title="Campus Desk API",
    redirect_slashes=False,
)

register_error_handlers(app)
app.include_router(profiles_router)
app.include_router(activity_router)
app.include_router(workshops_router)
app.include_router(booking_router)
app.include_router(events_router)
app.include_router(notices_router)
app.include_router(team_router)


@app.get("/api/health")
def health() -> dict[str, str]:
    try:
        ok = check_database()
    except (psycopg.Error, OSError):
        logger.exception("Database health check failed")
        raise AppError(
            status_code=503,
            code="database_unavailable",
            message="Database connection check failed.",
        )

    if not ok:
        raise AppError(
            status_code=503,
            code="database_unavailable",
            message="Database did not return the expected health response.",
        )

    return {
        "status": "ok",
        "database": "connected",
    }
