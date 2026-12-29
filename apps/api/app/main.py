from collections.abc import Awaitable, Callable

import sqlalchemy as sa
from fastapi import APIRouter, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from slowapi.errors import RateLimitExceeded
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import Settings, settings
from app.core.database import SessionDep
from app.core.rate_limit import limiter, rate_limit_exceeded_handler
from app.modules.auth.router import router as auth_router
from app.modules.complaints.router import router as complaints_router
from app.modules.lost_pets.router import router as lost_pets_router
from app.modules.storage.router import router as storage_router


class HealthResponse(BaseModel):
    """Health check response schema."""

    status: str
    service: str
    version: str


class ReadinessResponse(BaseModel):
    """Database readiness check response schema."""

    status: str
    database: str


def create_app(app_settings: Settings | None = None) -> FastAPI:
    """Instantiate and configure the FastAPI application."""
    resolved_settings = app_settings or settings
    is_production = resolved_settings.ENVIRONMENT == "production"

    application = FastAPI(
        title=resolved_settings.APP_NAME,
        version=resolved_settings.APP_VERSION,
        openapi_url=None if is_production else f"{resolved_settings.API_V1_PREFIX}/openapi.json",
        docs_url=None if is_production else "/docs",
        redoc_url=None if is_production else "/redoc",
    )
    application.state.limiter = limiter
    application.add_exception_handler(RateLimitExceeded, rate_limit_exceeded_handler)

    @application.middleware("http")
    async def add_security_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path.startswith(f"{resolved_settings.API_V1_PREFIX}/auth/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.CORS_ORIGINS,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    api_router = APIRouter(prefix=resolved_settings.API_V1_PREFIX)

    @api_router.get("/health", response_model=HealthResponse, tags=["Health"])
    def health_check() -> HealthResponse:
        """Return API liveness metadata."""
        return HealthResponse(
            status="ok",
            service=resolved_settings.APP_NAME,
            version=resolved_settings.APP_VERSION,
        )

    @api_router.get("/ready", response_model=ReadinessResponse, tags=["Health"])
    def readiness_check(session: SessionDep) -> ReadinessResponse:
        """Verify database connectivity before marking the API ready for traffic."""
        try:
            session.execute(sa.text("SELECT 1"))
        except SQLAlchemyError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database unavailable",
            ) from exc
        return ReadinessResponse(status="ready", database="ok")

    api_router.include_router(auth_router)
    api_router.include_router(storage_router)
    api_router.include_router(complaints_router)
    api_router.include_router(lost_pets_router)

    application.include_router(api_router)
    return application


app: FastAPI = create_app()
