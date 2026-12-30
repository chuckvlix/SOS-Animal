"""Thin FastAPI router for presigned S3/MinIO uploads."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.dependencies import CurrentUser
from app.core.rate_limit import get_user_or_ip_key, limiter
from app.core.storage import S3ClientProtocol, get_s3_client
from app.modules.storage import service
from app.modules.storage.schemas import PresignedUploadRequest, PresignedUploadResponse

router = APIRouter(prefix="/storage", tags=["Storage"])


@router.post("/presigned-upload", response_model=PresignedUploadResponse)
@limiter.limit("20/hour", key_func=get_user_or_ip_key)
def request_presigned_upload(
    request: Request,
    payload: PresignedUploadRequest,
    _current_user: CurrentUser,
    s3_client: Annotated[S3ClientProtocol, Depends(get_s3_client)],
) -> PresignedUploadResponse:
    """Validate photo metadata and return a 180-second presigned MinIO PUT URL.

    The caller must execute the HTTP PUT using the exact byte size and lowercase
    Content-Type header signed in the returned URL.
    """
    _ = request
    return service.request_evidence_presigned_upload(
        mime_type=payload.mime_type,
        file_size_bytes=payload.file_size_bytes,
        s3_client=s3_client,
    )
