"""SlowAPI rate limiter configuration, key functions, and 429 JSON error handler."""

import time

from fastapi import Request, status
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.core.config import settings
from app.core.security import decode_access_token


def get_client_ip_key(request: Request) -> str:
    """Return a normalized client IP key for anonymous/auth rate limiting."""
    return f"ip:{get_remote_address(request)}"


def get_user_or_ip_key(request: Request) -> str:
    """Scope rate limits to the verified JWT user ID when present, else client IP."""
    auth_header = request.headers.get("authorization", "")
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() == "bearer" and token.strip():
        try:
            payload = decode_access_token(token.strip())
            return f"user:{payload.sub}"
        except ValueError:
            pass
    return get_client_ip_key(request)


limiter = Limiter(
    key_func=get_client_ip_key,
    enabled=settings.RATE_LIMIT_ENABLED,
    storage_uri=settings.RATE_LIMIT_STORAGE_URI,
    key_style="endpoint",
)


def _compute_retry_after_seconds(request: Request) -> str:
    """Compute remaining seconds in the current window for Retry-After header."""
    view_rate_limit = getattr(request.state, "view_rate_limit", None)
    if view_rate_limit is None:
        return "60"
    try:
        window_stats = limiter.limiter.get_window_stats(
            view_rate_limit[0],
            *view_rate_limit[1],
        )
        remaining_seconds = max(1, int(1 + window_stats[0] - time.time()))
        return str(remaining_seconds)
    except Exception:
        return "60"


def rate_limit_exceeded_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return a FastAPI-compatible 429 JSON payload with detail and Retry-After."""
    detail = exc.detail if isinstance(exc, RateLimitExceeded) else "Rate limit exceeded"
    retry_after = _compute_retry_after_seconds(request)
    response = JSONResponse(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        content={"detail": f"Rate limit exceeded: {detail}"},
        headers={"Retry-After": retry_after},
    )
    active_limiter = getattr(request.app.state, "limiter", limiter)
    return active_limiter._inject_headers(
        response,
        getattr(request.state, "view_rate_limit", None),
    )
