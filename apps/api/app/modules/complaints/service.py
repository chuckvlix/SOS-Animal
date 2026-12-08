"""Business logic for complaints draft/submit lifecycle, immutability, and PDF rendering."""

import logging
import uuid

import sqlalchemy as sa
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.core.config import get_settings
from app.core.database import utc_now
from app.core.storage import (
    ALLOWED_EVIDENCE_MIME_TYPES,
    MIME_TO_EXTENSION,
    PresignedDownloadResult,
    S3ClientProtocol,
    S3DocumentClientProtocol,
    UploadValidationError,
    delete_storage_object,
    fetch_evidence_bytes,
    generate_presigned_download,
    resolve_attached_evidence_key,
    upload_document_bytes,
    upload_evidence_bytes,
    validate_and_normalize_evidence_image,
    validate_upload_metadata,
    verify_evidence_object,
)
from app.modules.auth.models import User
from app.modules.complaints._catalog import (
    _ACTIVE_SUBTYPE_NAMES as _ACTIVE_SUBTYPE_NAMES,
)
from app.modules.complaints._catalog import (
    _DEPRECATED_SUBTYPE_NAMES as _DEPRECATED_SUBTYPE_NAMES,
)
from app.modules.complaints._catalog import (
    DEFAULT_OFFENSE_CATEGORIES as DEFAULT_OFFENSE_CATEGORIES,
)
from app.modules.complaints._catalog import (
    _get_category_or_404,
)
from app.modules.complaints._catalog import (
    ensure_offense_categories_seeded as ensure_offense_categories_seeded,
)
from app.modules.complaints._catalog import (
    list_offense_categories as list_offense_categories,
)
from app.modules.complaints._helpers import (
    _ensure_complaint_read_access,
    _format_party_full_name,
    _get_complaint_or_404,
)
from app.modules.complaints._helpers import (
    _resolve_accused_parties_for_render as _resolve_accused_parties_for_render,
)
from app.modules.complaints._helpers import (
    _resolve_witnesses_for_render as _resolve_witnesses_for_render,
)
from app.modules.complaints._pdf_fallback import (
    _escape_pdf_text as _escape_pdf_text,
)
from app.modules.complaints._pdf_fallback import (
    _wrap_pdf_lines as _wrap_pdf_lines,
)
from app.modules.complaints._rendering import (
    _ALLOWED_DATA_IMAGE_PREFIXES as _ALLOWED_DATA_IMAGE_PREFIXES,
)
from app.modules.complaints._rendering import (
    _BOLIVIA_TZ,
    render_complaint_pdf_bytes,
)
from app.modules.complaints._rendering import (
    _CI_EXT_RE as _CI_EXT_RE,
)
from app.modules.complaints._rendering import (
    _PENDING_AUTHORITY_RECIPIENT as _PENDING_AUTHORITY_RECIPIENT,
)
from app.modules.complaints._rendering import (
    _SPANISH_MONTHS as _SPANISH_MONTHS,
)
from app.modules.complaints._rendering import (
    _TARGET_AUTHORITY_RECIPIENTS as _TARGET_AUTHORITY_RECIPIENTS,
)
from app.modules.complaints._rendering import (
    _build_minimal_pdf_bytes as _build_minimal_pdf_bytes,
)
from app.modules.complaints._rendering import (
    _build_otrosies as _build_otrosies,
)
from app.modules.complaints._rendering import (
    _build_photo_annex_items as _build_photo_annex_items,
)
from app.modules.complaints._rendering import (
    _format_accused_petitorio_text as _format_accused_petitorio_text,
)
from app.modules.complaints._rendering import (
    _format_ci_display as _format_ci_display,
)
from app.modules.complaints._rendering import (
    _format_spanish_long_date as _format_spanish_long_date,
)
from app.modules.complaints._rendering import (
    _is_missing_weasyprint_libs_error as _is_missing_weasyprint_libs_error,
)
from app.modules.complaints._rendering import (
    _resolve_offense_legal_labels as _resolve_offense_legal_labels,
)
from app.modules.complaints._rendering import (
    _restricted_url_fetcher as _restricted_url_fetcher,
)
from app.modules.complaints._rendering import (
    _RestrictedURLFetcher as _RestrictedURLFetcher,
)
from app.modules.complaints._rendering import (
    get_complaint_preview as get_complaint_preview,
)
from app.modules.complaints._rendering import (
    render_complaint_html as render_complaint_html,
)
from app.modules.complaints._stats import (
    _INSTITUTIONAL_ROLES as _INSTITUTIONAL_ROLES,
)
from app.modules.complaints._stats import (
    get_institutional_complaint_stats as get_institutional_complaint_stats,
)
from app.modules.complaints._stats import (
    list_institutional_complaints as list_institutional_complaints,
)
from app.modules.complaints.models import (
    Complaint,
    ComplaintEvidence,
    ComplaintStatus,
    EvidenceType,
)
from app.modules.complaints.schemas import (
    DEFAULT_ACCUSED_NAME,
    TRACKING_CODE_PATTERN,
    AccusedParty,
    ComplaintCreateRequest,
    ComplaintEvidenceCreateRequest,
    ComplaintUpdateRequest,
    ComplaintWitness,
)
from app.modules.complaints.schemas import (
    ComplaintStatsRead as ComplaintStatsRead,
)

logger = logging.getLogger(__name__)

MIN_PHOTOS_PER_COMPLAINT = 0
MAX_PHOTOS_PER_COMPLAINT = 3

_EVIDENCE_ALLOWED_MIMES: dict[EvidenceType, frozenset[str]] = {
    EvidenceType.FOTO: ALLOWED_EVIDENCE_MIME_TYPES,
}


def _ensure_complaint_owner(complaint: Complaint, current_user: User) -> None:
    if complaint.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this complaint.",
        )


def _ensure_mutable_draft(complaint: Complaint) -> None:
    if complaint.is_immutable or complaint.status != ComplaintStatus.BORRADOR:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Submitted complaints are immutable and cannot be modified or deleted.",
        )


def _derive_legacy_accused_fields(
    accused_parties: list[dict[str, str | None]],
) -> tuple[str, str | None]:
    if not accused_parties:
        return DEFAULT_ACCUSED_NAME, None
    names = [
        _format_party_full_name(
            str(item.get("first_name") or ""),
            item.get("last_name"),
        )
        for item in accused_parties
    ]
    joined_names = "; ".join(name for name in names if name) or DEFAULT_ACCUSED_NAME
    if len(joined_names) > 200:
        joined_names = joined_names[:197].rstrip() + "..."
    first_address = next(
        (
            str(item["address"]).strip()
            for item in accused_parties
            if item.get("address") and str(item["address"]).strip()
        ),
        None,
    )
    return joined_names, first_address


def _serialize_accused_parties(items: list[AccusedParty]) -> list[dict[str, str | None]]:
    return [item.model_dump() for item in items]


def _serialize_witnesses(items: list[ComplaintWitness]) -> list[dict[str, str]]:
    return [item.model_dump() for item in items]


def create_draft_complaint(
    *,
    session: Session,
    current_user: User,
    payload: ComplaintCreateRequest,
) -> Complaint:
    """Create a mutable BORRADOR complaint for the authenticated citizen."""
    _get_category_or_404(session, payload.offense_category_id, require_active=True)
    serialized_accused = _serialize_accused_parties(payload.accused_parties)
    serialized_witnesses = _serialize_witnesses(payload.witnesses)
    if serialized_accused:
        accused_name, accused_address = _derive_legacy_accused_fields(serialized_accused)
    else:
        accused_name = payload.accused_name
        accused_address = payload.accused_address

    complaint = Complaint(
        user_id=current_user.id,
        offense_category_id=payload.offense_category_id,
        incident_date=payload.incident_date,
        incident_address=payload.incident_address,
        latitude=payload.latitude,
        longitude=payload.longitude,
        accused_name=accused_name,
        accused_address=accused_address,
        accused_parties=serialized_accused,
        witnesses=serialized_witnesses,
        target_authority=payload.target_authority,
        animal_description=payload.animal_description,
        description=payload.description,
        status=ComplaintStatus.BORRADOR,
        is_immutable=False,
    )
    session.add(complaint)
    session.commit()
    return _get_complaint_or_404(session, complaint.id)


def list_user_complaints(
    *,
    session: Session,
    current_user: User,
    limit: int = 50,
    offset: int = 0,
) -> list[Complaint]:
    """List complaints created by the authenticated citizen, newest first."""
    stmt = (
        select(Complaint)
        .where(Complaint.user_id == current_user.id)
        .options(
            selectinload(Complaint.offense_category),  # type: ignore[arg-type]
            selectinload(Complaint.evidences),  # type: ignore[arg-type]
        )
        .order_by(sa.desc(Complaint.created_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    return list(session.exec(stmt).all())


def get_complaint_detail(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
) -> Complaint:
    """Return complaint details for its owner or institutional managers (if submitted)."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_read_access(complaint, current_user)
    return complaint


def update_draft_complaint(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    payload: ComplaintUpdateRequest,
) -> Complaint:
    """Update a mutable BORRADOR complaint; reject immutable complaints with HTTP 409."""
    complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    if (
        "offense_category_id" in payload.model_fields_set
        and payload.offense_category_id is not None
    ):
        _get_category_or_404(session, payload.offense_category_id, require_active=True)

    updates: dict[str, object] = {}
    for field_name in payload.model_fields_set:
        if field_name == "accused_parties" and payload.accused_parties is not None:
            updates["accused_parties"] = _serialize_accused_parties(payload.accused_parties)
        elif field_name == "witnesses" and payload.witnesses is not None:
            updates["witnesses"] = _serialize_witnesses(payload.witnesses)
        else:
            updates[field_name] = getattr(payload, field_name)

    if "accused_parties" in updates:
        parties_list = updates["accused_parties"]
        assert isinstance(parties_list, list)
        if parties_list:
            derived_name, derived_addr = _derive_legacy_accused_fields(parties_list)
            updates["accused_name"] = derived_name
            updates["accused_address"] = derived_addr
        else:
            if "accused_name" not in payload.model_fields_set:
                updates["accused_name"] = DEFAULT_ACCUSED_NAME
            if "accused_address" not in payload.model_fields_set:
                updates["accused_address"] = None
    update_result = session.execute(
        sa.update(Complaint)
        .where(
            Complaint.id == complaint.id,
            Complaint.is_immutable == sa.false(),
            Complaint.status == ComplaintStatus.BORRADOR,
        )
        .values(**updates)
        .execution_options(synchronize_session=False)
    )
    if update_result.rowcount != 1:
        session.rollback()
        latest = _get_complaint_or_404(session, complaint_id)
        _ensure_mutable_draft(latest)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Complaint state changed concurrently; cannot update draft.",
        )
    session.commit()
    session.expire_all()
    return _get_complaint_or_404(session, complaint.id)


def _cleanup_evidence_objects(
    *,
    evidence_keys: list[str],
    s3_client: S3DocumentClientProtocol,
) -> None:
    """Best-effort cleanup of MinIO evidence binaries after committed DB deletion."""
    if not evidence_keys:
        return
    bucket = get_settings().MINIO_BUCKET_EVIDENCES.strip()
    for object_key in evidence_keys:
        try:
            delete_storage_object(object_key=object_key, bucket=bucket, client=s3_client)
        except UploadValidationError as exc:
            logger.warning("Orphan evidence cleanup failed for %s: %s", object_key, exc)


def delete_draft_complaint(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3DocumentClientProtocol,
) -> None:
    """Delete a mutable BORRADOR complaint and clean up attached MinIO evidence objects."""
    complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)
    evidence_keys = [item.object_key for item in complaint.evidences]

    session.execute(
        sa.delete(ComplaintEvidence).where(ComplaintEvidence.complaint_id == complaint.id)
    )
    delete_result = session.execute(
        sa.delete(Complaint).where(
            Complaint.id == complaint.id,
            Complaint.is_immutable == sa.false(),
            Complaint.status == ComplaintStatus.BORRADOR,
        )
    )
    if delete_result.rowcount != 1:
        session.rollback()
        latest = _get_complaint_or_404(session, complaint_id)
        _ensure_mutable_draft(latest)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Complaint state changed concurrently; cannot delete draft.",
        )
    session.commit()
    _cleanup_evidence_objects(evidence_keys=evidence_keys, s3_client=s3_client)


def add_complaint_evidence(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    payload: ComplaintEvidenceCreateRequest,
    s3_client: S3DocumentClientProtocol,
) -> ComplaintEvidence:
    """Attach a verified uploaded MinIO photograph (max 3) to a mutable BORRADOR complaint."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    if len(complaint.evidences) >= MAX_PHOTOS_PER_COMPLAINT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"A maximum of {MAX_PHOTOS_PER_COMPLAINT} photographs can be attached "
                "to a complaint."
            ),
        )

    try:
        validate_upload_metadata(
            mime_type=payload.mime_type,
            file_size_bytes=payload.file_size_bytes,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    allowed_for_type = _EVIDENCE_ALLOWED_MIMES[payload.evidence_type]
    if payload.mime_type not in allowed_for_type:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"MIME type '{payload.mime_type}' does not match evidence type "
                f"'{payload.evidence_type.value}'."
            ),
        )

    expected_ext = MIME_TO_EXTENSION[payload.mime_type]
    if not payload.object_key.endswith(expected_ext):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"object_key extension must match '{expected_ext}' for '{payload.mime_type}'.",
        )

    try:
        same_ext_key = resolve_attached_evidence_key(payload.object_key)
        final_object_key = resolve_attached_evidence_key(
            payload.object_key,
            target_extension=".jpg",
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    duplicate = session.exec(
        select(ComplaintEvidence).where(
            ComplaintEvidence.object_key.in_(  # type: ignore[attr-defined]
                (payload.object_key, same_ext_key, final_object_key)
            )
        )
    ).first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Evidence object key is already attached to a complaint.",
        )

    try:
        verify_evidence_object(
            object_key=payload.object_key,
            expected_mime_type=payload.mime_type,
            expected_size_bytes=payload.file_size_bytes,
            client=s3_client,
        )
        raw_bytes = fetch_evidence_bytes(object_key=payload.object_key, client=s3_client)
        if len(raw_bytes) != payload.file_size_bytes:
            raise UploadValidationError(
                "Declared file_size_bytes does not match the uploaded object in storage.",
                status_code=422,
            )
        normalized_image = validate_and_normalize_evidence_image(
            raw_bytes=raw_bytes,
            expected_mime_type=payload.mime_type,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    locked_complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(locked_complaint, current_user)
    _ensure_mutable_draft(locked_complaint)

    existing_ids = session.exec(
        select(ComplaintEvidence.id).where(ComplaintEvidence.complaint_id == locked_complaint.id)
    ).all()
    if len(existing_ids) >= MAX_PHOTOS_PER_COMPLAINT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"A maximum of {MAX_PHOTOS_PER_COMPLAINT} photographs can be attached "
                "to a complaint."
            ),
        )

    duplicate = session.exec(
        select(ComplaintEvidence).where(
            ComplaintEvidence.object_key.in_(  # type: ignore[attr-defined]
                (payload.object_key, same_ext_key, final_object_key)
            )
        )
    ).first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Evidence object key is already attached to a complaint.",
        )

    stored_new_object = final_object_key != payload.object_key
    try:
        upload_evidence_bytes(
            data=normalized_image.data,
            object_key=final_object_key,
            mime_type=normalized_image.mime_type,
            client=s3_client,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    evidence = ComplaintEvidence(
        complaint_id=locked_complaint.id,
        evidence_type=payload.evidence_type,
        object_key=final_object_key,
        mime_type=normalized_image.mime_type,
        file_size_bytes=len(normalized_image.data),
    )
    session.add(evidence)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        if stored_new_object:
            still_attached = session.exec(
                select(ComplaintEvidence.id).where(
                    ComplaintEvidence.object_key == final_object_key
                )
            ).first()
            if still_attached is None:
                _cleanup_evidence_objects(evidence_keys=[final_object_key], s3_client=s3_client)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Evidence object key is already attached to a complaint.",
        ) from exc
    except SQLAlchemyError as exc:
        session.rollback()
        if stored_new_object:
            _cleanup_evidence_objects(evidence_keys=[final_object_key], s3_client=s3_client)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to persist complaint evidence.",
        ) from exc

    if stored_new_object:
        _cleanup_evidence_objects(evidence_keys=[payload.object_key], s3_client=s3_client)

    session.refresh(evidence)
    return evidence


def delete_complaint_evidence(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    evidence_id: uuid.UUID,
    s3_client: S3DocumentClientProtocol,
) -> None:
    """Remove an evidence item from a mutable BORRADOR complaint and delete its S3 object."""
    complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    evidence = session.get(ComplaintEvidence, evidence_id)
    if evidence is None or evidence.complaint_id != complaint.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint evidence not found.",
        )

    object_key = evidence.object_key
    mutable_parent_subquery = select(Complaint.id).where(
        Complaint.id == complaint.id,
        Complaint.is_immutable == sa.false(),
        Complaint.status == ComplaintStatus.BORRADOR,
    )
    delete_result = session.execute(
        sa.delete(ComplaintEvidence).where(
            ComplaintEvidence.id == evidence.id,
            ComplaintEvidence.complaint_id == complaint.id,
            ComplaintEvidence.complaint_id.in_(mutable_parent_subquery),
        )
    )
    if delete_result.rowcount != 1:
        session.rollback()
        latest = _get_complaint_or_404(session, complaint_id)
        _ensure_mutable_draft(latest)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint evidence not found.",
        )

    session.commit()
    _cleanup_evidence_objects(evidence_keys=[object_key], s3_client=s3_client)


def _next_tracking_sequence(*, session: Session, year: int) -> int:
    suffix = f"-{year}"
    max_code = session.exec(
        select(sa.func.max(Complaint.tracking_code)).where(
            Complaint.tracking_code.is_not(None),  # type: ignore[union-attr]
            Complaint.tracking_code.like(f"SOS-______-{year}"),  # type: ignore[union-attr]
        )
    ).one()
    if max_code and TRACKING_CODE_PATTERN.fullmatch(max_code):
        return int(max_code.split("-")[1]) + 1

    existing_codes = session.exec(
        select(Complaint.tracking_code).where(
            Complaint.tracking_code.is_not(None),  # type: ignore[union-attr]
            Complaint.tracking_code.like(f"SOS-%{suffix}"),  # type: ignore[union-attr]
        )
    ).all()
    max_seq = 0
    for code in existing_codes:
        if not code or not TRACKING_CODE_PATTERN.fullmatch(code):
            continue
        seq_part = int(code.split("-")[1])
        if seq_part > max_seq:
            max_seq = seq_part
    return max_seq + 1


def _cleanup_document_object(*, object_key: str, s3_client: S3DocumentClientProtocol) -> None:
    """Best-effort cleanup if PDF upload succeeded before a failed DB commit."""
    bucket = get_settings().MINIO_BUCKET_DOCUMENTS.strip()
    try:
        delete_storage_object(object_key=object_key, bucket=bucket, client=s3_client)
    except UploadValidationError as exc:
        logger.warning("Failed to clean up uncommitted PDF %s: %s", object_key, exc)


def submit_complaint(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3DocumentClientProtocol,
) -> Complaint:
    """Validate profile, authority, animal details, and 0-3 photos; freeze and upload PDF."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    missing_fields = [
        field_name
        for field_name, value in (
            ("full_name", current_user.full_name),
            ("ci_number", current_user.ci_number),
            ("address", current_user.address),
        )
        if not value or not value.strip()
    ]
    if missing_fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Complete your user profile before submitting the complaint: "
                f"{', '.join(missing_fields)}."
            ),
        )

    if complaint.target_authority is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Select a target authority (FISCALIA or FELCDA) before submitting the complaint."
            ),
        )

    meaningful_animal_desc = " ".join((complaint.animal_description or "").split())
    if len(meaningful_animal_desc) < 15:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Complete the affected animal description (at least 15 characters) before "
                "submitting the complaint."
            ),
        )

    photo_count = len(complaint.evidences)
    if photo_count > MAX_PHOTOS_PER_COMPLAINT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Attach at most {MAX_PHOTOS_PER_COMPLAINT} photographs before submitting "
                "the complaint."
            ),
        )

    submission_time = utc_now()
    year = submission_time.astimezone(_BOLIVIA_TZ).year
    min_next_seq = 1

    for _attempt in range(5):
        seq = max(min_next_seq, _next_tracking_sequence(session=session, year=year))
        min_next_seq = seq + 1
        tracking_code = f"SOS-{seq:06d}-{year}"
        object_key = f"complaints/{complaint.id}/{tracking_code}.pdf"

        claim_stmt = (
            sa.update(Complaint)
            .where(
                Complaint.id == complaint.id,
                Complaint.is_immutable == sa.false(),
                Complaint.status == ComplaintStatus.BORRADOR,
            )
            .values(
                tracking_code=tracking_code,
                submitted_at=submission_time,
                status=ComplaintStatus.ENVIADA,
                is_immutable=True,
                pdf_url=object_key,
            )
            .execution_options(synchronize_session=False)
        )
        try:
            claim_result = session.execute(claim_stmt)
        except IntegrityError:
            session.rollback()
            complaint = _get_complaint_or_404(session, complaint_id)
            _ensure_mutable_draft(complaint)
            continue

        if claim_result.rowcount != 1:
            session.rollback()
            complaint = _get_complaint_or_404(session, complaint_id)
            _ensure_mutable_draft(complaint)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Complaint state changed concurrently; cannot submit.",
            )

        complaint.tracking_code = tracking_code
        complaint.submitted_at = submission_time
        complaint.status = ComplaintStatus.ENVIADA
        complaint.is_immutable = True
        complaint.pdf_url = object_key

        try:
            with session.no_autoflush:
                pdf_bytes = render_complaint_pdf_bytes(
                    session=session,
                    complaint=complaint,
                    owner=current_user,
                    s3_client=s3_client,
                )
        except HTTPException:
            session.rollback()
            raise

        try:
            stored_key = upload_document_bytes(
                data=pdf_bytes,
                object_key=object_key,
                mime_type="application/pdf",
                client=s3_client,
            )
        except UploadValidationError as exc:
            session.rollback()
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        try:
            session.expire(complaint)
            session.commit()
            return _get_complaint_or_404(session, complaint_id)
        except IntegrityError:
            session.rollback()
            _cleanup_document_object(object_key=stored_key, s3_client=s3_client)
            complaint = _get_complaint_or_404(session, complaint_id)
            _ensure_mutable_draft(complaint)
            continue
        except SQLAlchemyError as exc:
            session.rollback()
            _cleanup_document_object(object_key=stored_key, s3_client=s3_client)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to finalize complaint submission.",
            ) from exc

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Could not allocate a unique tracking code; please retry.",
    )


def get_complaint_pdf_download_url(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3ClientProtocol,
) -> PresignedDownloadResult:
    """Return a 180-second presigned GET URL for a submitted complaint's PDF."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_read_access(complaint, current_user)
    if not complaint.is_immutable or not complaint.pdf_url:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="PDF document is only available after the complaint has been submitted.",
        )
    try:
        return generate_presigned_download(object_key=complaint.pdf_url, client=s3_client)
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
