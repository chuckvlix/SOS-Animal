"""Business logic for lost pet reporting, privacy-preserving search, and moderation."""

import logging
import uuid
from decimal import Decimal

import sqlalchemy as sa
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlmodel import Session, select

from app.core.config import get_settings
from app.core.database import build_like_search_pattern, utc_now
from app.core.storage import (
    PRESIGNED_LOST_PET_PHOTO_EXPIRY_SECONDS,
    S3ClientProtocol,
    S3DocumentClientProtocol,
    UploadValidationError,
    delete_storage_object,
    fetch_evidence_bytes,
    generate_presigned_download,
    resolve_lost_pet_photo_key,
    upload_evidence_bytes,
    validate_and_normalize_evidence_image,
    validate_upload_metadata,
    verify_evidence_object,
)
from app.modules.auth.models import User
from app.modules.lost_pets.models import LostPet, LostPetSpecies, LostPetStatus
from app.modules.lost_pets.schemas import (
    LostPetAdminRead,
    LostPetArchiveRequest,
    LostPetCreateRequest,
    LostPetOwnerRead,
    LostPetPublicCardRead,
    LostPetPublicDetailRead,
    LostPetSpeciesStatRead,
    LostPetStatsRead,
    LostPetUpdateRequest,
)

logger = logging.getLogger(__name__)

_SPECIES_SEARCH_ALIASES: dict[str, LostPetSpecies] = {
    "perro": LostPetSpecies.PERRO,
    "perros": LostPetSpecies.PERRO,
    "gato": LostPetSpecies.GATO,
    "gatos": LostPetSpecies.GATO,
    "otro": LostPetSpecies.OTRO,
    "otros": LostPetSpecies.OTRO,
}


def _decimal_to_float(value: Decimal | float | None) -> float | None:
    if value is None:
        return None
    return float(value)


def _build_photo_url(object_key: str, s3_client: S3ClientProtocol) -> str:
    current_settings = get_settings()
    try:
        result = generate_presigned_download(
            object_key=object_key,
            bucket=current_settings.MINIO_BUCKET_EVIDENCES,
            expires_in_seconds=PRESIGNED_LOST_PET_PHOTO_EXPIRY_SECONDS,
            client=s3_client,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return result.download_url


def _process_and_store_lost_pet_photo(
    *,
    object_key: str,
    mime_type: str,
    file_size_bytes: int,
    internal_s3_client: S3DocumentClientProtocol,
) -> tuple[str, str, int]:
    """Verify pending upload, strip EXIF via Pillow, store durably under lost-pets/, and clean."""
    current_settings = get_settings()
    bucket = current_settings.MINIO_BUCKET_EVIDENCES

    try:
        validate_upload_metadata(mime_type=mime_type, file_size_bytes=file_size_bytes)
        verified_pending_key = verify_evidence_object(
            object_key=object_key,
            expected_mime_type=mime_type,
            expected_size_bytes=file_size_bytes,
            bucket=bucket,
            client=internal_s3_client,
        )
        raw_bytes = fetch_evidence_bytes(
            object_key=verified_pending_key,
            bucket=bucket,
            client=internal_s3_client,
        )
        normalized = validate_and_normalize_evidence_image(
            raw_bytes=raw_bytes,
            expected_mime_type=mime_type,
        )
        durable_key = resolve_lost_pet_photo_key(
            verified_pending_key,
            target_extension=normalized.extension,
        )
        stored_key = upload_evidence_bytes(
            data=normalized.data,
            object_key=durable_key,
            mime_type=normalized.mime_type,
            bucket=bucket,
            client=internal_s3_client,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    try:
        delete_storage_object(
            object_key=verified_pending_key,
            bucket=bucket,
            client=internal_s3_client,
        )
    except UploadValidationError:
        logger.warning(
            "Failed to delete pending lost pet upload '%s' after normalization.",
            verified_pending_key,
        )

    return stored_key, normalized.mime_type, len(normalized.data)


def _delete_photo_best_effort(
    *,
    object_key: str,
    internal_s3_client: S3DocumentClientProtocol,
) -> None:
    current_settings = get_settings()
    try:
        delete_storage_object(
            object_key=object_key,
            bucket=current_settings.MINIO_BUCKET_EVIDENCES,
            client=internal_s3_client,
        )
    except UploadValidationError:
        logger.warning("Failed to delete lost pet photo object '%s'.", object_key)


def _get_lost_pet_or_404(
    session: Session,
    pet_id: uuid.UUID,
    *,
    lock_for_update: bool = False,
) -> LostPet:
    stmt = select(LostPet).where(LostPet.id == pet_id)
    if lock_for_update:
        stmt = stmt.with_for_update()
    pet = session.exec(stmt).first()
    if pet is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lost pet report not found.",
        )
    return pet


def _ensure_owner(pet: LostPet, current_user: User) -> None:
    if pet.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this lost pet report.",
        )


def _ensure_active_lost_pet(pet: LostPet) -> None:
    if pet.status != LostPetStatus.EXTRAVIADA:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only active EXTRAVIADA reports can be modified.",
        )


def _to_public_card(pet: LostPet, s3_client: S3ClientProtocol) -> LostPetPublicCardRead:
    return LostPetPublicCardRead(
        id=pet.id,
        name=pet.name,
        lost_date=pet.lost_date,
        lost_zone=pet.lost_zone,
        photo_url=_build_photo_url(pet.photo_object_key, s3_client),
        created_at=pet.created_at,
    )


def _to_public_detail(pet: LostPet, s3_client: S3ClientProtocol) -> LostPetPublicDetailRead:
    return LostPetPublicDetailRead(
        id=pet.id,
        species=pet.species,
        name=pet.name,
        description=pet.description,
        lost_date=pet.lost_date,
        lost_zone=pet.lost_zone,
        latitude=pet.latitude,
        longitude=pet.longitude,
        contact_phone=pet.contact_phone,
        reward_amount=_decimal_to_float(pet.reward_amount),
        photo_url=_build_photo_url(pet.photo_object_key, s3_client),
        created_at=pet.created_at,
    )


def _to_owner_read(pet: LostPet, s3_client: S3ClientProtocol) -> LostPetOwnerRead:
    return LostPetOwnerRead(
        id=pet.id,
        species=pet.species,
        name=pet.name,
        description=pet.description,
        lost_date=pet.lost_date,
        lost_zone=pet.lost_zone,
        latitude=pet.latitude,
        longitude=pet.longitude,
        contact_phone=pet.contact_phone,
        reward_amount=_decimal_to_float(pet.reward_amount),
        photo_url=_build_photo_url(pet.photo_object_key, s3_client),
        created_at=pet.created_at,
        status=pet.status,
        archived_reason=pet.archived_reason,
        updated_at=pet.updated_at,
        found_at=pet.found_at,
        archived_at=pet.archived_at,
    )


def _to_admin_read(
    pet: LostPet,
    reporter: User,
    s3_client: S3ClientProtocol,
) -> LostPetAdminRead:
    return LostPetAdminRead(
        id=pet.id,
        user_id=pet.user_id,
        reporter_name=reporter.full_name,
        reporter_email=reporter.email,
        species=pet.species,
        name=pet.name,
        description=pet.description,
        lost_date=pet.lost_date,
        lost_zone=pet.lost_zone,
        latitude=pet.latitude,
        longitude=pet.longitude,
        contact_phone=pet.contact_phone,
        reward_amount=_decimal_to_float(pet.reward_amount),
        photo_url=_build_photo_url(pet.photo_object_key, s3_client),
        created_at=pet.created_at,
        status=pet.status,
        archived_reason=pet.archived_reason,
        updated_at=pet.updated_at,
        found_at=pet.found_at,
        archived_at=pet.archived_at,
    )


def _build_public_search_clause(search: str | None) -> sa.ColumnElement[bool] | None:
    """Search ONLY by species, name, and lost_zone to protect phone, reward, and description."""
    pattern = build_like_search_pattern(search)
    if pattern is None:
        return None
    assert search is not None
    cleaned = search.strip().lower()
    clauses: list[sa.ColumnElement[bool]] = [
        sa.func.lower(sa.cast(LostPet.name, sa.String)).like(pattern, escape="\\"),
        sa.func.lower(sa.cast(LostPet.lost_zone, sa.String)).like(pattern, escape="\\"),
        sa.func.lower(sa.cast(LostPet.species, sa.String)).like(pattern, escape="\\"),
    ]
    matched_species = _SPECIES_SEARCH_ALIASES.get(cleaned)
    if matched_species is not None:
        clauses.append(LostPet.species == matched_species)
    return sa.or_(*clauses)


def list_public_lost_pets(
    *,
    session: Session,
    public_s3_client: S3ClientProtocol,
    species: LostPetSpecies | None = None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[LostPetPublicCardRead]:
    """List lean public cards for active EXTRAVIADA reports only."""
    stmt = select(LostPet).where(LostPet.status == LostPetStatus.EXTRAVIADA)
    if species is not None:
        stmt = stmt.where(LostPet.species == species)
    search_clause = _build_public_search_clause(search)
    if search_clause is not None:
        stmt = stmt.where(search_clause)
    stmt = (
        stmt.order_by(sa.desc(LostPet.created_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    pets = list(session.exec(stmt).all())
    return [_to_public_card(pet, public_s3_client) for pet in pets]


def get_public_lost_pet_detail(
    *,
    session: Session,
    public_s3_client: S3ClientProtocol,
    pet_id: uuid.UUID,
) -> LostPetPublicDetailRead:
    """Return full public details for an active EXTRAVIADA report."""
    pet = session.exec(
        select(LostPet).where(
            LostPet.id == pet_id,
            LostPet.status == LostPetStatus.EXTRAVIADA,
        )
    ).first()
    if pet is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lost pet report not found.",
        )
    return _to_public_detail(pet, public_s3_client)


def list_owner_lost_pets(
    *,
    session: Session,
    current_user: User,
    public_s3_client: S3ClientProtocol,
    limit: int = 50,
    offset: int = 0,
) -> list[LostPetOwnerRead]:
    """List all lost pet reports owned by the authenticated citizen across all statuses."""
    stmt = (
        select(LostPet)
        .where(LostPet.user_id == current_user.id)
        .order_by(sa.desc(LostPet.created_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    pets = list(session.exec(stmt).all())
    return [_to_owner_read(pet, public_s3_client) for pet in pets]


def _resolve_durable_photo_key_or_422(object_key: str) -> str:
    try:
        return resolve_lost_pet_photo_key(object_key, target_extension=".jpg")
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


def _ensure_photo_key_available(
    session: Session,
    candidate_key: str,
    *,
    exclude_pet_id: uuid.UUID | None = None,
) -> None:
    stmt = select(LostPet.id).where(LostPet.photo_object_key == candidate_key)
    if exclude_pet_id is not None:
        stmt = stmt.where(LostPet.id != exclude_pet_id)
    if session.exec(stmt.limit(1)).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A lost pet report with that photograph already exists.",
        )


def create_lost_pet(
    *,
    session: Session,
    current_user: User,
    payload: LostPetCreateRequest,
    internal_s3_client: S3DocumentClientProtocol,
    public_s3_client: S3ClientProtocol,
) -> LostPetOwnerRead:
    """Create a published lost pet report immediately after sanitizing its photo."""
    candidate_key = _resolve_durable_photo_key_or_422(payload.photo_object_key)
    _ensure_photo_key_available(session, candidate_key)

    stored_key, stored_mime, stored_size = _process_and_store_lost_pet_photo(
        object_key=payload.photo_object_key,
        mime_type=payload.photo_mime_type,
        file_size_bytes=payload.photo_size_bytes,
        internal_s3_client=internal_s3_client,
    )

    now = utc_now()
    pet = LostPet(
        user_id=current_user.id,
        species=payload.species,
        name=payload.name,
        description=payload.description,
        lost_date=payload.lost_date,
        lost_zone=payload.lost_zone,
        latitude=payload.latitude,
        longitude=payload.longitude,
        contact_phone=payload.contact_phone,
        reward_amount=payload.reward_amount,
        photo_object_key=stored_key,
        photo_mime_type=stored_mime,
        photo_size_bytes=stored_size,
        status=LostPetStatus.EXTRAVIADA,
        created_at=now,
        updated_at=now,
    )

    session.add(pet)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        # Do not delete stored_key here: a concurrent winner with the same unique key owns it.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A lost pet report with that photograph already exists.",
        ) from exc
    except SQLAlchemyError as exc:
        session.rollback()
        _delete_photo_best_effort(
            object_key=stored_key,
            internal_s3_client=internal_s3_client,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save lost pet report.",
        ) from exc

    session.refresh(pet)
    return _to_owner_read(pet, public_s3_client)


def update_lost_pet(
    *,
    session: Session,
    current_user: User,
    pet_id: uuid.UUID,
    payload: LostPetUpdateRequest,
    internal_s3_client: S3DocumentClientProtocol,
    public_s3_client: S3ClientProtocol,
) -> LostPetOwnerRead:
    """Update fields or replace photo for an owner's active EXTRAVIADA report."""
    # Check ownership/status and process S3/Pillow I/O before taking a DB row lock.
    pet = _get_lost_pet_or_404(session, pet_id)
    _ensure_owner(pet, current_user)
    _ensure_active_lost_pet(pet)

    fields_set = payload.model_fields_set
    new_photo_key: str | None = None
    new_mime: str | None = None
    new_size: int | None = None
    old_photo_key: str | None = None

    if "photo_object_key" in fields_set:
        assert payload.photo_object_key is not None
        assert payload.photo_mime_type is not None
        assert payload.photo_size_bytes is not None
        candidate_key = _resolve_durable_photo_key_or_422(payload.photo_object_key)
        _ensure_photo_key_available(session, candidate_key, exclude_pet_id=pet.id)
        new_photo_key, new_mime, new_size = _process_and_store_lost_pet_photo(
            object_key=payload.photo_object_key,
            mime_type=payload.photo_mime_type,
            file_size_bytes=payload.photo_size_bytes,
            internal_s3_client=internal_s3_client,
        )

    pet = _get_lost_pet_or_404(session, pet_id, lock_for_update=True)
    try:
        _ensure_owner(pet, current_user)
        _ensure_active_lost_pet(pet)
    except HTTPException:
        if new_photo_key is not None and new_photo_key != pet.photo_object_key:
            _delete_photo_best_effort(
                object_key=new_photo_key,
                internal_s3_client=internal_s3_client,
            )
        raise

    if new_photo_key is not None and new_mime is not None and new_size is not None:
        old_photo_key = pet.photo_object_key
        pet.photo_object_key = new_photo_key
        pet.photo_mime_type = new_mime
        pet.photo_size_bytes = new_size

    updatable_fields = (
        "species",
        "name",
        "description",
        "lost_date",
        "lost_zone",
        "latitude",
        "longitude",
        "contact_phone",
        "reward_amount",
    )
    for field_name in updatable_fields:
        if field_name in fields_set:
            setattr(pet, field_name, getattr(payload, field_name))

    pet.updated_at = utc_now()
    session.add(pet)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        # Do not delete new_photo_key here: a concurrent winner with the same unique key owns it.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A lost pet report with that photograph already exists.",
        ) from exc
    except SQLAlchemyError as exc:
        session.rollback()
        if new_photo_key is not None:
            _delete_photo_best_effort(
                object_key=new_photo_key,
                internal_s3_client=internal_s3_client,
            )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update lost pet report.",
        ) from exc

    if old_photo_key is not None and old_photo_key != new_photo_key:
        _delete_photo_best_effort(
            object_key=old_photo_key,
            internal_s3_client=internal_s3_client,
        )

    session.refresh(pet)
    return _to_owner_read(pet, public_s3_client)


def mark_lost_pet_found(
    *,
    session: Session,
    current_user: User,
    pet_id: uuid.UUID,
    public_s3_client: S3ClientProtocol,
) -> LostPetOwnerRead:
    """Mark an owner's active lost pet report as ENCONTRADA and lock further edits."""
    pet = _get_lost_pet_or_404(session, pet_id, lock_for_update=True)
    _ensure_owner(pet, current_user)
    _ensure_active_lost_pet(pet)

    now = utc_now()
    pet.status = LostPetStatus.ENCONTRADA
    pet.found_at = now
    pet.updated_at = now
    session.add(pet)
    session.commit()
    session.refresh(pet)
    return _to_owner_read(pet, public_s3_client)


def get_admin_lost_pet_stats(*, session: Session) -> LostPetStatsRead:
    """Compute lost pet aggregate metrics keeping found and moderated counts separate."""
    grouped = session.exec(
        select(LostPet.species, LostPet.status, sa.func.count()).group_by(
            LostPet.species,
            LostPet.status,
        )
    ).all()

    species_counts: dict[LostPetSpecies, dict[LostPetStatus, int]] = {
        sp: {
            LostPetStatus.EXTRAVIADA: 0,
            LostPetStatus.ENCONTRADA: 0,
            LostPetStatus.ARCHIVADA: 0,
        }
        for sp in (LostPetSpecies.PERRO, LostPetSpecies.GATO, LostPetSpecies.OTRO)
    }

    total_active = 0
    total_found = 0
    total_archived = 0

    for species, pet_status, raw_count in grouped:
        count = int(raw_count)
        species_counts[species][pet_status] += count
        if pet_status == LostPetStatus.EXTRAVIADA:
            total_active += count
        elif pet_status == LostPetStatus.ENCONTRADA:
            total_found += count
        else:
            total_archived += count

    total_with_reward = int(
        session.exec(
            select(sa.func.count())
            .select_from(LostPet)
            .where(
                LostPet.status != LostPetStatus.ARCHIVADA,
                LostPet.reward_amount.is_not(None),  # type: ignore[union-attr]
            )
        ).one()
    )
    total_with_coordinates = int(
        session.exec(
            select(sa.func.count())
            .select_from(LostPet)
            .where(
                LostPet.status != LostPetStatus.ARCHIVADA,
                sa.cast(LostPet.latitude, sa.Float).is_not(None),
                sa.cast(LostPet.longitude, sa.Float).is_not(None),
            )
        ).one()
    )

    by_species = [
        LostPetSpeciesStatRead(
            species=sp,
            total=sum(counts.values()),
            active=counts[LostPetStatus.EXTRAVIADA],
            found=counts[LostPetStatus.ENCONTRADA],
            archived=counts[LostPetStatus.ARCHIVADA],
        )
        for sp, counts in species_counts.items()
    ]

    return LostPetStatsRead(
        total_reported=total_active + total_found + total_archived,
        total_active=total_active,
        total_found=total_found,
        total_archived=total_archived,
        total_with_reward=total_with_reward,
        total_with_coordinates=total_with_coordinates,
        by_species=by_species,
    )


def list_admin_lost_pets(
    *,
    session: Session,
    public_s3_client: S3ClientProtocol,
    status_filter: LostPetStatus | None = None,
    species: LostPetSpecies | None = None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[LostPetAdminRead]:
    """List lost pet reports with reporter metadata for the University admin panel."""
    stmt = select(LostPet, User).join(User, LostPet.user_id == User.id)  # type: ignore[arg-type]
    if status_filter is not None:
        stmt = stmt.where(LostPet.status == status_filter)
    if species is not None:
        stmt = stmt.where(LostPet.species == species)
    pattern = build_like_search_pattern(search)
    if pattern is not None:
        assert search is not None
        cleaned = search.strip().lower()
        clauses: list[sa.ColumnElement[bool]] = [
            sa.func.lower(sa.cast(LostPet.name, sa.String)).like(pattern, escape="\\"),
            sa.func.lower(sa.cast(LostPet.lost_zone, sa.String)).like(pattern, escape="\\"),
            sa.func.lower(sa.cast(LostPet.species, sa.String)).like(pattern, escape="\\"),
            sa.func.lower(sa.cast(User.full_name, sa.String)).like(pattern, escape="\\"),
            sa.func.lower(sa.cast(User.email, sa.String)).like(pattern, escape="\\"),
        ]
        matched_species = _SPECIES_SEARCH_ALIASES.get(cleaned)
        if matched_species is not None:
            clauses.append(LostPet.species == matched_species)
        stmt = stmt.where(sa.or_(*clauses))

    stmt = (
        stmt.order_by(sa.desc(LostPet.created_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    rows = list(session.exec(stmt).all())
    return [_to_admin_read(pet, reporter, public_s3_client) for pet, reporter in rows]


def archive_lost_pet_admin(
    *,
    session: Session,
    pet_id: uuid.UUID,
    payload: LostPetArchiveRequest,
    public_s3_client: S3ClientProtocol,
) -> LostPetAdminRead:
    """Archive a false or inappropriate active lost pet report without counting it as found."""
    pet = _get_lost_pet_or_404(session, pet_id, lock_for_update=True)
    _ensure_active_lost_pet(pet)

    reporter = session.exec(select(User).where(User.id == pet.user_id)).first()
    if reporter is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reporter user not found.",
        )

    now = utc_now()
    pet.status = LostPetStatus.ARCHIVADA
    pet.archived_reason = payload.reason
    pet.archived_at = now
    pet.updated_at = now
    session.add(pet)
    session.commit()
    session.refresh(pet)
    return _to_admin_read(pet, reporter, public_s3_client)


def delete_lost_pet_admin(
    *,
    session: Session,
    pet_id: uuid.UUID,
    internal_s3_client: S3DocumentClientProtocol,
) -> None:
    """Permanently delete a lost pet report and remove its stored photo object."""
    pet = _get_lost_pet_or_404(session, pet_id, lock_for_update=True)
    photo_key = pet.photo_object_key
    session.delete(pet)
    session.commit()
    _delete_photo_best_effort(
        object_key=photo_key,
        internal_s3_client=internal_s3_client,
    )
