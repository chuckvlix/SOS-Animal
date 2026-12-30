import io
from collections.abc import Generator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated
from uuid import uuid4

import jwt as pyjwt
import pytest
import sqlalchemy as sa
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from jinja2 import Environment, FileSystemLoader, select_autoescape
from PIL import Image
from pydantic import ValidationError
from sqlmodel import Session, SQLModel, create_engine, select
from sqlmodel.pool import StaticPool
from starlette.requests import Request

from app.core.config import Settings, get_settings
from app.core.database import get_session
from app.core.dependencies import require_role
from app.core.rate_limit import get_user_or_ip_key
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.core.storage import (
    ALLOWED_EVIDENCE_MIME_TYPES,
    PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    UploadValidationError,
    build_object_key,
    create_s3_client,
    generate_presigned_upload,
    resolve_attached_evidence_key,
    validate_upload_metadata,
)
from app.modules.auth.models import User, UserRole
from app.modules.complaints.models import (
    Complaint,
    ComplaintEvidence,
    EvidenceType,
    OffenseCategory,
    OffenseMainType,
)


class FakeS3Client:
    """In-memory S3 client stub verifying presigned URL generation calls."""

    def __init__(self) -> None:
        self.calls: list[dict[str, object]] = []

    def generate_presigned_url(
        self,
        ClientMethod: str,
        Params: dict[str, object],
        ExpiresIn: int,
    ) -> str:
        self.calls.append({"ClientMethod": ClientMethod, "Params": Params, "ExpiresIn": ExpiresIn})
        return f"https://minio.local/{Params['Bucket']}/{Params['Key']}?expires={ExpiresIn}"


def test_password_hashing_and_verification() -> None:
    """Verify Argon2 password hashing produces verifiable non-plaintext digests."""
    plain = "SucreAnimal2026!"
    hashed = hash_password(plain)
    assert hashed != plain
    assert hashed.startswith("$argon2")
    assert verify_password(plain, hashed) is True
    assert verify_password("wrong-password", hashed) is False


def test_jwt_token_creation_and_expiration() -> None:
    """Ensure JWT tokens encode subject/role and reject expired tokens."""
    token = create_access_token(subject="user-123", role=UserRole.CIUDADANO)
    payload = decode_access_token(token)
    assert payload.sub == "user-123"
    assert payload.role == UserRole.CIUDADANO

    expired_token = create_access_token(
        subject="user-123",
        role=UserRole.CIUDADANO,
        expires_delta=timedelta(seconds=-5),
    )
    with pytest.raises(ValueError):
        decode_access_token(expired_token)


def test_require_role_rbac_enforcement() -> None:
    """Ensure require_role blocks unauthorized roles with 403 and allows permitted roles."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    citizen = User(
        full_name="Ciudadano Prueba",
        email="ciudadano@example.com",
        password_hash=hash_password("secret123"),
        role=UserRole.CIUDADANO,
    )
    admin = User(
        full_name="Administrador Universidad",
        email="admin@example.com",
        password_hash=hash_password("secret123"),
        role=UserRole.ADMIN,
    )

    with Session(engine) as session:
        session.add(citizen)
        session.add(admin)
        session.commit()
        session.refresh(citizen)
        session.refresh(admin)
        citizen_id = str(citizen.id)
        admin_id = str(admin.id)

    test_app = FastAPI()

    def override_get_session() -> Generator[Session, None, None]:
        with Session(engine) as session:
            yield session

    test_app.dependency_overrides[get_session] = override_get_session

    @test_app.get("/protected")
    def protected_route(
        user: Annotated[User, Depends(require_role([UserRole.ADMIN]))],
    ) -> dict[str, str]:
        return {"role": user.role}

    client = TestClient(test_app)

    unauthenticated = client.get("/protected")
    assert unauthenticated.status_code == 401

    citizen_token = create_access_token(subject=citizen_id, role=UserRole.CIUDADANO)
    forbidden = client.get(
        "/protected",
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert forbidden.status_code == 403

    admin_token = create_access_token(subject=admin_id, role=UserRole.ADMIN)
    allowed = client.get(
        "/protected",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert allowed.status_code == 200
    assert allowed.json() == {"role": "admin"}


@pytest.mark.parametrize("mime_type", sorted(ALLOWED_EVIDENCE_MIME_TYPES))
def test_presigned_upload_allows_whitelisted_mime_types(mime_type: str) -> None:
    """Verify presigned upload accepts whitelisted MIME types and enforces 180s expiry."""
    stub = FakeS3Client()
    result = generate_presigned_upload(
        mime_type=mime_type,
        file_size_bytes=1024,
        client=stub,
    )
    assert result.expires_in_seconds == PRESIGNED_UPLOAD_EXPIRY_SECONDS
    assert result.expires_in_seconds == 180
    assert result.object_key.startswith("evidences/")
    assert stub.calls[0]["ExpiresIn"] == 180
    assert stub.calls[0]["ClientMethod"] == "put_object"
    assert stub.calls[0]["Params"]["ContentLength"] == 1024  # type: ignore[index]


def test_presigned_upload_rejects_disallowed_mime_and_invalid_sizes() -> None:
    """Verify disallowed MIME types and out-of-bounds sizes raise UploadValidationError."""
    stub = FakeS3Client()

    with pytest.raises(UploadValidationError) as mime_exc:
        generate_presigned_upload(mime_type="text/html", file_size_bytes=500, client=stub)
    assert mime_exc.value.status_code == 415

    with pytest.raises(UploadValidationError) as video_exc:
        generate_presigned_upload(mime_type="video/mp4", file_size_bytes=500, client=stub)
    assert video_exc.value.status_code == 415

    with pytest.raises(UploadValidationError) as empty_exc:
        generate_presigned_upload(mime_type="image/jpeg", file_size_bytes=0, client=stub)
    assert empty_exc.value.status_code == 400

    with pytest.raises(UploadValidationError) as bool_exc:
        generate_presigned_upload(mime_type="image/jpeg", file_size_bytes=True, client=stub)
    assert bool_exc.value.status_code == 400

    max_bytes = Settings().MAX_UPLOAD_SIZE_BYTES
    assert max_bytes == 5 * 1024 * 1024

    at_limit = generate_presigned_upload(
        mime_type="image/jpeg",
        file_size_bytes=max_bytes,
        client=stub,
    )
    assert at_limit.object_key.startswith("evidences/")

    with pytest.raises(UploadValidationError) as large_exc:
        generate_presigned_upload(
            mime_type="image/jpeg",
            file_size_bytes=max_bytes + 1,
            client=stub,
        )
    assert large_exc.value.status_code == 413


def test_storage_prefix_sanitization_and_runtime_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify prefix traversal rejection and dynamic runtime limit evaluation."""
    with pytest.raises(UploadValidationError):
        build_object_key("", "image/jpeg")
    with pytest.raises(UploadValidationError):
        build_object_key("../secrets", "image/jpeg")
    with pytest.raises(UploadValidationError) as mime_exc:
        build_object_key("evidences", "image/svg+xml")
    assert mime_exc.value.status_code == 415

    with monkeypatch.context() as mp:
        mp.setenv("MAX_UPLOAD_SIZE_BYTES", "100")
        get_settings.cache_clear()
        with pytest.raises(UploadValidationError) as limit_exc:
            validate_upload_metadata("image/jpeg", 500)
        assert limit_exc.value.status_code == 413
    get_settings.cache_clear()

    https_client = create_s3_client("https://minio.example.com")
    assert https_client._endpoint.host.startswith("https://")  # type: ignore[attr-defined]


def test_settings_rejects_insecure_production_secret_key() -> None:
    """Ensure staging/production reject default/weak keys and all envs reject blank SECRET_KEY."""
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="development", SECRET_KEY="")

    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="development", SECRET_KEY="   ")

    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production")

    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="staging", SECRET_KEY="short-key")

    valid_prod = Settings(
        ENVIRONMENT="production",
        SECRET_KEY="a-very-strong-production-secret-key-over-32-chars",
    )
    assert valid_prod.ENVIRONMENT == "production"


def test_security_hardening_edge_cases() -> None:
    """Verify malformed hashes, empty passwords, and invalid JWT claims are safely rejected."""
    assert verify_password("secret", "not-a-valid-hash") is False
    assert verify_password("secret", "") is False

    with pytest.raises(ValueError):
        hash_password("")

    settings_obj = get_settings()
    empty_sub_token = create_access_token(subject="", role=UserRole.CIUDADANO)
    with pytest.raises(ValueError):
        decode_access_token(empty_sub_token)

    bogus_role_token = pyjwt.encode(
        {
            "sub": str(uuid4()),
            "role": "super_root",
            "exp": datetime.now(UTC) + timedelta(minutes=5),
        },
        settings_obj.SECRET_KEY,
        algorithm=settings_obj.JWT_ALGORITHM,
    )
    with pytest.raises(ValueError):
        decode_access_token(bogus_role_token)

    bool_exp_token = pyjwt.encode(
        {"sub": str(uuid4()), "role": "admin", "exp": True},
        settings_obj.SECRET_KEY,
        algorithm=settings_obj.JWT_ALGORITHM,
    )
    with pytest.raises(ValueError):
        decode_access_token(bool_exp_token)

    with pytest.raises(ValueError):
        require_role([])
    with pytest.raises(ValueError):
        require_role(["invalid_role"])


def test_complaint_cascade_delete_removes_evidences() -> None:
    """Verify deleting a draft complaint cascades cleanly to ComplaintEvidence rows."""
    engine = create_engine("sqlite://")

    @sa.event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection: object, _record: object) -> None:
        cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    SQLModel.metadata.create_all(engine)

    with Session(engine) as session:
        user = User(
            full_name="Denunciante Prueba",
            email="denunciante@example.com",
            password_hash=hash_password("secret123"),
        )
        category = OffenseCategory(
            main_type=OffenseMainType.MALTRATO,
            subtype_name="Maltrato físico",
            legal_basis="Art. 350 bis C.P.",
        )
        session.add(user)
        session.add(category)
        session.commit()
        session.refresh(user)
        session.refresh(category)
        assert category.id is not None

        complaint = Complaint(
            user_id=user.id,
            offense_category_id=category.id,
            incident_date=date.today(),
            incident_address="Sucre",
            description="Prueba de cascada",
        )
        session.add(complaint)
        session.commit()
        session.refresh(complaint)

        evidence = ComplaintEvidence(
            complaint_id=complaint.id,
            evidence_type=EvidenceType.FOTO,
            object_key="evidences/cascade-test.jpg",
            mime_type="image/jpeg",
            file_size_bytes=1024,
        )
        session.add(evidence)
        session.commit()

        session.delete(complaint)
        session.commit()

        remaining = session.exec(select(ComplaintEvidence)).all()
        assert remaining == []


def test_complaint_pdf_template_uses_correct_legal_terminology() -> None:
    """Ensure PDF template uses 'Documento de Denuncia', escapes HTML, and omits 'Memorial'."""
    templates_dir = Path(__file__).resolve().parents[1] / "app" / "templates"
    content = (templates_dir / "complaint_pdf.html").read_text(encoding="utf-8")
    assert "documento de denuncia" in content.lower()
    assert "memorial" not in content.lower()

    env = Environment(
        loader=FileSystemLoader(str(templates_dir)),
        autoescape=select_autoescape(["html", "xml"]),
    )
    rendered = env.get_template("complaint_pdf.html").render(
        authority_header="SEÑOR FISCAL DE MATERIA DE TURNO DE LA CAPITAL",
        offense_crime_label="TRATOS CRUELES",
        penal_article_label="Art. 350 bis",
        otrosies_heading="Otrosí. -",
        full_name="María Pérez",
        ci_display="1234567 - CH",
        address="Calle Bolívar N.º 123",
        main_type="MALTRATO",
        subtype_name="Maltrato físico",
        legal_basis="Art. 350 bis C.P.",
        legal_basis_paragraphs=["Art. 350 bis C.P."],
        incident_date_long="13 de noviembre de 2026",
        incident_address="Plaza 25 de Mayo",
        latitude=-19.0478,
        longitude=-65.2596,
        accused_parties=[],
        accused_petitorio_text="autor o autores por identificar",
        animal_description="Perro mestizo mediano color café, herido en la pata.",
        otrosies=[
            {
                "number": 1,
                "kind": "AFFIDAVIT",
                "title": "DECLARACIÓN JURADA DE VERACIDAD",
            }
        ],
        document_date_long="13 de noviembre de 2026",
        description='<img src="file:///etc/passwd">',
        evidences=[],
        photo_annex=[],
    )
    assert "-19.0478" in rendered
    assert "-65.2596" in rendered
    assert "DENUNCIANTE" in rendered
    assert '<img src="file:///etc/passwd">' not in rendered
    assert "&lt;img src=&#34;file:///etc/passwd&#34;&gt;" in rendered


def test_pending_evidence_key_resolution_and_rate_limit_helpers() -> None:
    """Verify pending key normalization and JWT rate-limit key scoping."""
    assert (
        resolve_attached_evidence_key("evidences/pending/1234.jpg")
        == "evidences/1234.jpg"
    )
    assert (
        resolve_attached_evidence_key("evidences/pending/1234.png", target_extension=".jpg")
        == "evidences/1234.jpg"
    )
    assert resolve_attached_evidence_key("evidences/1234.jpg") == "evidences/1234.jpg"

    with pytest.raises(ValidationError):
        Settings(RATE_LIMIT_STORAGE_URI="   ")

    user_id = str(uuid4())
    valid_token = create_access_token(subject=user_id, role=UserRole.CIUDADANO)
    auth_req = Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/storage/presigned-upload",
            "headers": [(b"authorization", f"Bearer {valid_token}".encode("ascii"))],
            "client": ("10.0.0.5", 12345),
        }
    )
    assert get_user_or_ip_key(auth_req) == f"user:{user_id}"

    bad_auth_req = Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/storage/presigned-upload",
            "headers": [(b"authorization", b"Bearer invalid.jwt.token")],
            "client": ("10.0.0.5", 12345),
        }
    )
    assert get_user_or_ip_key(bad_auth_req) == "ip:10.0.0.5"


def test_validate_and_normalize_evidence_image_sanitizes_and_rejects_invalid(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Pillow validator verifies real format, strips EXIF, resizes, and blocks bombs."""
    from app.core import storage as storage_module
    from app.core.storage import validate_and_normalize_evidence_image

    for bad_payload in (b"<html><script>alert(1)</script></html>", b"\xff\xd8\xff\xe0truncated"):
        with pytest.raises(UploadValidationError) as exc_info:
            validate_and_normalize_evidence_image(
                raw_bytes=bad_payload,
                expected_mime_type="image/jpeg",
            )
        assert exc_info.value.status_code == 422

    png_buf = io.BytesIO()
    Image.new("RGBA", (2400, 1200), (200, 50, 50, 128)).save(png_buf, format="PNG")
    png_bytes = png_buf.getvalue()

    with pytest.raises(UploadValidationError) as mismatch_exc:
        validate_and_normalize_evidence_image(
            raw_bytes=png_bytes,
            expected_mime_type="image/jpeg",
        )
    assert mismatch_exc.value.status_code == 422

    normalized_png = validate_and_normalize_evidence_image(
        raw_bytes=png_bytes,
        expected_mime_type="image/png",
    )
    assert normalized_png.mime_type == "image/jpeg"
    assert normalized_png.extension == ".jpg"
    with Image.open(io.BytesIO(normalized_png.data)) as out_img:
        assert out_img.format == "JPEG"
        assert out_img.mode == "RGB"
        assert out_img.size == (1600, 800)

    exif_buf = io.BytesIO()
    src_jpeg = Image.new("RGB", (200, 100), (10, 120, 220))
    exif = Image.Exif()
    exif[0x0112] = 6  # Orientation: rotate 90 CW / 270 CCW
    exif[0x010F] = "SensitiveCameraMake"
    src_jpeg.save(exif_buf, format="JPEG", exif=exif.tobytes())

    normalized_jpeg = validate_and_normalize_evidence_image(
        raw_bytes=exif_buf.getvalue(),
        expected_mime_type="image/jpeg",
    )
    with Image.open(io.BytesIO(normalized_jpeg.data)) as out_exif_img:
        assert out_exif_img.format == "JPEG"
        assert out_exif_img.size == (100, 200)
        assert len(out_exif_img.getexif()) == 0

    monkeypatch.setattr(storage_module, "MAX_IMAGE_PIXELS", 100)
    small_buf = io.BytesIO()
    Image.new("RGB", (20, 20), (0, 0, 0)).save(small_buf, format="JPEG")
    with pytest.raises(UploadValidationError) as bomb_exc:
        validate_and_normalize_evidence_image(
            raw_bytes=small_buf.getvalue(),
            expected_mime_type="image/jpeg",
        )
    assert bomb_exc.value.status_code == 422


def test_minio_service_credentials_override_root_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Dedicated MinIO service credentials take precedence over root credentials."""
    default_settings = Settings()
    assert default_settings.minio_access_key == default_settings.MINIO_ROOT_USER
    assert default_settings.minio_secret_key == default_settings.MINIO_ROOT_PASSWORD

    with monkeypatch.context() as mp:
        mp.setenv("MINIO_ACCESS_KEY", "sos-api-service")
        mp.setenv("MINIO_SECRET_KEY", "super-scoped-service-secret")
        get_settings.cache_clear()
        scoped_settings = get_settings()
        assert scoped_settings.minio_access_key == "sos-api-service"
        assert scoped_settings.minio_secret_key == "super-scoped-service-secret"
        s3_client = create_s3_client("https://minio.example.com")
        creds = s3_client._get_credentials()  # type: ignore[attr-defined]
        assert creds.access_key == "sos-api-service"
        assert creds.secret_key == "super-scoped-service-secret"
    get_settings.cache_clear()


def test_migration_0002_postgresql_guards_constraint_drops(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Migration 0002 guards constraint drops in PostgreSQL SQL and round-trips on SQLite."""
    import importlib

    from alembic.operations import Operations
    from alembic.runtime.migration import MigrationContext

    migration_0001 = importlib.import_module("migrations.versions.0001_initial_schema")
    migration_0002 = importlib.import_module("migrations.versions.0002_university_scope_5tables")

    upgrade_buf = io.StringIO()
    pg_upgrade_ctx = MigrationContext.configure(
        url="postgresql+psycopg://",
        opts={"as_sql": True, "output_buffer": upgrade_buf},
    )
    with Operations.context(pg_upgrade_ctx):
        monkeypatch.setattr(migration_0002, "op", Operations(pg_upgrade_ctx))
        migration_0002.upgrade()
    upgrade_sql = upgrade_buf.getvalue()

    assert "ALTER TABLE users DROP CONSTRAINT IF EXISTS userrole" in upgrade_sql
    assert "ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaintstatus" in upgrade_sql
    assert "ALTER TABLE complaint_evidences DROP CONSTRAINT IF EXISTS evidencetype" in upgrade_sql
    assert (
        "ALTER TABLE users ADD CONSTRAINT userrole CHECK (role IN ('ciudadano', 'admin'))"
        in upgrade_sql
    )
    assert (
        "ALTER TABLE complaints ADD CONSTRAINT complaintstatus "
        "CHECK (status IN ('BORRADOR', 'ENVIADA'))" in upgrade_sql
    )
    assert (
        "ALTER TABLE complaint_evidences ADD CONSTRAINT evidencetype "
        "CHECK (evidence_type IN ('FOTO'))" in upgrade_sql
    )

    downgrade_buf = io.StringIO()
    pg_downgrade_ctx = MigrationContext.configure(
        url="postgresql+psycopg://",
        opts={"as_sql": True, "output_buffer": downgrade_buf},
    )
    with Operations.context(pg_downgrade_ctx):
        monkeypatch.setattr(migration_0002, "op", Operations(pg_downgrade_ctx))
        migration_0002.downgrade()
    downgrade_sql = downgrade_buf.getvalue()

    assert "ALTER TABLE complaint_evidences DROP CONSTRAINT IF EXISTS evidencetype" in downgrade_sql
    assert "ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaintstatus" in downgrade_sql
    assert "ALTER TABLE users DROP CONSTRAINT IF EXISTS userrole" in downgrade_sql
    assert "ADD CONSTRAINT" not in downgrade_sql

    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            monkeypatch.setattr(migration_0001, "op", Operations(ctx))
            migration_0001.upgrade()

        user_id = str(uuid4())
        complaint_id = str(uuid4())
        foto_id = str(uuid4())
        video_id = str(uuid4())
        now_iso = datetime.now(UTC).isoformat()

        conn.execute(
            sa.text(
                """
                INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at)
                VALUES (:id, 'Test User', 'test@example.com', 'hash', 'gestor_cemzoo', 1, :now)
                """
            ),
            {"id": user_id, "now": now_iso},
        )
        conn.execute(
            sa.text(
                """
                INSERT INTO offense_categories (id, main_type, subtype_name, legal_basis)
                VALUES (1, 'MALTRATO', 'Test subtype', 'Ley 700')
                """
            )
        )
        conn.execute(
            sa.text(
                """
                INSERT INTO complaints (
                    id, user_id, offense_category_id, incident_date, incident_address,
                    description, status, is_immutable, created_at
                )
                VALUES (
                    :id, :user_id, 1, :now, 'Calle 1',
                    'Test description', 'EN_ATENCION_CEMZOO', 0, :now
                )
                """
            ),
            {"id": complaint_id, "user_id": user_id, "now": now_iso},
        )
        conn.execute(
            sa.text(
                """
                INSERT INTO complaint_evidences (
                    id, complaint_id, evidence_type, object_key,
                    mime_type, file_size_bytes, created_at
                )
                VALUES
                    (:foto_id, :complaint_id, 'FOTO', 'evidences/f.jpg', 'image/jpeg', 123, :now),
                    (:video_id, :complaint_id, 'VIDEO', 'evidences/v.mp4', 'video/mp4', 456, :now)
                """
            ),
            {
                "foto_id": foto_id,
                "video_id": video_id,
                "complaint_id": complaint_id,
                "now": now_iso,
            },
        )

        with Operations.context(ctx):
            monkeypatch.setattr(migration_0002, "op", Operations(ctx))
            migration_0002.upgrade()

    inspector = sa.inspect(engine)
    tables_after_upgrade = set(inspector.get_table_names())
    assert "campaigns" not in tables_after_upgrade
    assert "legal_norms" not in tables_after_upgrade

    with engine.connect() as conn:
        role = conn.execute(sa.text("SELECT role FROM users")).scalar_one()
        status = conn.execute(sa.text("SELECT status FROM complaints")).scalar_one()
        evidence_types = conn.execute(
            sa.text("SELECT evidence_type FROM complaint_evidences")
        ).scalars().all()
    assert role == "ciudadano"
    assert status == "ENVIADA"
    assert evidence_types == ["FOTO"]

    with engine.begin() as conn:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            monkeypatch.setattr(migration_0002, "op", Operations(ctx))
            migration_0002.downgrade()

    tables_after_downgrade = set(sa.inspect(engine).get_table_names())
    assert "campaigns" in tables_after_downgrade
    assert "legal_norms" in tables_after_downgrade
