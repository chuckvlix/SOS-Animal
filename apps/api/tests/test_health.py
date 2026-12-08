from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError
from sqlmodel import Session, create_engine
from sqlmodel.pool import StaticPool

from app.core.config import Settings
from app.core.database import get_session
from app.main import app, create_app


def test_health_check() -> None:
    """Ensure API health endpoint responds with 200 OK and service metadata."""
    client = TestClient(app)
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "SOS Animal API"
    assert payload["version"] == "0.1.0"


def test_readiness_check_success_and_failure() -> None:
    """Ensure readiness endpoint reports 200 when DB succeeds and 503 when DB fails."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    def override_ok_session() -> Generator[Session, None, None]:
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = override_ok_session
    try:
        client = TestClient(app)
        ok_resp = client.get("/api/v1/ready")
        assert ok_resp.status_code == 200
        assert ok_resp.json() == {"status": "ready", "database": "ok"}

        class BrokenSession:
            def execute(self, _statement: object) -> None:
                raise OperationalError("SELECT 1", {}, Exception("db down"))

        def override_broken_session() -> Generator[BrokenSession, None, None]:
            yield BrokenSession()

        app.dependency_overrides[get_session] = override_broken_session  # type: ignore[assignment]
        fail_resp = client.get("/api/v1/ready")
        assert fail_resp.status_code == 503
    finally:
        app.dependency_overrides.clear()


def test_production_disables_docs_hardens_cors_and_sets_security_headers() -> None:
    """Production hides docs/OpenAPI, drops CORS credentials, and adds security headers."""
    prod_settings = Settings(
        ENVIRONMENT="production",
        SECRET_KEY="a-very-strong-production-secret-key-over-32-chars",
    )
    prod_app = create_app(prod_settings)
    client = TestClient(prod_app)

    for doc_path in ("/docs", "/redoc", "/api/v1/openapi.json"):
        assert client.get(doc_path).status_code == 404

    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.headers["x-content-type-options"] == "nosniff"
    assert health.headers["x-frame-options"] == "DENY"
    assert health.headers["referrer-policy"] == "no-referrer"

    preflight = client.options(
        "/api/v1/health",
        headers={
            "Origin": "http://localhost:4321",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization, Content-Type",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://localhost:4321"
    assert preflight.headers.get("access-control-allow-credentials") != "true"

    dev_client = TestClient(app)
    assert dev_client.get("/docs").status_code == 200
    unauth_me = dev_client.get("/api/v1/auth/me")
    assert unauth_me.status_code == 401
    assert unauth_me.headers.get("cache-control") == "no-store"
