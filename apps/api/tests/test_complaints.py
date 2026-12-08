"""Unit and integration tests for the complaints module and immutable PDF lifecycle."""

import base64
import io
import sys
import threading
from collections.abc import Generator
from datetime import UTC, date, datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa
from botocore.exceptions import ClientError
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from sqlmodel import Session, SQLModel, create_engine, select
from sqlmodel.pool import StaticPool

from app.core.config import get_settings
from app.core.database import get_session
from app.core.security import create_access_token, hash_password
from app.core.storage import (
    PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    get_internal_s3_client,
    get_s3_client,
)
from app.main import app
from app.modules.auth.models import User, UserRole
from app.modules.complaints import service as complaints_service
from app.modules.complaints.models import (
    Complaint,
    ComplaintEvidence,
    ComplaintStatus,
    EvidenceType,
    OffenseCategory,
    OffenseMainType,
    TargetAuthority,
)


class StubS3Client:
    """In-memory S3 client stub supporting presigned URLs, uploads, HEAD checks, and deletes."""

    def __init__(self, endpoint_label: str = "https://minio.local") -> None:
        self.endpoint_label = endpoint_label
        self.presigned_calls: list[dict[str, Any]] = []
        self.uploaded_objects: dict[tuple[str, str], dict[str, Any]] = {}
        self.deleted_keys: list[tuple[str, str]] = []

    def generate_presigned_url(
        self,
        ClientMethod: str,
        Params: dict[str, object],
        ExpiresIn: int,
    ) -> str:
        """Record presigned GET/PUT URL generation calls."""
        self.presigned_calls.append(
            {
                "ClientMethod": ClientMethod,
                "Params": Params,
                "ExpiresIn": ExpiresIn,
            }
        )
        return (
            f"{self.endpoint_label}/{Params['Bucket']}/{Params['Key']}?expires={ExpiresIn}"
        )

    def put_object(
        self,
        *,
        Bucket: str,
        Key: str,
        Body: bytes,
        ContentType: str,
    ) -> dict[str, object]:
        """Record uploaded document bytes in memory."""
        self.uploaded_objects[(Bucket, Key)] = {
            "Body": Body,
            "ContentType": ContentType,
        }
        return {"ETag": '"stub-etag"'}

    def head_object(
        self,
        *,
        Bucket: str,
        Key: str,
    ) -> dict[str, object]:
        """Return object metadata or raise S3 404 ClientError when absent."""
        stored = self.uploaded_objects.get((Bucket, Key))
        if stored is None:
            raise ClientError(
                {
                    "Error": {"Code": "404", "Message": "Not Found"},
                    "ResponseMetadata": {"HTTPStatusCode": 404},
                },
                "HeadObject",
            )
        return {
            "ContentLength": len(stored["Body"]),
            "ContentType": stored["ContentType"],
        }

    def delete_object(
        self,
        *,
        Bucket: str,
        Key: str,
    ) -> dict[str, object]:
        """Delete an object from memory and record the deletion call."""
        self.deleted_keys.append((Bucket, Key))
        self.uploaded_objects.pop((Bucket, Key), None)
        return {}

    def get_object(
        self,
        *,
        Bucket: str,
        Key: str,
    ) -> dict[str, Any]:
        """Return stored object bytes stream or raise S3 404 ClientError when absent."""
        stored = self.uploaded_objects.get((Bucket, Key))
        if stored is None:
            raise ClientError(
                {
                    "Error": {"Code": "404", "Message": "Not Found"},
                    "ResponseMetadata": {"HTTPStatusCode": 404},
                },
                "GetObject",
            )
        return {
            "Body": io.BytesIO(stored["Body"]),
            "ContentType": stored["ContentType"],
        }


@pytest.fixture
def db_session() -> Generator[Session, None, None]:
    """Create an isolated SQLite session with foreign keys enforced."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @sa.event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection: Any, _record: object) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    SQLModel.metadata.create_all(engine)
    with Session(engine) as session:
        complaints_service.ensure_offense_categories_seeded(session)
        yield session


@pytest.fixture
def public_s3() -> StubS3Client:
    """Return a clean public-endpoint S3 stub."""
    return StubS3Client("http://localhost:9000")


@pytest.fixture
def internal_s3() -> StubS3Client:
    """Return a clean internal-endpoint S3 stub."""
    return StubS3Client("http://storage:9000")


@pytest.fixture
def api_client(
    db_session: Session,
    public_s3: StubS3Client,
    internal_s3: StubS3Client,
) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to isolated DB session and S3 stubs."""

    def override_get_session() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_session] = override_get_session
    app.dependency_overrides[get_s3_client] = lambda: public_s3
    app.dependency_overrides[get_internal_s3_client] = lambda: internal_s3
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()


def _create_user(
    session: Session,
    *,
    email: str,
    full_name: str = "Ciudadano Denunciante",
    ci_number: str | None = "7654321 CH",
    phone: str | None = "+591 71112222",
    address: str | None = "Av. Hernando Siles 123, Sucre",
    role: UserRole = UserRole.CIUDADANO,
) -> User:
    user = User(
        email=email,
        password_hash=hash_password("StrongPass123!"),
        full_name=full_name,
        ci_number=ci_number,
        phone=phone,
        address=address,
        role=role,
    )
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


def _auth_headers(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), role=user.role.value)
    return {"Authorization": f"Bearer {token}"}


def _past_iso(hours_ago: int = 2) -> str:
    bolivia_tz = timezone(timedelta(hours=-4))
    return (datetime.now(bolivia_tz) - timedelta(hours=hours_ago)).date().isoformat()


def _make_test_image_bytes(
    image_format: str = "JPEG",
    *,
    size: tuple[int, int] = (16, 16),
    mode: str = "RGB",
) -> bytes:
    buf = io.BytesIO()
    color: tuple[int, ...] = (120, 80, 40, 255) if mode == "RGBA" else (120, 80, 40)
    Image.new(mode, size, color).save(buf, format=image_format)
    return buf.getvalue()


def _seed_evidence_in_s3(
    s3_client: StubS3Client,
    *,
    object_key: str,
    mime_type: str = "image/jpeg",
    size_bytes: int | None = None,
    body: bytes | None = None,
    bucket: str = "sos-evidences",
) -> bytes:
    format_by_mime = {
        "image/jpeg": "JPEG",
        "image/png": "PNG",
        "image/webp": "WEBP",
    }
    if body is not None:
        payload = body
    elif size_bytes is not None:
        payload = b"x" * size_bytes
    else:
        payload = _make_test_image_bytes(format_by_mime.get(mime_type, "JPEG"))
    s3_client.put_object(
        Bucket=bucket,
        Key=object_key,
        Body=payload,
        ContentType=mime_type,
    )
    return payload


def _attach_photo_via_api(
    client: TestClient,
    headers: dict[str, str],
    s3_client: StubS3Client,
    draft_id: str,
    *,
    mime_type: str = "image/jpeg",
    ext: str = ".jpg",
    payload: bytes | None = None,
) -> dict[str, Any]:
    object_key = f"evidences/{uuid4()}{ext}"
    seeded_bytes = _seed_evidence_in_s3(
        s3_client,
        object_key=object_key,
        mime_type=mime_type,
        body=payload,
    )
    resp = client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": object_key,
            "mime_type": mime_type,
            "file_size_bytes": len(seeded_bytes),
        },
    )
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


DEFAULT_ANIMAL_DESC = (
    "Perro mestizo mediano color café, con lesión visible en extremidad derecha."
)


def _create_draft_via_api(
    client: TestClient,
    headers: dict[str, str],
    category_id: int,
    *,
    address: str = "Calle Loa 450, Zona Central",
    description: str = "Perro atado sin agua ni sombra desde hace tres dias continuos.",
    animal_description: str = DEFAULT_ANIMAL_DESC,
    latitude: float | None = -19.0478,
    longitude: float | None = -65.2596,
    target_authority: str | None = "FISCALIA",
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "offense_category_id": category_id,
        "incident_date": _past_iso(),
        "incident_address": address,
        "latitude": latitude,
        "longitude": longitude,
        "animal_description": animal_description,
        "description": description,
    }
    if target_authority is not None:
        payload["target_authority"] = target_authority
    response = client.post(
        "/api/v1/complaints",
        headers=headers,
        json=payload,
    )
    assert response.status_code == 201, response.text
    return dict(response.json())


def test_list_categories_is_pure_read_only_and_seeded_idempotently() -> None:
    """GET /categories never writes to DB, and seed helper + migration 0008 are idempotent."""
    import importlib

    from alembic.operations import Operations
    from alembic.runtime.migration import MigrationContext

    fresh_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(fresh_engine)

    with Session(fresh_engine) as fresh_session:
        def override_session() -> Generator[Session, None, None]:
            yield fresh_session

        app.dependency_overrides[get_session] = override_session
        try:
            with TestClient(app) as client:
                # Empty table stays empty on GET /categories (no anonymous write amplification).
                empty_resp = client.get("/api/v1/complaints/categories")
                assert empty_resp.status_code == 200
                assert empty_resp.json() == []
                assert fresh_session.exec(select(OffenseCategory)).all() == []

                # Alembic migration 0008 seeds all 10 categories cleanly inside transaction.
                migration_0008 = importlib.import_module(
                    "migrations.versions.0008_seed_offense_categories"
                )
                with fresh_engine.begin() as conn:
                    ctx = MigrationContext.configure(conn)
                    with Operations.context(ctx):
                        migration_0008.upgrade()

                # Running helper again is completely idempotent.
                complaints_service.ensure_offense_categories_seeded(fresh_session)

                first = client.get("/api/v1/complaints/categories")
                assert first.status_code == 200
                assert len(first.json()) == 10

                # Manual DB adjustments must not be silently overwritten on subsequent GETs.
                first_cat = fresh_session.exec(select(OffenseCategory)).first()
                assert first_cat is not None
                first_cat.legal_basis = "Texto ajustado manualmente"
                fresh_session.add(first_cat)
                fresh_session.commit()

                after_edit = client.get("/api/v1/complaints/categories")
                assert after_edit.status_code == 200
                edited_row = next(item for item in after_edit.json() if item["id"] == first_cat.id)
                assert edited_row["legal_basis"] == "Texto ajustado manualmente"
        finally:
            app.dependency_overrides.clear()


def test_categories_seeded_idempotently_and_filterable(
    api_client: TestClient,
    db_session: Session,
) -> None:
    """Catalog returns 10 statutory categories (5 MALTRATO, 5 BIOCIDIO) without duplicates."""
    first = api_client.get("/api/v1/complaints/categories")
    assert first.status_code == 200
    all_categories = first.json()
    assert len(all_categories) == 10

    complaints_service.ensure_offense_categories_seeded(db_session)
    second = api_client.get("/api/v1/complaints/categories")
    assert second.status_code == 200
    assert len(second.json()) == 10

    maltrato = api_client.get(
        "/api/v1/complaints/categories",
        params={"main_type": "MALTRATO"},
    )
    biocidio = api_client.get(
        "/api/v1/complaints/categories",
        params={"main_type": "BIOCIDIO"},
    )
    assert maltrato.status_code == 200
    assert biocidio.status_code == 200
    assert len(maltrato.json()) == 5
    assert len(biocidio.json()) == 5
    maltrato_names = {item["subtype_name"] for item in maltrato.json()}
    assert maltrato_names == {
        "Maltrato físico",
        "Maltrato psicológico",
        "Maltrato por negligencia",
        "Explotación animal",
        "Maltrato por confinamiento",
    }
    assert all("350 bis" in item["legal_basis"] for item in maltrato.json())
    assert all("350 ter" in item["legal_basis"] for item in biocidio.json())


def test_draft_crud_validation_and_ownership_isolation(
    api_client: TestClient,
    db_session: Session,
) -> None:
    """Draft lifecycle enforces auth, coordinate pairing, non-future dates, and ownership."""
    unauth = api_client.get("/api/v1/complaints/me")
    assert unauth.status_code == 401

    categories = api_client.get("/api/v1/complaints/categories").json()
    category_id = categories[0]["id"]

    owner = _create_user(db_session, email="owner@example.com")
    other = _create_user(db_session, email="other@example.com")
    owner_headers = _auth_headers(owner)
    other_headers = _auth_headers(other)

    half_coords = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Av. Jaime Mendoza 200",
            "latitude": -19.04,
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Relato valido de maltrato sin longitud emparejada.",
        },
    )
    assert half_coords.status_code == 422

    future_date = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": (
                datetime.now(timezone(timedelta(hours=-4))) + timedelta(days=2)
            ).date().isoformat(),
            "incident_address": "Av. Jaime Mendoza 200",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Relato valido con fecha futura rechazada.",
        },
    )
    assert future_date.status_code == 422

    html_xss = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Av. Jaime Mendoza 200",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Texto con <script>alert(1)</script> bloqueado.",
        },
    )
    assert html_xss.status_code == 422

    missing_animal = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Av. Jaime Mendoza 200",
            "description": "Relato valido sin descripcion del animal afectado.",
        },
    )
    assert missing_animal.status_code == 422

    short_animal = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Av. Jaime Mendoza 200",
            "animal_description": "Perro chico",
            "description": "Relato valido con descripcion del animal demasiado corta.",
        },
    )
    assert short_animal.status_code == 422

    missing_cat = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": 999999,
            "incident_date": _past_iso(),
            "incident_address": "Av. Jaime Mendoza 200",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Categoria inexistente debe responder 404.",
        },
    )
    assert missing_cat.status_code == 404

    draft = _create_draft_via_api(api_client, owner_headers, category_id)
    draft_id = draft["id"]
    assert draft["status"] == "BORRADOR"
    assert draft["is_immutable"] is False
    assert draft["tracking_code"] is None
    assert draft["offense_category"]["id"] == category_id
    assert draft["accused_parties"] == []
    assert "accused_name" not in draft
    assert "accused_address" not in draft
    assert "pdf_url" not in draft
    assert draft["pdf_object_key"] is None
    assert draft["animal_description"] == DEFAULT_ANIMAL_DESC

    legacy_post = api_client.post(
        "/api/v1/complaints",
        headers=owner_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Junín 120",
            "accused_name": "Sospechoso legacy",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Animal abandonado sin acceso a agua ni alimento.",
        },
    )
    assert legacy_post.status_code == 422

    null_animal_patch = api_client.patch(
        f"/api/v1/complaints/{draft['id']}",
        headers=owner_headers,
        json={"animal_description": None},
    )
    assert null_animal_patch.status_code == 422

    legacy_patch = api_client.patch(
        f"/api/v1/complaints/{draft['id']}",
        headers=owner_headers,
        json={"accused_address": "Calle Junín N.º 120"},
    )
    assert legacy_patch.status_code == 422

    updated_extra = api_client.patch(
        f"/api/v1/complaints/{draft['id']}",
        headers=owner_headers,
        json={
            "animal_description": "Perro mestizo mediano color café con collar azul",
        },
    )
    assert updated_extra.status_code == 200
    extra_json = updated_extra.json()
    assert extra_json["animal_description"] == "Perro mestizo mediano color café con collar azul"

    my_list = api_client.get("/api/v1/complaints/me", headers=owner_headers)
    assert my_list.status_code == 200
    listed_ids = [item["id"] for item in my_list.json()]
    assert draft_id in listed_ids

    assert (
        api_client.get(f"/api/v1/complaints/{draft_id}", headers=other_headers).status_code == 403
    )
    assert (
        api_client.patch(
            f"/api/v1/complaints/{draft_id}",
            headers=other_headers,
            json={"incident_address": "Intento ajeno"},
        ).status_code
        == 403
    )
    assert (
        api_client.delete(f"/api/v1/complaints/{draft_id}", headers=other_headers).status_code
        == 403
    )

    empty_patch = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=owner_headers,
        json={},
    )
    assert empty_patch.status_code == 422

    updated = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=owner_headers,
        json={
            "incident_address": "Calle Aniceto Arce 888",
            "latitude": None,
            "longitude": None,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["incident_address"] == "Calle Aniceto Arce 888"
    assert updated.json()["latitude"] is None
    assert updated.json()["longitude"] is None

    deleted = api_client.delete(f"/api/v1/complaints/{draft_id}", headers=owner_headers)
    assert deleted.status_code == 204
    assert (
        api_client.get(f"/api/v1/complaints/{draft_id}", headers=owner_headers).status_code == 404
    )


def test_evidence_validation_dedup_and_deletion(
    api_client: TestClient,
    db_session: Session,
    internal_s3: StubS3Client,
) -> None:
    """Evidence endpoint validates MIME, S3 existence, size parity, dedup, and cleanup."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    owner = _create_user(db_session, email="evidence@example.com")
    headers = _auth_headers(owner)
    draft = _create_draft_via_api(api_client, headers, category_id)
    draft_id = draft["id"]

    photo_key = f"evidences/{uuid4()}.jpg"
    ghost_evidence = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": photo_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": 4096,
        },
    )
    assert ghost_evidence.status_code == 422

    valid_jpeg_bytes = _seed_evidence_in_s3(
        internal_s3,
        object_key=photo_key,
        mime_type="image/jpeg",
    )

    bad_mime = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": photo_key,
            "mime_type": "text/plain",
            "file_size_bytes": 1024,
        },
    )
    assert bad_mime.status_code == 415

    oversized = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": photo_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": 50 * 1024 * 1024,
        },
    )
    assert oversized.status_code == 413

    mismatched_size = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": photo_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": 1234,
        },
    )
    assert mismatched_size.status_code == 422

    wrong_s3_mime_key = f"evidences/{uuid4()}.jpg"
    _seed_evidence_in_s3(
        internal_s3,
        object_key=wrong_s3_mime_key,
        mime_type="image/png",
        size_bytes=2048,
    )
    spoofed_mime = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": wrong_s3_mime_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": 2048,
        },
    )
    assert spoofed_mime.status_code == 422

    mismatched_type = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "VIDEO",
            "object_key": photo_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": 2048,
        },
    )
    assert mismatched_type.status_code == 422

    disallowed_doc = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "DOCUMENTO",
            "object_key": f"evidences/{uuid4()}.pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": 2048,
        },
    )
    assert disallowed_doc.status_code == 422

    mismatched_ext = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": f"evidences/{uuid4()}.png",
            "mime_type": "image/jpeg",
            "file_size_bytes": 2048,
        },
    )
    assert mismatched_ext.status_code == 422

    bad_prefix = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": f"complaints/{uuid4()}.jpg",
            "mime_type": "image/jpeg",
            "file_size_bytes": 2048,
        },
    )
    assert bad_prefix.status_code == 422

    fake_bytes_key = f"evidences/{uuid4()}.jpg"
    _seed_evidence_in_s3(
        internal_s3,
        object_key=fake_bytes_key,
        mime_type="image/jpeg",
        body=b"not-a-real-jpeg-binary",
    )
    fake_image = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": fake_bytes_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(b"not-a-real-jpeg-binary"),
        },
    )
    assert fake_image.status_code == 422

    disguised_png_key = f"evidences/{uuid4()}.jpg"
    disguised_png_bytes = _make_test_image_bytes("PNG")
    _seed_evidence_in_s3(
        internal_s3,
        object_key=disguised_png_key,
        mime_type="image/jpeg",
        body=disguised_png_bytes,
    )
    disguised_image = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": disguised_png_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(disguised_png_bytes),
        },
    )
    assert disguised_image.status_code == 422

    attached = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": photo_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(valid_jpeg_bytes),
        },
    )
    assert attached.status_code == 201
    evidence_id = attached.json()["id"]

    duplicate = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": photo_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(valid_jpeg_bytes),
        },
    )
    assert duplicate.status_code == 409

    removed = api_client.delete(
        f"/api/v1/complaints/{draft_id}/evidences/{evidence_id}",
        headers=headers,
    )
    assert removed.status_code == 204
    assert db_session.exec(select(ComplaintEvidence)).all() == []
    assert ("sos-evidences", photo_key) in internal_s3.deleted_keys

    orphan_key = f"evidences/{uuid4()}.webp"
    valid_webp_bytes = _seed_evidence_in_s3(
        internal_s3,
        object_key=orphan_key,
        mime_type="image/webp",
    )
    attached_for_draft_del = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": orphan_key,
            "mime_type": "image/webp",
            "file_size_bytes": len(valid_webp_bytes),
        },
    )
    assert attached_for_draft_del.status_code == 201
    normalized_orphan_key = attached_for_draft_del.json()["object_key"]

    _attach_photo_via_api(
        api_client, headers, internal_s3, draft_id, mime_type="image/png", ext=".png"
    )
    _attach_photo_via_api(
        api_client, headers, internal_s3, draft_id, mime_type="image/jpeg", ext=".jpg"
    )

    fourth_key = f"evidences/{uuid4()}.jpg"
    fourth_bytes = _seed_evidence_in_s3(
        internal_s3,
        object_key=fourth_key,
        mime_type="image/jpeg",
    )
    fourth_denied = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": fourth_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(fourth_bytes),
        },
    )
    assert fourth_denied.status_code == 409

    assert api_client.delete(f"/api/v1/complaints/{draft_id}", headers=headers).status_code == 204
    assert ("sos-evidences", normalized_orphan_key) in internal_s3.deleted_keys


def test_submit_requires_complete_profile_then_locks_immutability_and_generates_pdf(
    api_client: TestClient,
    db_session: Session,
    public_s3: StubS3Client,
    internal_s3: StubS3Client,
) -> None:
    """Allow 0-3 photos, require profile (without phone) and target_authority, and freeze draft."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[8]["id"]
    incomplete_user = _create_user(
        db_session,
        email="incomplete@example.com",
        ci_number="8899001 CH",
        phone=None,
        address=None,
    )
    headers = _auth_headers(incomplete_user)
    draft = _create_draft_via_api(
        api_client,
        headers,
        category_id,
        target_authority=None,
    )
    draft_id = draft["id"]

    png_bytes = _make_test_image_bytes("PNG", size=(2000, 1000), mode="RGBA")
    attached_photo = _attach_photo_via_api(
        api_client,
        headers,
        internal_s3,
        draft_id,
        mime_type="image/png",
        ext=".png",
        payload=png_bytes,
    )
    assert attached_photo["mime_type"] == "image/jpeg"
    assert attached_photo["object_key"].endswith(".jpg")
    evidence_id = attached_photo["id"]

    preview = api_client.get(f"/api/v1/complaints/{draft_id}/preview", headers=headers)
    assert preview.status_code == 200
    preview_data = preview.json()
    assert preview_data["title"] == "DOCUMENTO DE DENUNCIA"
    assert "Documento de Denuncia" in preview_data["html_preview"]
    assert "I. RELACIÓN FÁCTICA" in preview_data["html_preview"]
    assert "II. ANIMAL(ES) AFECTADO(S)" in preview_data["html_preview"]
    assert "V. PETITORIO" in preview_data["html_preview"]
    assert "ANEXO FOTOGRÁFICO" in preview_data["html_preview"]
    assert "data:image/" not in preview_data["html_preview"]
    expected_preview_url = (
        f"http://localhost:9000/sos-evidences/{attached_photo['object_key']}?expires=180"
    )
    assert expected_preview_url in preview_data["html_preview"]
    assert public_s3.presigned_calls[-1]["ClientMethod"] == "get_object"
    assert public_s3.presigned_calls[-1]["Params"]["Bucket"] == "sos-evidences"
    assert "memorial" not in preview_data["html_preview"].lower()
    assert "pofoma" not in preview_data["html_preview"].lower()
    assert "imagen de geolocalización" not in preview_data["html_preview"].lower()
    assert "Teléfono de contacto" not in preview_data["html_preview"]
    assert "SOS-000" not in preview_data["html_preview"]

    pdf_before_submit = api_client.get(f"/api/v1/complaints/{draft_id}/pdf", headers=headers)
    assert pdf_before_submit.status_code == 409

    blocked_submit = api_client.post(f"/api/v1/complaints/{draft_id}/submit", headers=headers)
    assert blocked_submit.status_code == 400
    assert "address" in blocked_submit.json()["detail"]
    assert "phone" not in blocked_submit.json()["detail"]

    profile_patch = api_client.patch(
        "/api/v1/auth/me/profile",
        headers=headers,
        json={
            "full_name": "Ciudadano Denunciante Completo",
            "ci_number": "8899001 CH",
            "address": "Calle Dalence 77, Sucre",
        },
    )
    assert profile_patch.status_code == 200

    blocked_without_authority = api_client.post(
        f"/api/v1/complaints/{draft_id}/submit",
        headers=headers,
    )
    assert blocked_without_authority.status_code == 400
    assert "target authority" in blocked_without_authority.json()["detail"].lower()

    authority_patch = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={"target_authority": "FELCDA"},
    )
    assert authority_patch.status_code == 200
    assert authority_patch.json()["target_authority"] == "FELCDA"

    submitted = api_client.post(f"/api/v1/complaints/{draft_id}/submit", headers=headers)
    assert submitted.status_code == 200, submitted.text
    sub_data = submitted.json()
    year = datetime.now(timezone(timedelta(hours=-4))).year
    assert sub_data["status"] == "ENVIADA"
    assert sub_data["is_immutable"] is True
    assert sub_data["target_authority"] == "FELCDA"
    assert sub_data["tracking_code"] == f"SOS-000001-{year}"
    assert "pdf_url" not in sub_data
    assert sub_data["pdf_object_key"] == f"complaints/{draft_id}/SOS-000001-{year}.pdf"
    assert sub_data["submitted_at"] is not None

    draft_no_photos = _create_draft_via_api(api_client, headers, category_id)
    submitted_no_photos = api_client.post(
        f"/api/v1/complaints/{draft_no_photos['id']}/submit",
        headers=headers,
    )
    assert submitted_no_photos.status_code == 200
    assert submitted_no_photos.json()["status"] == "ENVIADA"
    assert submitted_no_photos.json()["evidences"] == []

    uploaded = internal_s3.uploaded_objects[("sos-documents", sub_data["pdf_object_key"])]
    assert uploaded["ContentType"] == "application/pdf"
    assert uploaded["Body"].startswith(b"%PDF-")

    assert (
        api_client.patch(
            f"/api/v1/complaints/{draft_id}",
            headers=headers,
            json={"incident_address": "Cambio bloqueado tras envio"},
        ).status_code
        == 409
    )
    assert api_client.delete(f"/api/v1/complaints/{draft_id}", headers=headers).status_code == 409
    assert (
        api_client.post(
            f"/api/v1/complaints/{draft_id}/evidences",
            headers=headers,
            json={
                "evidence_type": "FOTO",
                "object_key": f"evidences/{uuid4()}.jpg",
                "mime_type": "image/jpeg",
                "file_size_bytes": 1024,
            },
        ).status_code
        == 409
    )
    assert (
        api_client.delete(
            f"/api/v1/complaints/{draft_id}/evidences/{evidence_id}",
            headers=headers,
        ).status_code
        == 409
    )
    assert (
        api_client.post(f"/api/v1/complaints/{draft_id}/submit", headers=headers).status_code == 409
    )

    download = api_client.get(f"/api/v1/complaints/{draft_id}/pdf", headers=headers)
    assert download.status_code == 200
    dl_data = download.json()
    assert dl_data["object_key"] == sub_data["pdf_object_key"]
    assert dl_data["expires_in_seconds"] == PRESIGNED_UPLOAD_EXPIRY_SECONDS
    assert public_s3.presigned_calls[-1]["ClientMethod"] == "get_object"
    assert public_s3.presigned_calls[-1]["Params"]["Bucket"] == "sos-documents"
    assert public_s3.presigned_calls[-1]["ExpiresIn"] == 180

    other_citizen = _create_user(db_session, email="intruder@example.com")
    assert (
        api_client.get(
            f"/api/v1/complaints/{draft_id}/pdf",
            headers=_auth_headers(other_citizen),
        ).status_code
        == 403
    )


def test_admin_historical_registry_stats_and_removed_tracking_routes(
    api_client: TestClient,
    db_session: Session,
    internal_s3: StubS3Client,
) -> None:
    """Admin views historical complaints & stats; tracking and status transitions are removed."""
    categories = api_client.get("/api/v1/complaints/categories").json()
    maltrato_id = categories[0]["id"]
    biocidio_id = categories[8]["id"]

    citizen = _create_user(db_session, email="reporter@example.com")
    admin = _create_user(db_session, email="admin-panel@example.com", role=UserRole.ADMIN)
    citizen_headers = _auth_headers(citizen)
    admin_headers = _auth_headers(admin)

    draft_one = _create_draft_via_api(
        api_client,
        citizen_headers,
        maltrato_id,
        address="Av. Las Americas 210",
    )
    _attach_photo_via_api(api_client, citizen_headers, internal_s3, draft_one["id"])
    _attach_photo_via_api(api_client, citizen_headers, internal_s3, draft_one["id"])

    draft_two = _create_draft_via_api(
        api_client,
        citizen_headers,
        biocidio_id,
        address="Mercado 100%_Sector B",
        latitude=None,
        longitude=None,
    )
    _attach_photo_via_api(api_client, citizen_headers, internal_s3, draft_two["id"])

    draft_pending = _create_draft_via_api(api_client, citizen_headers, maltrato_id)
    _attach_photo_via_api(api_client, citizen_headers, internal_s3, draft_pending["id"])

    sub_one = api_client.post(
        f"/api/v1/complaints/{draft_one['id']}/submit",
        headers=citizen_headers,
    ).json()
    sub_two = api_client.post(
        f"/api/v1/complaints/{draft_two['id']}/submit",
        headers=citizen_headers,
    ).json()

    year = datetime.now(timezone(timedelta(hours=-4))).year
    assert sub_one["tracking_code"] == f"SOS-000001-{year}"
    assert sub_two["tracking_code"] == f"SOS-000002-{year}"

    assert api_client.get(f"/api/v1/complaints/track/{sub_one['tracking_code']}").status_code == 404
    assert (
        api_client.patch(
            f"/api/v1/complaints/{sub_one['id']}/status",
            headers=admin_headers,
            json={"status": "ENVIADA"},
        ).status_code
        in {404, 405}
    )

    assert api_client.get("/api/v1/complaints", headers=citizen_headers).status_code == 403
    assert api_client.get("/api/v1/complaints/stats", headers=citizen_headers).status_code == 403

    institutional_all = api_client.get("/api/v1/complaints", headers=admin_headers)
    assert institutional_all.status_code == 200
    returned_ids = {item["id"] for item in institutional_all.json()}
    assert returned_ids == {sub_one["id"], sub_two["id"]}
    assert draft_pending["id"] not in returned_ids

    filtered_bio = api_client.get(
        "/api/v1/complaints",
        headers=admin_headers,
        params={"main_type": "BIOCIDIO"},
    )
    assert filtered_bio.status_code == 200
    assert [item["id"] for item in filtered_bio.json()] == [sub_two["id"]]

    filtered_search = api_client.get(
        "/api/v1/complaints",
        headers=admin_headers,
        params={"search": "americas", "category_id": maltrato_id},
    )
    assert filtered_search.status_code == 200
    assert [item["id"] for item in filtered_search.json()] == [sub_one["id"]]

    # Wildcard characters '%' and '_' must match literally without acting as SQL wildcards.
    assert [
        item["id"]
        for item in api_client.get(
            "/api/v1/complaints",
            headers=admin_headers,
            params={"search": "_"},
        ).json()
    ] == [sub_two["id"]]
    assert [
        item["id"]
        for item in api_client.get(
            "/api/v1/complaints",
            headers=admin_headers,
            params={"search": "%"},
        ).json()
    ] == [sub_two["id"]]
    assert [
        item["id"]
        for item in api_client.get(
            "/api/v1/complaints",
            headers=admin_headers,
            params={"search": "100%_sector"},
        ).json()
    ] == [sub_two["id"]]
    assert (
        api_client.get(
            "/api/v1/complaints",
            headers=admin_headers,
            params={"search": "999%"},
        ).json()
        == []
    )
    assert (
        api_client.get(
            "/api/v1/complaints",
            headers=admin_headers,
            params={"search": "evil\x00query"},
        ).status_code
        == 422
    )

    stats_resp = api_client.get("/api/v1/complaints/stats", headers=admin_headers)
    assert stats_resp.status_code == 200
    stats = stats_resp.json()
    assert stats["total_submitted"] == 2
    assert stats["total_maltrato"] == 1
    assert stats["total_biocidio"] == 1
    assert stats["total_with_coordinates"] == 1
    assert stats["total_photos"] == 3
    assert {item["category_id"]: item["count"] for item in stats["by_category"]} == {
        maltrato_id: 1,
        biocidio_id: 1,
    }

    admin_pdf = api_client.get(
        f"/api/v1/complaints/{sub_one['id']}/pdf",
        headers=admin_headers,
    )
    assert admin_pdf.status_code == 200


def test_render_pdf_passes_restricted_url_fetcher_and_strict_staging_errors(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """WeasyPrint blocks SSRF URLs while embedding allowed base64 image data URIs."""
    complaints_service.ensure_offense_categories_seeded(db_session)
    category = db_session.exec(select(OffenseCategory)).first()
    assert category is not None
    assert category.id is not None

    user = _create_user(db_session, email="pdfrender@example.com")
    complaint = Complaint(
        user_id=user.id,
        offense_category_id=category.id,
        incident_date=(datetime.now(timezone(timedelta(hours=-4))) - timedelta(days=1)).date(),
        incident_address="Plaza 25 de Mayo 10",
        animal_description=DEFAULT_ANIMAL_DESC,
        description="Descripcion formal suficiente para generar el documento PDF.",
        target_authority=TargetAuthority.FELCDA,
        tracking_code="SOS-000001-2026",
        status=ComplaintStatus.ENVIADA,
        is_immutable=True,
        submitted_at=datetime.now(UTC),
    )
    db_session.add(complaint)
    db_session.commit()
    db_session.refresh(complaint)
    assert isinstance(complaint.id, UUID)
    assert category.main_type in {OffenseMainType.MALTRATO, OffenseMainType.BIOCIDIO}

    photo_key = f"evidences/{uuid4()}.png"
    png_bytes = b"\x89PNG\r\n\x1a\nfake-png-content"
    s3 = StubS3Client()
    _seed_evidence_in_s3(
        s3,
        object_key=photo_key,
        mime_type="image/png",
        body=png_bytes,
    )
    ev = ComplaintEvidence(
        complaint_id=complaint.id,
        evidence_type=EvidenceType.FOTO,
        object_key=photo_key,
        mime_type="image/png",
        file_size_bytes=len(png_bytes),
    )
    db_session.add(ev)
    db_session.commit()
    db_session.refresh(complaint)

    captured: dict[str, Any] = {}

    class FakeHTML:
        def __init__(self, *, string: str, url_fetcher: Any) -> None:
            captured["string"] = string
            captured["url_fetcher"] = url_fetcher

        def write_pdf(self) -> bytes:
            return b"%PDF-1.4\n%rendered\n%%EOF\n"

    monkeypatch.setitem(sys.modules, "weasyprint", SimpleNamespace(HTML=FakeHTML))
    rendered = complaints_service.render_complaint_pdf_bytes(
        session=db_session,
        complaint=complaint,
        owner=user,
        s3_client=s3,
    )
    assert rendered.startswith(b"%PDF-1.4")
    assert "Documento de Denuncia" in captured["string"]
    assert "ANEXO FOTOGRÁFICO" in captured["string"]
    assert "FELCDA" in captured["string"]
    assert "DENUNCIANTE" in captured["string"]
    assert "pofoma" not in captured["string"].lower()
    assert "Teléfono de contacto" not in captured["string"]
    assert "SOS-000001-2026" not in captured["string"]
    expected_b64 = base64.b64encode(png_bytes).decode("ascii")
    assert f"data:image/png;base64,{expected_b64}" in captured["string"]
    assert "memorial" not in captured["string"].lower()
    assert captured["url_fetcher"] is complaints_service._restricted_url_fetcher
    assert captured["url_fetcher"]._fail_on_errors is False
    assert "white-space: pre-wrap" in captured["string"]

    for blocked_url in (
        "https://attacker.example/ssrf.png",
        "file:///etc/passwd",
        "data:text/html,<script>alert(1)</script>",
        "data:image/svg+xml;base64,PHN2Zz4=",
    ):
        with pytest.raises(ValueError, match="disabled"):
            captured["url_fetcher"](blocked_url)

    fetcher_calls: list[dict[str, Any]] = []

    class FakeURLFetcher:
        def __init__(self, *, allowed_protocols: set[str], fail_on_errors: bool) -> None:
            self.allowed_protocols = allowed_protocols
            self.fail_on_errors = fail_on_errors

        def fetch(self, url: str) -> dict[str, Any]:
            fetcher_calls.append(
                {
                    "allowed_protocols": self.allowed_protocols,
                    "fail_on_errors": self.fail_on_errors,
                    "url": url,
                }
            )
            return {"mime_type": "image/png"}

    monkeypatch.setitem(
        sys.modules,
        "weasyprint.urls",
        SimpleNamespace(URLFetcher=FakeURLFetcher),
    )
    data_uri = f"data:image/png;base64,{base64.b64encode(png_bytes).decode('ascii')}"
    fetched = captured["url_fetcher"](data_uri)
    assert fetched == {"mime_type": "image/png"}
    assert fetcher_calls == [
        {
            "allowed_protocols": {"data"},
            "fail_on_errors": False,
            "url": data_uri,
        }
    ]

    class MissingLibHTML:
        def __init__(self, *, string: str, url_fetcher: Any) -> None:
            raise OSError("cannot load library 'libgobject-2.0-0'")

    monkeypatch.setitem(sys.modules, "weasyprint", SimpleNamespace(HTML=MissingLibHTML))
    fallback_pdf = complaints_service.render_complaint_pdf_bytes(
        session=db_session,
        complaint=complaint,
        owner=user,
        s3_client=s3,
    )
    assert fallback_pdf.startswith(b"%PDF-1.4")
    assert fallback_pdf.endswith(b"%%EOF\n")
    fallback_text = fallback_pdf.decode("latin-1", "replace")
    assert "350 bis" in fallback_text
    assert "ANEXO FOTOGRAFICO" in fallback_text
    assert "Descripcion formal suficiente para generar el documento PDF." in fallback_text

    class DiskFailureHTML:
        def __init__(self, *, string: str, url_fetcher: Any) -> None:
            raise PermissionError("unexpected permission failure")

    monkeypatch.setitem(sys.modules, "weasyprint", SimpleNamespace(HTML=DiskFailureHTML))
    with pytest.raises(HTTPException) as disk_exc:
        complaints_service.render_complaint_pdf_bytes(
            session=db_session,
            complaint=complaint,
            owner=user,
        )
    assert disk_exc.value.status_code == 500

    monkeypatch.setitem(sys.modules, "weasyprint", SimpleNamespace(HTML=MissingLibHTML))
    try:
        with monkeypatch.context() as scoped:
            scoped.setenv("ENVIRONMENT", "staging")
            scoped.setenv("SECRET_KEY", "staging-test-secret-key-with-32-plus-chars")
            get_settings.cache_clear()
            with pytest.raises(HTTPException) as exc_info:
                complaints_service.render_complaint_pdf_bytes(
                    session=db_session,
                    complaint=complaint,
                    owner=user,
                )
            assert exc_info.value.status_code == 500
    finally:
        get_settings.cache_clear()


def test_multiline_description_padding_rejected_and_lists_paginated(
    api_client: TestClient,
    db_session: Session,
    internal_s3: StubS3Client,
) -> None:
    """Reject whitespace/newline-padded short descriptions and paginate list endpoints."""
    categories = api_client.get("/api/v1/complaints/categories").json()
    category_id = categories[0]["id"]
    citizen = _create_user(db_session, email="pagination@example.com")
    admin = _create_user(db_session, email="admin-pag@example.com", role=UserRole.ADMIN)
    c_headers = _auth_headers(citizen)
    a_headers = _auth_headers(admin)

    padded_desc = api_client.post(
        "/api/v1/complaints",
        headers=c_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Junin 123, Sucre",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "a\n\n\n\n\n\n\n\nb",
        },
    )
    assert padded_desc.status_code == 422

    padded_animal = api_client.post(
        "/api/v1/complaints",
        headers=c_headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Junin 123, Sucre",
            "animal_description": "perro\n\n\n\n\n\n\n\n\n\n\ncafe",
            "description": (
                "Relato suficientemente largo para probar padding en animal_description."
            ),
        },
    )
    assert padded_animal.status_code == 422

    for idx in range(3):
        created = _create_draft_via_api(
            api_client,
            c_headers,
            category_id,
            address=f"Calle Paginacion {idx + 10}",
        )
        _attach_photo_via_api(api_client, c_headers, internal_s3, created["id"])
        submitted = api_client.post(f"/api/v1/complaints/{created['id']}/submit", headers=c_headers)
        assert submitted.status_code == 200

    page_me = api_client.get(
        "/api/v1/complaints/me",
        headers=c_headers,
        params={"limit": 2, "offset": 1},
    )
    assert page_me.status_code == 200
    assert len(page_me.json()) == 2

    page_admin = api_client.get(
        "/api/v1/complaints",
        headers=a_headers,
        params={"limit": 1, "offset": 2},
    )
    assert page_admin.status_code == 200
    assert len(page_admin.json()) == 1


def test_submit_resists_concurrent_race_conditions(
    tmp_path: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Concurrent double-submit and correlative code retry guarantee single immutable emission."""
    db_file = tmp_path / "race.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False, "timeout": 10},
    )
    SQLModel.metadata.create_all(engine)
    s3 = StubS3Client("http://storage:9000")

    class FakeHTML:
        def __init__(self, *, string: str, url_fetcher: Any) -> None:
            pass

        def write_pdf(self) -> bytes:
            return b"%PDF-1.4\n%ok\n%%EOF\n"

    monkeypatch.setitem(sys.modules, "weasyprint", SimpleNamespace(HTML=FakeHTML))

    with Session(engine) as session:
        complaints_service.ensure_offense_categories_seeded(session)
        cat = session.exec(select(OffenseCategory)).first()
        assert cat is not None and cat.id is not None
        cat_id = cat.id
        citizen = _create_user(session, email="race-citizen@example.com")
        draft = complaints_service.create_draft_complaint(
            session=session,
            current_user=citizen,
            payload=complaints_service.ComplaintCreateRequest(
                offense_category_id=cat_id,
                incident_date=(
                    datetime.now(timezone(timedelta(hours=-4))) - timedelta(days=1)
                ).date(),
                incident_address="Plaza 25 de Mayo 100",
                target_authority=TargetAuthority.FISCALIA,
                animal_description=DEFAULT_ANIMAL_DESC,
                description="Relato valido para prueba de concurrencia en envio y correlativo.",
            ),
        )
        draft_id = draft.id
        citizen_id = citizen.id
        photo_one = f"evidences/{uuid4()}.jpg"
        _seed_evidence_in_s3(s3, object_key=photo_one, mime_type="image/jpeg", body=b"jpg-one")
        session.add(
            ComplaintEvidence(
                complaint_id=draft_id,
                evidence_type=EvidenceType.FOTO,
                object_key=photo_one,
                mime_type="image/jpeg",
                file_size_bytes=7,
            )
        )
        session.commit()

    barrier = threading.Barrier(2)
    submit_outcomes: list[tuple[str, Any]] = []

    def worker_submit() -> None:
        with Session(engine) as session:
            owner = session.get(User, citizen_id)
            assert owner is not None
            barrier.wait(timeout=5)
            try:
                out = complaints_service.submit_complaint(
                    session=session,
                    current_user=owner,
                    complaint_id=draft_id,
                    s3_client=s3,
                )
                submit_outcomes.append(("OK", out.tracking_code))
            except HTTPException as exc:
                submit_outcomes.append(("ERR", exc.status_code))

    t1 = threading.Thread(target=worker_submit)
    t2 = threading.Thread(target=worker_submit)
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    assert sorted(submit_outcomes) == [
        ("ERR", 409),
        ("OK", f"SOS-000001-{datetime.now(timezone(timedelta(hours=-4))).year}"),
    ]
    expected_key = (
        f"complaints/{draft_id}/SOS-000001-{datetime.now(timezone(timedelta(hours=-4))).year}.pdf"
    )
    assert ("sos-documents", expected_key) in s3.uploaded_objects

    # Verify IntegrityError collision retry skips taken code without uploading orphan PDFs
    with Session(engine) as session:
        owner = session.get(User, citizen_id)
        assert owner is not None
        second_draft = complaints_service.create_draft_complaint(
            session=session,
            current_user=owner,
            payload=complaints_service.ComplaintCreateRequest(
                offense_category_id=cat_id,
                incident_date=(
                    datetime.now(timezone(timedelta(hours=-4))) - timedelta(days=1)
                ).date(),
                incident_address="Parque Bolivar 50",
                target_authority=TargetAuthority.FELCDA,
                animal_description=DEFAULT_ANIMAL_DESC,
                description=(
                    "Linea de relato extensa para probar paginacion fallback. " * 25
                ).strip(),
            ),
        )
        second_id = second_draft.id
        photo_two = f"evidences/{uuid4()}.png"
        _seed_evidence_in_s3(s3, object_key=photo_two, mime_type="image/png", body=b"png-two")
        session.add(
            ComplaintEvidence(
                complaint_id=second_id,
                evidence_type=EvidenceType.FOTO,
                object_key=photo_two,
                mime_type="image/png",
                file_size_bytes=7,
            )
        )
        session.commit()

    call_count = {"n": 0}
    orig_next_seq = complaints_service._next_tracking_sequence

    def stale_first_seq(*, session: Session, year: int) -> int:
        call_count["n"] += 1
        if call_count["n"] == 1:
            return 1  # Collides with SOS-000001 already committed
        return orig_next_seq(session=session, year=year)

    monkeypatch.setattr(complaints_service, "_next_tracking_sequence", stale_first_seq)
    s3_before = len(s3.uploaded_objects)
    with Session(engine) as session:
        owner = session.get(User, citizen_id)
        assert owner is not None
        retried = complaints_service.submit_complaint(
            session=session,
            current_user=owner,
            complaint_id=second_id,
            s3_client=s3,
        )
        year = datetime.now(timezone(timedelta(hours=-4))).year
        assert retried.tracking_code == f"SOS-000002-{year}"
        assert retried.pdf_object_key == f"complaints/{second_id}/SOS-000002-{year}.pdf"
    assert len(s3.uploaded_objects) == s3_before + 1
    orphan_pdf_key = f"complaints/{second_id}/SOS-000001-{year}.pdf"
    assert ("sos-documents", orphan_pdf_key) not in s3.uploaded_objects


def test_multiple_accused_parties_witnesses_and_exclusive_target_authority_preview(
    api_client: TestClient,
    db_session: Session,
) -> None:
    """Validate dynamic accused_parties, witnesses, and exclusive authority PDF rendering."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    citizen = _create_user(
        db_session,
        email="parties-witnesses@example.com",
        full_name="Ana Maria Perez Quispe",
        ci_number="7482910 CH",
        phone=None,
        address="Calle Destacamento 220, Sucre",
    )
    headers = _auth_headers(citizen)

    bad_accused = api_client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Loa 450, Zona Central",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Relato valido con denunciado invalido sin nombre.",
            "accused_parties": [{"first_name": "   ", "last_name": "Gomez"}],
        },
    )
    assert bad_accused.status_code == 422

    bad_witness = api_client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Loa 450, Zona Central",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Relato valido con testigo incompleto sin apellido.",
            "witnesses": [{"first_name": "Carlos", "last_name": ""}],
        },
    )
    assert bad_witness.status_code == 422

    draft_resp = api_client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Av. Jaime Mendoza 800, Sucre",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Agresion reiterada contra perro mestizo en patio comun.",
            "accused_parties": [
                {
                    "first_name": "Juan",
                    "last_name": "Mendoza",
                    "address": "Calle Junin 45",
                },
                {
                    "first_name": "Persona de polera roja",
                    "last_name": None,
                    "address": None,
                },
            ],
            "witnesses": [],
            "target_authority": "FISCALIA",
        },
    )
    assert draft_resp.status_code == 201, draft_resp.text
    draft = draft_resp.json()
    draft_id = draft["id"]
    assert len(draft["accused_parties"]) == 2
    assert "accused_name" not in draft
    assert "accused_address" not in draft
    assert draft["witnesses"] == []
    assert draft["target_authority"] == "FISCALIA"

    null_lists_patch = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={"witnesses": None},
    )
    assert null_lists_patch.status_code == 422

    witness_patch = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={
            "witnesses": [
                {"first_name": "Lucia", "last_name": "Vargas"},
                {"first_name": "Pedro", "last_name": "Rojas"},
            ],
        },
    )
    assert witness_patch.status_code == 200, witness_patch.text
    assert len(witness_patch.json()["witnesses"]) == 2

    fiscalia_preview = api_client.get(
        f"/api/v1/complaints/{draft_id}/preview",
        headers=headers,
    )
    assert fiscalia_preview.status_code == 200
    fiscalia_html = fiscalia_preview.json()["html_preview"]
    assert "SEÑOR FISCAL DE MATERIA DE TURNO DE LA CAPITAL" in fiscalia_html
    assert "7482910 - CH" in fiscalia_html
    assert "Calle Destacamento 220, Sucre" in fiscalia_html
    assert "FELCDA" not in fiscalia_html
    assert "POFOMA" not in fiscalia_html
    assert "Juan Mendoza" in fiscalia_html
    assert "Calle Junin 45" in fiscalia_html
    assert "Persona de polera roja" in fiscalia_html
    assert "Lucia Vargas" in fiscalia_html
    assert "Pedro Rojas" in fiscalia_html
    assert "Teléfono de contacto" not in fiscalia_html
    assert "DENUNCIANTE" in fiscalia_html

    switch_patch = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={"target_authority": "FELCDA"},
    )
    assert switch_patch.status_code == 200

    felcda_preview = api_client.get(
        f"/api/v1/complaints/{draft_id}/preview",
        headers=headers,
    )
    assert felcda_preview.status_code == 200
    felcda_html = felcda_preview.json()["html_preview"]
    assert (
        "SEÑOR COMANDANTE DE LA FUERZA ESPECIAL DE LUCHA CONTRA LOS DELITOS AMBIENTALES "
        "(FELCDA)" in felcda_html
    )
    assert "FISCAL DE MATERIA DE TURNO" not in felcda_html

    cleared_accused = api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={"accused_parties": [], "witnesses": []},
    )
    assert cleared_accused.status_code == 200
    assert cleared_accused.json()["accused_parties"] == []
    assert cleared_accused.json()["witnesses"] == []

    submitted = api_client.post(f"/api/v1/complaints/{draft_id}/submit", headers=headers)
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["target_authority"] == "FELCDA"

    assert (
        api_client.patch(
            f"/api/v1/complaints/{draft_id}",
            headers=headers,
            json={"target_authority": "FISCALIA"},
        ).status_code
        == 409
    )


def test_dynamic_otrosies_and_specific_legal_basis_per_modality(
    api_client: TestClient,
    db_session: Session,
    internal_s3: StubS3Client,
) -> None:
    """Verify dynamic Otrosí numbering (1..3), optional GPS text, and 10 distinct legal bases."""
    categories = api_client.get("/api/v1/complaints/categories").json()
    assert len(categories) == 10
    legal_bases = {item["legal_basis"] for item in categories}
    assert len(legal_bases) == 10
    assert all("pofoma" not in basis.lower() for basis in legal_bases)

    citizen = _create_user(
        db_session,
        email="otrosies-check@example.com",
        full_name="Carla Rojas",
        ci_number="6543210 CH",
        phone=None,
        address="Calle Bolivar 100, Sucre",
    )
    headers = _auth_headers(citizen)
    biocidio_consecuencia = next(
        item for item in categories if "consecuencia" in item["subtype_name"].lower()
    )

    draft = _create_draft_via_api(
        api_client,
        headers,
        biocidio_consecuencia["id"],
        latitude=None,
        longitude=None,
        target_authority="FISCALIA",
    )
    draft_id = draft["id"]

    # Case 1: 0 photos + 0 witnesses -> Affidavit is Otrosí 1 (Otrosí. -)
    p1 = api_client.get(f"/api/v1/complaints/{draft_id}/preview", headers=headers).json()[
        "html_preview"
    ]
    assert "Otrosí. -" in p1
    assert "Otrosí 1 (DECLARACIÓN JURADA DE VERACIDAD)" in p1
    assert "PRUEBA DOCUMENTAL Y MATERIAL" not in p1
    assert "TESTIGOS" not in p1
    assert "Coordenadas GPS de referencia" not in p1
    assert "Art. 350 bis, parágrafo III, y Art. 350 ter" in p1
    assert "Autor o autores por identificar" in p1

    # Case 2: 0 photos + 1 witness -> Witnesses Otrosí 1, Affidavit Otrosí 2
    api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={
            "witnesses": [{"first_name": "Mario", "last_name": "Diaz"}],
            "latitude": -19.045,
            "longitude": -65.255,
        },
    )
    p2 = api_client.get(f"/api/v1/complaints/{draft_id}/preview", headers=headers).json()[
        "html_preview"
    ]
    assert "Otrosíes. -" in p2
    assert "Otrosí 1 (TESTIGOS)" in p2
    assert "Mario Diaz, vecino(a) de esta ciudad y hábil por derecho." in p2
    assert "Otrosí 2 (DECLARACIÓN JURADA DE VERACIDAD)" in p2
    assert "PRUEBA DOCUMENTAL Y MATERIAL" not in p2
    assert "Latitud <strong>-19.045</strong>, Longitud" in p2

    # Case 3: 1 photo + 1 witness -> Evidence Otrosí 1, Witnesses Otrosí 2, Affidavit Otrosí 3
    ev = _attach_photo_via_api(api_client, headers, internal_s3, draft_id)
    p3 = api_client.get(f"/api/v1/complaints/{draft_id}/preview", headers=headers).json()[
        "html_preview"
    ]
    assert "Otrosí 1 (PRUEBA DOCUMENTAL Y MATERIAL)" in p3
    assert "Otrosí 2 (TESTIGOS)" in p3
    assert "Otrosí 3 (DECLARACIÓN JURADA DE VERACIDAD)" in p3
    assert "ANEXO FOTOGRÁFICO" in p3

    # Case 4: 1 photo + 0 witnesses -> Evidence Otrosí 1, Affidavit Otrosí 2
    api_client.patch(
        f"/api/v1/complaints/{draft_id}",
        headers=headers,
        json={"witnesses": []},
    )
    p4 = api_client.get(f"/api/v1/complaints/{draft_id}/preview", headers=headers).json()[
        "html_preview"
    ]
    assert "Otrosí 1 (PRUEBA DOCUMENTAL Y MATERIAL)" in p4
    assert "Otrosí 2 (DECLARACIÓN JURADA DE VERACIDAD)" in p4
    assert "TESTIGOS" not in p4
    assert ev["id"]  # keep lint clean


def test_incident_date_only_accepts_bolivia_today_during_early_morning_utc(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Accept date-only today in Bolivia time even when 05:00 BOT is 09:00 UTC."""
    from app.modules.complaints import schemas as complaints_schemas

    monkeypatch.setattr(
        complaints_schemas,
        "utc_now",
        lambda: datetime(2026, 12, 2, 9, 0, tzinfo=UTC),
    )
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    citizen = _create_user(
        db_session,
        email="bolivia-tz-date@example.com",
        ci_number="7482910-CH",
    )
    headers = _auth_headers(citizen)

    today_resp = api_client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "offense_category_id": category_id,
            "incident_date": "2026-12-02",
            "incident_address": "Calle Loa 100, Sucre",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Denuncia ingresada a las 05:00 AM hora Bolivia del mismo dia.",
            "target_authority": "FISCALIA",
        },
    )
    assert today_resp.status_code == 201, today_resp.text
    created = today_resp.json()
    assert created["incident_date"] == "2026-12-02"
    assert date.fromisoformat(created["incident_date"]) == date(2026, 12, 2)

    preview_resp = api_client.get(
        f"/api/v1/complaints/{created['id']}/preview",
        headers=headers,
    )
    assert preview_resp.status_code == 200
    assert "2 de diciembre de 2026" in preview_resp.json()["html_preview"]

    tomorrow_resp = api_client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "offense_category_id": category_id,
            "incident_date": "2026-12-03",
            "incident_address": "Calle Loa 100, Sucre",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Fecha futura respecto a Bolivia debe rechazarse.",
        },
    )
    assert tomorrow_resp.status_code == 422


def test_animal_description_is_mandatory_on_create_and_patch(
    api_client: TestClient,
    db_session: Session,
) -> None:
    """Require non-empty animal_description with at least 15 meaningful chars on create/patch."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    citizen = _create_user(db_session, email="animal-required@example.com")
    headers = _auth_headers(citizen)

    for bad_payload in (
        {
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Junin 320, Sucre",
            "description": "Relato valido omitiendo por completo animal_description.",
        },
        {
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Junin 320, Sucre",
            "animal_description": "     ",
            "description": "Relato valido con animal_description en blanco.",
        },
        {
            "offense_category_id": category_id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Junin 320, Sucre",
            "animal_description": "Perro   pequeno",
            "description": "Relato valido con menos de 15 caracteres utiles.",
        },
    ):
        resp = api_client.post("/api/v1/complaints", headers=headers, json=bad_payload)
        assert resp.status_code == 422

    draft = _create_draft_via_api(api_client, headers, category_id)
    for bad_patch in (
        {"animal_description": None},
        {"animal_description": "Gato   negro"},
    ):
        patch_resp = api_client.patch(
            f"/api/v1/complaints/{draft['id']}",
            headers=headers,
            json=bad_patch,
        )
        assert patch_resp.status_code == 422


def test_pending_evidence_promoted_to_durable_key_and_cleaned_up(
    api_client: TestClient,
    db_session: Session,
    internal_s3: StubS3Client,
) -> None:
    """Attaching a pending presigned upload promotes it out of evidences/pending/."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    owner = _create_user(db_session, email="pending-promote@example.com")
    headers = _auth_headers(owner)
    draft = _create_draft_via_api(api_client, headers, category_id)
    draft_id = draft["id"]

    photo_uuid = str(uuid4())
    pending_key = f"evidences/pending/{photo_uuid}.jpg"
    durable_key = f"evidences/{photo_uuid}.jpg"
    valid_pending_bytes = _make_test_image_bytes("JPEG")
    _seed_evidence_in_s3(
        internal_s3,
        object_key=pending_key,
        mime_type="image/jpeg",
        body=valid_pending_bytes,
    )

    attached = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": pending_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(valid_pending_bytes),
        },
    )
    assert attached.status_code == 201, attached.text
    assert attached.json()["object_key"] == durable_key
    assert ("sos-evidences", durable_key) in internal_s3.uploaded_objects
    assert ("sos-evidences", pending_key) not in internal_s3.uploaded_objects

    # Re-attaching the same pending/durable key must fail with 409 without deleting durable object.
    _seed_evidence_in_s3(
        internal_s3,
        object_key=pending_key,
        mime_type="image/jpeg",
        body=valid_pending_bytes,
    )
    duplicate = api_client.post(
        f"/api/v1/complaints/{draft_id}/evidences",
        headers=headers,
        json={
            "evidence_type": "FOTO",
            "object_key": pending_key,
            "mime_type": "image/jpeg",
            "file_size_bytes": len(valid_pending_bytes),
        },
    )
    assert duplicate.status_code == 409
    assert ("sos-evidences", durable_key) in internal_s3.uploaded_objects


def test_rate_limiting_on_complaint_preview_and_submit(
    api_client: TestClient,
    db_session: Session,
) -> None:
    """Preview and submit endpoints enforce per-user 429 rate limits."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    user_a = _create_user(db_session, email="complaint-limit-a@example.com")
    user_b = _create_user(db_session, email="complaint-limit-b@example.com")
    headers_a = _auth_headers(user_a)
    headers_b = _auth_headers(user_b)

    draft_a = _create_draft_via_api(api_client, headers_a, category_id)
    draft_b = _create_draft_via_api(api_client, headers_b, category_id)

    for _ in range(15):
        preview_ok = api_client.get(
            f"/api/v1/complaints/{draft_a['id']}/preview",
            headers=headers_a,
        )
        assert preview_ok.status_code == 200

    preview_limited = api_client.get(
        f"/api/v1/complaints/{draft_a['id']}/preview",
        headers=headers_a,
    )
    assert preview_limited.status_code == 429
    assert "detail" in preview_limited.json()

    # Creating another draft must not bypass the endpoint-scoped preview limit.
    draft_a2 = _create_draft_via_api(
        api_client,
        headers_a,
        category_id,
        address="Calle Bypass Check 99",
    )
    preview_bypass_blocked = api_client.get(
        f"/api/v1/complaints/{draft_a2['id']}/preview",
        headers=headers_a,
    )
    assert preview_bypass_blocked.status_code == 429

    # Different user keeps independent preview quota.
    preview_b = api_client.get(
        f"/api/v1/complaints/{draft_b['id']}/preview",
        headers=headers_b,
    )
    assert preview_b.status_code == 200

    for idx in range(10):
        sub_draft = _create_draft_via_api(
            api_client,
            headers_a,
            category_id,
            address=f"Calle Limite {idx + 100}",
        )
        submit_ok = api_client.post(
            f"/api/v1/complaints/{sub_draft['id']}/submit",
            headers=headers_a,
        )
        assert submit_ok.status_code == 200

    extra_draft = _create_draft_via_api(
        api_client,
        headers_a,
        category_id,
        address="Calle Limite Extra 200",
    )
    submit_limited = api_client.post(
        f"/api/v1/complaints/{extra_draft['id']}/submit",
        headers=headers_a,
    )
    assert submit_limited.status_code == 429
    assert "detail" in submit_limited.json()


def test_deprecated_offense_category_rejected_on_create_and_patch(
    api_client: TestClient,
    db_session: Session,
) -> None:
    """Deprecated categories cannot be selected on new/updated drafts but legacy reads work."""
    active_categories = api_client.get("/api/v1/complaints/categories").json()
    active_id = active_categories[0]["id"]

    deprecated_cat = OffenseCategory(
        main_type=OffenseMainType.MALTRATO,
        subtype_name="Abandono",
        legal_basis="Norma historica",
    )
    db_session.add(deprecated_cat)
    db_session.commit()
    db_session.refresh(deprecated_cat)
    assert deprecated_cat.id is not None

    citizen = _create_user(db_session, email="deprecated-cat@example.com")
    headers = _auth_headers(citizen)

    blocked_create = api_client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "offense_category_id": deprecated_cat.id,
            "incident_date": _past_iso(),
            "incident_address": "Calle Bolivar 100, Sucre",
            "animal_description": DEFAULT_ANIMAL_DESC,
            "description": "Intento de usar categoria obsoleta en creacion.",
        },
    )
    assert blocked_create.status_code == 422

    draft = _create_draft_via_api(api_client, headers, active_id)
    blocked_patch = api_client.patch(
        f"/api/v1/complaints/{draft['id']}",
        headers=headers,
        json={"offense_category_id": deprecated_cat.id},
    )
    assert blocked_patch.status_code == 422

    # Historical complaint referencing a deprecated category can still be read & previewed.
    legacy = Complaint(
        user_id=citizen.id,
        offense_category_id=deprecated_cat.id,
        incident_date=(datetime.now(timezone(timedelta(hours=-4))) - timedelta(days=2)).date(),
        incident_address="Calle Antigua 55",
        animal_description=DEFAULT_ANIMAL_DESC,
        description="Denuncia historica con categoria deprecada que sigue legible.",
        target_authority=TargetAuthority.FISCALIA,
    )
    db_session.add(legacy)
    db_session.commit()
    db_session.refresh(legacy)
    legacy_preview = api_client.get(
        f"/api/v1/complaints/{legacy.id}/preview",
        headers=headers,
    )
    assert legacy_preview.status_code == 200


def test_submit_tracking_code_uses_bolivia_local_year(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Tracking code year matches Bolivia UTC-4 date, not UTC midnight rollover."""
    category_id = api_client.get("/api/v1/complaints/categories").json()[0]["id"]
    citizen = _create_user(db_session, email="bolivia-newyear@example.com")
    headers = _auth_headers(citizen)
    draft = _create_draft_via_api(api_client, headers, category_id)

    # 2027-01-01 02:30 UTC == 2026-12-31 22:30 BOT (UTC-4)
    monkeypatch.setattr(
        complaints_service,
        "utc_now",
        lambda: datetime(2027, 1, 1, 2, 30, tzinfo=UTC),
    )
    submitted = api_client.post(
        f"/api/v1/complaints/{draft['id']}/submit",
        headers=headers,
    )
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["tracking_code"] == "SOS-000001-2026"


def test_migration_0009_unifies_accused_parties_and_renames_pdf_object_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Migration 0009 backfills legacy accused columns, renames pdf_url, and reverses cleanly."""
    import importlib
    import json

    from alembic.operations import Operations
    from alembic.runtime.migration import MigrationContext

    migration_0009 = importlib.import_module(
        "migrations.versions.0009_unify_accused_parties_and_pdf_object_key"
    )
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(
            sa.text(
                """
                CREATE TABLE complaints (
                    id TEXT PRIMARY KEY,
                    accused_name VARCHAR(200) NOT NULL DEFAULT 'Autor o autores',
                    accused_address VARCHAR(255),
                    accused_parties JSON NOT NULL DEFAULT '[]',
                    pdf_url VARCHAR(500)
                )
                """
            )
        )
        conn.execute(
            sa.text(
                """
                INSERT INTO complaints (
                    id, accused_name, accused_address, accused_parties, pdf_url
                )
                VALUES
                    (
                        'c1',
                        'Carlos Quispe',
                        'Av. Siles 10',
                        '[]',
                        'complaints/c1/SOS-000001-2026.pdf'
                    ),
                    ('c2', 'Autor o autores', NULL, '[]', NULL),
                    ('c3', 'Autor o autores', 'Calle Colon 9', '[]', NULL),
                    (
                        'c4',
                        'Viejo Nombre',
                        'Vieja Dir',
                        '[{"first_name": "Ana", "last_name": "Paz", "address": "Centro"}]',
                        NULL
                    )
                """
            )
        )

    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            monkeypatch.setattr(migration_0009, "op", Operations(ctx))
            migration_0009.upgrade()

    inspector = sa.inspect(engine)
    cols = {col["name"] for col in inspector.get_columns("complaints")}
    assert "pdf_object_key" in cols
    assert "pdf_url" not in cols
    assert "accused_name" not in cols
    assert "accused_address" not in cols

    with engine.connect() as conn:
        rows = {
            row.id: row
            for row in conn.execute(
                sa.text("SELECT id, accused_parties, pdf_object_key FROM complaints")
            )
        }
    c1_parties = json.loads(rows["c1"].accused_parties)
    assert c1_parties == [
        {"first_name": "Carlos Quispe", "last_name": None, "address": "Av. Siles 10"}
    ]
    assert rows["c1"].pdf_object_key == "complaints/c1/SOS-000001-2026.pdf"
    assert json.loads(rows["c2"].accused_parties) == []
    assert json.loads(rows["c3"].accused_parties) == [
        {"first_name": "Autor o autores", "last_name": None, "address": "Calle Colon 9"}
    ]
    assert json.loads(rows["c4"].accused_parties) == [
        {"first_name": "Ana", "last_name": "Paz", "address": "Centro"}
    ]

    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            monkeypatch.setattr(migration_0009, "op", Operations(ctx))
            migration_0009.downgrade()

    cols_after = {col["name"] for col in sa.inspect(engine).get_columns("complaints")}
    assert {"pdf_url", "accused_name", "accused_address", "accused_parties"} <= cols_after
    assert "pdf_object_key" not in cols_after
    with engine.connect() as conn:
        restored = {
            row.id: row
            for row in conn.execute(
                sa.text("SELECT id, accused_name, accused_address, pdf_url FROM complaints")
            )
        }
    assert restored["c1"].accused_name == "Carlos Quispe"
    assert restored["c1"].accused_address == "Av. Siles 10"
    assert restored["c1"].pdf_url == "complaints/c1/SOS-000001-2026.pdf"
    assert restored["c2"].accused_name == "Autor o autores"
    assert restored["c4"].accused_name == "Ana Paz"
    assert restored["c4"].accused_address == "Centro"
