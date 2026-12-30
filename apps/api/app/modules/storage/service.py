"""Service layer for presigned MinIO upload orchestration."""

from fastapi import HTTPException, status

from app.core.config import Settings, get_settings
from app.core.storage import (
    PENDING_EVIDENCE_PREFIX,
    S3ClientProtocol,
    UploadValidationError,
    generate_presigned_upload,
)
from app.modules.storage.schemas import PresignedUploadResponse


def _resolve_evidence_bucket(current_settings: Settings) -> tuple[str, str]:
    """Return the configured MinIO bucket and pending key prefix for complaint photos."""
    target_bucket = current_settings.MINIO_BUCKET_EVIDENCES.strip()
    if not target_bucket:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Evidence storage bucket is not configured.",
        )
    return target_bucket, PENDING_EVIDENCE_PREFIX


def request_evidence_presigned_upload(
    *,
    mime_type: str,
    file_size_bytes: int,
    s3_client: S3ClientProtocol,
) -> PresignedUploadResponse:
    """Validate upload metadata and generate a 180-second presigned MinIO PUT URL."""
    current_settings = get_settings()
    target_bucket, target_prefix = _resolve_evidence_bucket(current_settings)

    try:
        result = generate_presigned_upload(
            mime_type=mime_type,
            file_size_bytes=file_size_bytes,
            bucket=target_bucket,
            prefix=target_prefix,
            client=s3_client,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return PresignedUploadResponse(
        upload_url=result.upload_url,
        object_key=result.object_key,
        expires_in_seconds=result.expires_in_seconds,
    )
