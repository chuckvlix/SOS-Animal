"""Unit and integration tests for the lost_pets module."""

import io
from collections.abc import Generator
from datetime import date, timedelta
from typing import Any
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, SQLModel, create_engine, select
from sqlmodel.pool import StaticPool

from app.core.database import get_session, utc_now
from app.core.security import create_access_token, hash_password
from app.core.storage import (
    PRESIGNED_LOST_PET_PHOTO_EXPIRY_SECONDS,
    get_internal_s3_client,
    get_s3_client,
)
from app.main import app
from app.modules.auth.models import User, UserRole
from app.modules.lost_pets import service as lost_pets_service
from app.modules.lost_pets.models import LostPet, LostPetSpecies, LostPetStatus
from app.modules.lost_pets.schemas import _BOLIVIA_TZ


class StubS3Client:
    """In-memory S3 client stub supporting presigned URLs, uploads, HEAD, GET, and deletes."""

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
        self.uploaded_objects[(Bucket, Key)] = {
            "Body": Body,
            "ContentType": ContentType,
        }
        return {"ETag": '"stub-etag"'}

    def head_object(self, *, Bucket: str, Key: str) -> dict[str, object]:
        entry = self.uploaded_objects.get((Bucket, Key))
        if entry is None:
            raise ClientError(
                {
                    "Error": {"Code": "NoSuchKey", "Message": "Not found"},
                    "ResponseMetadata": {"HTTPStatusCode": 404},
                },
                "HeadObject",
            )
        return {
            "ContentLength": len(entry["Body"]),
            "ContentType": entry["ContentType"],
        }

    def get_object(self, *, Bucket: str, Key: str) -> dict[str, object]:
        entry = self.uploaded_objects.get((Bucket, Key))
        if entry is None:
            raise ClientError(
                {
                    "Error": {"Code": "NoSuchKey", "Message": "Not found"},
                    "ResponseMetadata": {"HTTPStatusCode": 404},
                },
                "GetObject",
            )
        return {
            "Body": io.BytesIO(entry["Body"]),
            "ContentLength": len(entry["Body"]),
            "ContentType": entry["ContentType"],
        }

    def delete_object(self, *, Bucket: str, Key: str) -> dict[str, object]:
        self.deleted_keys.append((Bucket, Key))
        self.uploaded_objects.pop((Bucket, Key), None)
        return {}


def _make_jpeg_bytes_with_exif() -> bytes:
    image = Image.new("RGB", (64, 48), color=(91, 33, 182))
    exif = Image.Exif()
    exif[271] = "TestCamera"  # Make
    buf = io.BytesIO()
    image.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def _make_png_bytes() -> bytes:
    image = Image.new("RGBA", (64, 48), color=(13, 148, 136, 200))
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def _bolivia_today() -> date:
    return utc_now().astimezone(_BOLIVIA_TZ).date()


def _seed_pending_photo(
    s3_client: StubS3Client,
    *,
    data: bytes | None = None,
    mime_type: str = "image/jpeg",
    ext: str = ".jpg",
    bucket: str = "sos-evidences",
) -> tuple[str, str, int]:
    payload = data if data is not None else _make_jpeg_bytes_with_exif()
    object_key = f"evidences/pending/{uuid4()}{ext}"
    s3_client.put_object(Bucket=bucket, Key=object_key, Body=payload, ContentType=mime_type)
    return object_key, mime_type, len(payload)


def _auth_header(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), role=user.role)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def test_env() -> Generator[
    tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
    None,
    None,
]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    public_s3 = StubS3Client("https://public-minio.local")
    internal_s3 = StubS3Client("http://internal-minio:9000")

    with Session(engine) as session:
        owner = User(
            full_name="Ana Dueña",
            email="ana@example.com",
            password_hash=hash_password("StrongPass123!"),
            role=UserRole.CIUDADANO,
        )
        other = User(
            full_name="Luis Vecino",
            email="luis@example.com",
            password_hash=hash_password("StrongPass123!"),
            role=UserRole.CIUDADANO,
        )
        admin = User(
            full_name="Admin UPDS",
            email="admin@upds.edu.bo",
            password_hash=hash_password("StrongPass123!"),
            role=UserRole.ADMIN,
        )
        session.add(owner)
        session.add(other)
        session.add(admin)
        session.commit()
        session.refresh(owner)
        session.refresh(other)
        session.refresh(admin)

        def override_get_session() -> Generator[Session, None, None]:
            yield session

        app.dependency_overrides[get_session] = override_get_session
        app.dependency_overrides[get_s3_client] = lambda: public_s3
        app.dependency_overrides[get_internal_s3_client] = lambda: internal_s3

        try:
            with TestClient(app) as client:
                yield (
                    client,
                    session,
                    public_s3,
                    internal_s3,
                    {"owner": owner, "other": other, "admin": admin},
                )
        finally:
            app.dependency_overrides.clear()


def _create_report(
    client: TestClient,
    internal_s3: StubS3Client,
    user: User,
    *,
    species: str = "PERRO",
    name: str = "Toby",
    description: str = "Mestizo mediano color miel con collar azul y una mancha blanca secreta.",
    lost_date: date | None = None,
    lost_zone: str = "Parque Bolívar",
    contact_phone: str = "71234567",
    reward_amount: float | None = 500.0,
    latitude: float | None = -19.0478,
    longitude: float | None = -65.2596,
    photo_bytes: bytes | None = None,
    photo_mime: str = "image/jpeg",
    photo_ext: str = ".jpg",
) -> dict[str, Any]:
    key, mime, size = _seed_pending_photo(
        internal_s3,
        data=photo_bytes,
        mime_type=photo_mime,
        ext=photo_ext,
    )
    body: dict[str, Any] = {
        "species": species,
        "name": name,
        "description": description,
        "lost_date": (lost_date or _bolivia_today()).isoformat(),
        "lost_zone": lost_zone,
        "contact_phone": contact_phone,
        "photo_object_key": key,
        "photo_mime_type": mime,
        "photo_size_bytes": size,
    }
    if reward_amount is not None:
        body["reward_amount"] = reward_amount
    if latitude is not None and longitude is not None:
        body["latitude"] = latitude
        body["longitude"] = longitude

    res = client.post("/api/v1/lost-pets", json=body, headers=_auth_header(user))
    assert res.status_code == 201, res.text
    return res.json()


def test_create_lost_pet_strips_exif_and_moves_to_durable_prefix(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, session, public_s3, internal_s3, users = test_env
    pending_key, mime, size = _seed_pending_photo(
        internal_s3,
        data=_make_jpeg_bytes_with_exif(),
        mime_type="image/jpeg",
        ext=".jpg",
    )

    response = client.post(
        "/api/v1/lost-pets",
        json={
            "species": "PERRO",
            "name": "Rocky",
            "description": "Cachorro negro con patitas blancas y collar rojo.",
            "lost_date": _bolivia_today().isoformat(),
            "lost_zone": "Zona El Rollo",
            "contact_phone": "+591 71112233",
            "reward_amount": 350.5,
            "latitude": -19.035,
            "longitude": -65.258,
            "photo_object_key": pending_key,
            "photo_mime_type": mime,
            "photo_size_bytes": size,
        },
        headers=_auth_header(users["owner"]),
    )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["status"] == "EXTRAVIADA"
    assert data["reward_amount"] == 350.5
    assert data["photo_url"].startswith("https://public-minio.local/sos-evidences/lost-pets/")
    assert f"expires={PRESIGNED_LOST_PET_PHOTO_EXPIRY_SECONDS}" in data["photo_url"]

    # Pending key must be removed and durable object must have EXIF stripped.
    assert ("sos-evidences", pending_key) in internal_s3.deleted_keys
    stored_pet = session.exec(select(LostPet)).one()
    assert stored_pet.photo_object_key.startswith("lost-pets/")
    assert stored_pet.photo_mime_type == "image/jpeg"

    stored_obj = internal_s3.uploaded_objects[("sos-evidences", stored_pet.photo_object_key)]
    with Image.open(io.BytesIO(stored_obj["Body"])) as normalized_img:
        assert len(normalized_img.getexif()) == 0

    assert any(
        call["ClientMethod"] == "get_object"
        and call["ExpiresIn"] == PRESIGNED_LOST_PET_PHOTO_EXPIRY_SECONDS
        for call in public_s3.presigned_calls
    )


def test_public_list_is_lean_and_detail_endpoint_returns_full_info(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, _session, _public_s3, internal_s3, users = test_env
    created = _create_report(client, internal_s3, users["owner"])

    list_res = client.get("/api/v1/lost-pets")
    assert list_res.status_code == 200
    cards = list_res.json()
    assert len(cards) == 1
    card = cards[0]
    assert set(card.keys()) == {"id", "name", "lost_date", "lost_zone", "photo_url", "created_at"}
    assert "contact_phone" not in card
    assert "reward_amount" not in card
    assert "description" not in card
    assert "user_id" not in card
    assert "photo_object_key" not in card

    detail_res = client.get(f"/api/v1/lost-pets/{created['id']}")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["species"] == "PERRO"
    assert detail["contact_phone"] == "71234567"
    assert detail["reward_amount"] == 500.0
    assert detail["latitude"] == -19.0478
    assert detail["longitude"] == -65.2596
    assert "user_id" not in detail
    assert "photo_object_key" not in detail


def test_public_search_only_matches_species_name_and_zone(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, _session, _public_s3, internal_s3, users = test_env
    _create_report(
        client,
        internal_s3,
        users["owner"],
        species="GATO",
        name="Michi",
        description="Gato siamés con cicatriz unica XYZ987.",
        lost_zone="Barrio Petrolero",
        contact_phone="79998888",
        reward_amount=1234.0,
    )

    # Matching queries (species singular/plural, name, zone)
    for query in ("Michi", "michi", "petrolero", "gato", "gatos", "GATO"):
        res = client.get("/api/v1/lost-pets", params={"search": query})
        assert res.status_code == 200
        assert len(res.json()) == 1, f"Expected match for search={query!r}"

    # Non-matching privacy-sensitive fields (description, phone, reward)
    for forbidden_query in ("XYZ987", "siamés", "79998888", "1234"):
        res = client.get("/api/v1/lost-pets", params={"search": forbidden_query})
        assert res.status_code == 200
        assert res.json() == [], f"Search leaked sensitive field for query={forbidden_query!r}"

    # Species enum filter works cleanly
    assert len(client.get("/api/v1/lost-pets", params={"species": "GATO"}).json()) == 1
    assert client.get("/api/v1/lost-pets", params={"species": "PERRO"}).json() == []


def test_validation_errors_rejected_with_422(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, _session, _public_s3, internal_s3, users = test_env
    key, mime, size = _seed_pending_photo(internal_s3)
    headers = _auth_header(users["owner"])
    base = {
        "species": "PERRO",
        "name": "Firulais",
        "description": "Perro grande color negro con pecho blanco.",
        "lost_date": _bolivia_today().isoformat(),
        "lost_zone": "Mercado Central",
        "contact_phone": "71234567",
        "photo_object_key": key,
        "photo_mime_type": mime,
        "photo_size_bytes": size,
    }

    # Future date
    future = {**base, "lost_date": (_bolivia_today() + timedelta(days=1)).isoformat()}
    assert client.post("/api/v1/lost-pets", json=future, headers=headers).status_code == 422

    # Unpaired coordinates
    unpaired = {**base, "latitude": -19.04}
    assert client.post("/api/v1/lost-pets", json=unpaired, headers=headers).status_code == 422

    # Zero / negative reward
    assert (
        client.post("/api/v1/lost-pets", json={**base, "reward_amount": 0}, headers=headers)
        .status_code
        == 422
    )
    assert (
        client.post("/api/v1/lost-pets", json={**base, "reward_amount": -10}, headers=headers)
        .status_code
        == 422
    )

    # Bad phone
    bad_phone = {**base, "contact_phone": "abc123"}
    assert client.post("/api/v1/lost-pets", json=bad_phone, headers=headers).status_code == 422

    # Bad photo prefix
    bad_key = {**base, "photo_object_key": f"lost-pets/{uuid4()}.jpg"}
    assert client.post("/api/v1/lost-pets", json=bad_key, headers=headers).status_code == 422

    # Missing required field
    missing_name = {k: v for k, v in base.items() if k != "name"}
    assert client.post("/api/v1/lost-pets", json=missing_name, headers=headers).status_code == 422


def test_auth_and_ownership_guards(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, _session, _public_s3, internal_s3, users = test_env
    created = _create_report(client, internal_s3, users["owner"])
    pet_id = created["id"]

    # Unauthenticated access rejected
    assert client.post("/api/v1/lost-pets", json={}).status_code == 401
    assert client.get("/api/v1/lost-pets/me").status_code == 401
    assert client.patch(f"/api/v1/lost-pets/{pet_id}", json={"name": "Nope"}).status_code == 401
    assert client.post(f"/api/v1/lost-pets/{pet_id}/mark-found").status_code == 401
    assert client.get("/api/v1/lost-pets/admin/stats").status_code == 401
    assert client.get("/api/v1/lost-pets/admin").status_code == 401

    # Another citizen cannot edit or mark found
    other_headers = _auth_header(users["other"])
    assert (
        client.patch(f"/api/v1/lost-pets/{pet_id}", json={"name": "Hijack"}, headers=other_headers)
        .status_code
        == 403
    )
    assert (
        client.post(f"/api/v1/lost-pets/{pet_id}/mark-found", headers=other_headers).status_code
        == 403
    )

    # Citizens cannot hit admin endpoints
    owner_headers = _auth_header(users["owner"])
    assert client.get("/api/v1/lost-pets/admin/stats", headers=owner_headers).status_code == 403
    assert client.get("/api/v1/lost-pets/admin", headers=owner_headers).status_code == 403
    assert (
        client.post(f"/api/v1/lost-pets/admin/{pet_id}/archive", json={}, headers=owner_headers)
        .status_code
        == 403
    )
    assert (
        client.delete(f"/api/v1/lost-pets/admin/{pet_id}", headers=owner_headers).status_code == 403
    )


def test_owner_edit_clears_reward_replaces_photo_and_locks_when_found(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, session, _public_s3, internal_s3, users = test_env
    owner_headers = _auth_header(users["owner"])
    created = _create_report(client, internal_s3, users["owner"])
    pet_id = created["id"]

    old_pet = session.exec(select(LostPet)).one()
    old_durable_key = old_pet.photo_object_key

    # Upload replacement PNG photo
    new_pending_key, new_mime, new_size = _seed_pending_photo(
        internal_s3,
        data=_make_png_bytes(),
        mime_type="image/png",
        ext=".png",
    )

    patch_res = client.patch(
        f"/api/v1/lost-pets/{pet_id}",
        json={
            "name": "Toby Actualizado",
            "lost_zone": "Plaza 25 de Mayo",
            "reward_amount": None,
            "latitude": None,
            "longitude": None,
            "photo_object_key": new_pending_key,
            "photo_mime_type": new_mime,
            "photo_size_bytes": new_size,
        },
        headers=owner_headers,
    )
    assert patch_res.status_code == 200, patch_res.text
    updated = patch_res.json()
    assert updated["name"] == "Toby Actualizado"
    assert updated["lost_zone"] == "Plaza 25 de Mayo"
    assert updated["reward_amount"] is None
    assert updated["latitude"] is None
    assert updated["longitude"] is None
    assert ("sos-evidences", old_durable_key) in internal_s3.deleted_keys

    # Mark as found
    found_res = client.post(f"/api/v1/lost-pets/{pet_id}/mark-found", headers=owner_headers)
    assert found_res.status_code == 200
    found = found_res.json()
    assert found["status"] == "ENCONTRADA"
    assert found["found_at"] is not None

    # Disappears from public board and detail endpoint
    assert client.get("/api/v1/lost-pets").json() == []
    assert client.get(f"/api/v1/lost-pets/{pet_id}").status_code == 404

    # Still visible in owner's personal list
    my_res = client.get("/api/v1/lost-pets/me", headers=owner_headers)
    assert my_res.status_code == 200
    assert my_res.json()[0]["status"] == "ENCONTRADA"

    # Locked from further edits or re-marking found
    assert (
        client.patch(
            f"/api/v1/lost-pets/{pet_id}",
            json={"name": "Reabrir"},
            headers=owner_headers,
        ).status_code
        == 409
    )
    assert (
        client.post(f"/api/v1/lost-pets/{pet_id}/mark-found", headers=owner_headers).status_code
        == 409
    )


def test_admin_stats_archive_and_delete(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    client, session, _public_s3, internal_s3, users = test_env
    owner_headers = _auth_header(users["owner"])
    admin_headers = _auth_header(users["admin"])

    active_dog = _create_report(
        client, internal_s3, users["owner"], species="PERRO", name="Max", reward_amount=200.0
    )
    found_cat = _create_report(
        client,
        internal_s3,
        users["owner"],
        species="GATO",
        name="Luna",
        reward_amount=None,
        latitude=None,
        longitude=None,
    )
    fake_other = _create_report(
        client,
        internal_s3,
        users["other"],
        species="OTRO",
        name="SpamReport",
        reward_amount=None,
        latitude=None,
        longitude=None,
    )

    assert (
        client.post(f"/api/v1/lost-pets/{found_cat['id']}/mark-found", headers=owner_headers)
        .status_code
        == 200
    )

    # Admin archives fake report with reason
    archive_res = client.post(
        f"/api/v1/lost-pets/admin/{fake_other['id']}/archive",
        json={"reason": "Reporte duplicado o inapropiado"},
        headers=admin_headers,
    )
    assert archive_res.status_code == 200, archive_res.text
    archived = archive_res.json()
    assert archived["status"] == "ARCHIVADA"
    assert archived["archived_reason"] == "Reporte duplicado o inapropiado"
    assert archived["reporter_email"] == "luis@example.com"

    # Archived report is hidden publicly and blocked from owner edits
    public_cards = client.get("/api/v1/lost-pets").json()
    assert [c["id"] for c in public_cards] == [active_dog["id"]]
    assert (
        client.patch(
            f"/api/v1/lost-pets/{fake_other['id']}",
            json={"name": "Editado"},
            headers=_auth_header(users["other"]),
        ).status_code
        == 409
    )

    # Admin stats separate found vs archived accurately
    stats_res = client.get("/api/v1/lost-pets/admin/stats", headers=admin_headers)
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["total_reported"] == 3
    assert stats["total_active"] == 1
    assert stats["total_found"] == 1
    assert stats["total_archived"] == 1
    assert stats["total_with_reward"] == 1
    assert stats["total_with_coordinates"] == 1

    by_species = {item["species"]: item for item in stats["by_species"]}
    assert by_species[LostPetSpecies.PERRO.value]["active"] == 1
    assert by_species[LostPetSpecies.GATO.value]["found"] == 1
    assert by_species[LostPetSpecies.OTRO.value]["archived"] == 1

    # Admin list filters by status and reporter email
    admin_archived = client.get(
        "/api/v1/lost-pets/admin",
        params={"status": LostPetStatus.ARCHIVADA.value, "search": "luis@example.com"},
        headers=admin_headers,
    )
    assert admin_archived.status_code == 200
    assert len(admin_archived.json()) == 1

    # Admin permanent delete removes row and S3 photo
    target_row = session.exec(select(LostPet).where(LostPet.name == "SpamReport")).one()
    target_photo_key = target_row.photo_object_key
    del_res = client.delete(
        f"/api/v1/lost-pets/admin/{fake_other['id']}",
        headers=admin_headers,
    )
    assert del_res.status_code == 204
    assert ("sos-evidences", target_photo_key) in internal_s3.deleted_keys
    assert session.exec(select(LostPet).where(LostPet.name == "SpamReport")).first() is None


def test_reward_subcent_rounding_and_empty_patch_rejected(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    """Reject sub-cent rewards that round to Bs. 0.00 and reject empty PATCH bodies."""
    client, _session, _public_s3, internal_s3, users = test_env
    headers = _auth_header(users["owner"])
    key, mime, size = _seed_pending_photo(internal_s3)

    for bad_reward in ("0.001", 0.004, "0.00"):
        resp = client.post(
            "/api/v1/lost-pets",
            json={
                "species": "PERRO",
                "name": "Choco",
                "description": "Perro mestizo mediano con collar verde claro.",
                "lost_date": _bolivia_today().isoformat(),
                "lost_zone": "Zona Central",
                "contact_phone": "71234567",
                "reward_amount": bad_reward,
                "photo_object_key": key,
                "photo_mime_type": mime,
                "photo_size_bytes": size,
            },
            headers=headers,
        )
        assert resp.status_code == 422, f"Expected 422 for reward_amount={bad_reward!r}"

    created = _create_report(client, internal_s3, users["owner"])
    empty_patch = client.patch(
        f"/api/v1/lost-pets/{created['id']}",
        json={},
        headers=headers,
    )
    assert empty_patch.status_code == 422


def test_duplicate_pending_photo_conflict_preserves_committed_s3_object(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Duplicate photo conflicts must return 409 without deleting the winner's durable photo."""
    client, session, _public_s3, internal_s3, users = test_env
    headers = _auth_header(users["owner"])
    pending_key, mime, size = _seed_pending_photo(internal_s3)

    base_payload = {
        "species": "PERRO",
        "name": "Rex",
        "description": "Perro grande color cafe con orejas paradas.",
        "lost_date": _bolivia_today().isoformat(),
        "lost_zone": "Parque Bolivar",
        "contact_phone": "71234567",
        "photo_object_key": pending_key,
        "photo_mime_type": mime,
        "photo_size_bytes": size,
    }
    first = client.post("/api/v1/lost-pets", json=base_payload, headers=headers)
    assert first.status_code == 201, first.text

    stored_key = session.exec(select(LostPet)).one().photo_object_key
    assert ("sos-evidences", stored_key) in internal_s3.uploaded_objects

    # Re-seed the same pending key to simulate a concurrent retry racing past the pre-check.
    internal_s3.put_object(
        Bucket="sos-evidences",
        Key=pending_key,
        Body=_make_jpeg_bytes_with_exif(),
        ContentType="image/jpeg",
    )
    dup = client.post("/api/v1/lost-pets", json=base_payload, headers=headers)
    assert dup.status_code == 409
    assert ("sos-evidences", stored_key) in internal_s3.uploaded_objects
    assert ("sos-evidences", stored_key) not in internal_s3.deleted_keys

    # Also verify the IntegrityError handler itself never deletes the durable S3 object.
    race_key, race_mime, race_size = _seed_pending_photo(internal_s3)
    deleted_calls: list[str] = []
    monkeypatch.setattr(
        lost_pets_service,
        "_delete_photo_best_effort",
        lambda *, object_key, internal_s3_client: deleted_calls.append(object_key),
    )

    def raise_integrity_error() -> None:
        raise IntegrityError("INSERT", {}, Exception("UNIQUE constraint failed"))

    monkeypatch.setattr(session, "commit", raise_integrity_error)
    race_res = client.post(
        "/api/v1/lost-pets",
        json={
            **base_payload,
            "name": "RacePet",
            "photo_object_key": race_key,
            "photo_mime_type": race_mime,
            "photo_size_bytes": race_size,
        },
        headers=headers,
    )
    assert race_res.status_code == 409
    assert deleted_calls == []


def test_admin_stats_exclude_archived_from_reward_and_coordinates(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    """Admin reward and coordinate totals must exclude ARCHIVADA moderation entries."""
    client, _session, _public_s3, internal_s3, users = test_env
    admin_headers = _auth_header(users["admin"])

    spam = _create_report(
        client,
        internal_s3,
        users["other"],
        species="PERRO",
        name="SpamWithReward",
        reward_amount=999.0,
        latitude=-19.04,
        longitude=-65.26,
    )
    archive_res = client.post(
        f"/api/v1/lost-pets/admin/{spam['id']}/archive",
        json={"reason": "Publicacion falsa"},
        headers=admin_headers,
    )
    assert archive_res.status_code == 200

    stats_res = client.get("/api/v1/lost-pets/admin/stats", headers=admin_headers)
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["total_reported"] == 1
    assert stats["total_active"] == 0
    assert stats["total_found"] == 0
    assert stats["total_archived"] == 1
    assert stats["total_with_reward"] == 0
    assert stats["total_with_coordinates"] == 0


def test_public_detail_rate_limit_enforced(
    test_env: tuple[TestClient, Session, StubS3Client, StubS3Client, dict[str, User]],
) -> None:
    """Enforce 60/minute per-IP rate limit on public detail endpoint exposing contact_phone."""
    client, _session, _public_s3, internal_s3, users = test_env
    created = _create_report(client, internal_s3, users["owner"])
    url = f"/api/v1/lost-pets/{created['id']}"

    for _ in range(60):
        resp = client.get(url)
        assert resp.status_code == 200

    limited = client.get(url)
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers
