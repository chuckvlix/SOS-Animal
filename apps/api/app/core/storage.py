import io
import warnings
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Protocol
from uuid import uuid4

import boto3
from botocore.client import BaseClient
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Request
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.core.config import Settings, get_settings
from app.core.dependencies import CurrentUser
from app.core.rate_limit import get_user_or_ip_key, limiter

PRESIGNED_UPLOAD_EXPIRY_SECONDS: int = 180
PENDING_EVIDENCE_PREFIX: str = "evidences/pending"
ATTACHED_EVIDENCE_PREFIX: str = "evidences"
MAX_IMAGE_PIXELS: int = 25_000_000
MAX_IMAGE_DIMENSION_PX: int = 1600
NORMALIZED_IMAGE_JPEG_QUALITY: int = 85

Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

MIME_TO_EXTENSION: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}

MIME_TO_PIL_FORMAT: dict[str, str] = {
    "image/jpeg": "JPEG",
    "image/png": "PNG",
    "image/webp": "WEBP",
}

ALLOWED_EVIDENCE_MIME_TYPES: frozenset[str] = frozenset(MIME_TO_EXTENSION.keys())


class UploadValidationError(ValueError):
    """Raised when upload metadata violates MIME type, prefix, or size constraints."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True, slots=True)
class PresignedUploadResult:
    """Result payload returned after generating a presigned PUT upload URL."""

    upload_url: str
    object_key: str
    expires_in_seconds: int


@dataclass(frozen=True, slots=True)
class PresignedDownloadResult:
    """Result payload returned after generating a presigned GET download URL."""

    download_url: str
    object_key: str
    expires_in_seconds: int


@dataclass(frozen=True, slots=True)
class NormalizedImage:
    """Sanitized, EXIF-stripped, resized JPEG payload produced by Pillow."""

    data: bytes
    mime_type: str
    extension: str


class S3ClientProtocol(Protocol):
    """Structural protocol for S3-compatible presigned URL clients."""

    def generate_presigned_url(
        self,
        ClientMethod: str,
        Params: dict[str, object],
        ExpiresIn: int,
    ) -> str: ...


class S3DocumentClientProtocol(S3ClientProtocol, Protocol):
    """Structural protocol for S3 clients supporting direct uploads, inspection, and deletion."""

    def put_object(
        self,
        *,
        Bucket: str,
        Key: str,
        Body: bytes,
        ContentType: str,
    ) -> object: ...

    def head_object(
        self,
        *,
        Bucket: str,
        Key: str,
    ) -> Mapping[str, object]: ...

    def get_object(
        self,
        *,
        Bucket: str,
        Key: str,
    ) -> Mapping[str, object]: ...

    def delete_object(
        self,
        *,
        Bucket: str,
        Key: str,
    ) -> object: ...


def validate_upload_metadata(
    mime_type: str,
    file_size_bytes: int,
    max_size_bytes: int | None = None,
) -> None:
    """Validate MIME whitelist and byte size limit before generating a presigned URL."""
    resolved_max_bytes = (
        get_settings().MAX_UPLOAD_SIZE_BYTES if max_size_bytes is None else max_size_bytes
    )
    normalized_mime = mime_type.strip().lower()
    if normalized_mime not in ALLOWED_EVIDENCE_MIME_TYPES:
        allowed = ", ".join(sorted(ALLOWED_EVIDENCE_MIME_TYPES))
        raise UploadValidationError(
            f"Unsupported MIME type '{mime_type}'. Allowed: {allowed}",
            status_code=415,
        )
    if isinstance(file_size_bytes, bool) or file_size_bytes <= 0:
        raise UploadValidationError(
            "File size must be greater than 0 bytes.",
            status_code=400,
        )
    if file_size_bytes > resolved_max_bytes:
        raise UploadValidationError(
            f"File size exceeds maximum allowed limit of {resolved_max_bytes} bytes.",
            status_code=413,
        )


def _sanitize_object_prefix(prefix: str) -> str:
    """Validate and normalize an S3 object key prefix without path traversal."""
    clean_prefix = prefix.strip().strip("/")
    if not clean_prefix or "\\" in clean_prefix:
        raise UploadValidationError("Upload prefix must be a non-empty relative path.", 400)
    segments = clean_prefix.split("/")
    if any(segment in {"", ".", ".."} for segment in segments):
        raise UploadValidationError("Upload prefix contains invalid path segments.", 400)
    return "/".join(segments)


def build_object_key(prefix: str, mime_type: str) -> str:
    """Generate a collision-free S3 object key using uuid4 and MIME-mapped extension."""
    clean_prefix = _sanitize_object_prefix(prefix)
    normalized_mime = mime_type.strip().lower()
    if normalized_mime not in MIME_TO_EXTENSION:
        allowed = ", ".join(sorted(ALLOWED_EVIDENCE_MIME_TYPES))
        raise UploadValidationError(
            f"Unsupported MIME type '{mime_type}'. Allowed: {allowed}",
            status_code=415,
        )
    extension = MIME_TO_EXTENSION[normalized_mime]
    return f"{clean_prefix}/{uuid4()}{extension}"


@lru_cache(maxsize=8)
def _cached_s3_client(
    endpoint_url: str,
    access_key: str,
    secret_key: str,
    use_ssl: bool,
) -> BaseClient:
    """Reuse configured SigV4 boto3 S3 clients across requests for identical settings."""
    return boto3.client(
        "s3",
        endpoint_url=endpoint_url,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="us-east-1",
        use_ssl=use_ssl,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def create_s3_client(endpoint_url: str) -> BaseClient:
    """Create or reuse a boto3 S3 client configured with SigV4 for MinIO compatibility."""
    current_settings = get_settings()
    clean_endpoint = endpoint_url.strip()
    lowered = clean_endpoint.lower()
    use_ssl = lowered.startswith("https://") or (
        not lowered.startswith("http://") and current_settings.MINIO_USE_SSL
    )
    return _cached_s3_client(
        clean_endpoint,
        current_settings.minio_access_key,
        current_settings.minio_secret_key,
        use_ssl,
    )


def generate_presigned_upload(
    *,
    mime_type: str,
    file_size_bytes: int,
    bucket: str | None = None,
    prefix: str = PENDING_EVIDENCE_PREFIX,
    client: S3ClientProtocol | None = None,
) -> PresignedUploadResult:
    """Validate file metadata and generate a 180-second presigned PUT URL."""
    current_settings = get_settings()
    target_bucket = current_settings.MINIO_BUCKET_EVIDENCES if bucket is None else bucket.strip()
    if not target_bucket:
        raise UploadValidationError("Target storage bucket must not be empty.", status_code=400)
    validate_upload_metadata(mime_type=mime_type, file_size_bytes=file_size_bytes)
    normalized_mime = mime_type.strip().lower()
    object_key = build_object_key(prefix=prefix, mime_type=normalized_mime)

    # Sign against the browser-reachable endpoint so the Host header matches on PUT.
    s3_client: S3ClientProtocol = client or create_s3_client(current_settings.MINIO_PUBLIC_ENDPOINT)
    upload_url = s3_client.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": target_bucket,
            "Key": object_key,
            "ContentType": normalized_mime,
            "ContentLength": file_size_bytes,
        },
        ExpiresIn=PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    )
    return PresignedUploadResult(
        upload_url=upload_url,
        object_key=object_key,
        expires_in_seconds=PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    )


class PresignedUploadRequest(BaseModel):
    """Metadata validated before issuing a time-limited S3/MinIO PUT URL for photos."""

    model_config = ConfigDict(extra="forbid")

    mime_type: str = Field(min_length=3, max_length=100)
    file_size_bytes: StrictInt = Field(gt=0)

    @field_validator("mime_type", mode="before")
    @classmethod
    def normalize_mime_type(cls, value: object) -> object:
        """Trim surrounding spaces and normalize MIME type casing before length checks."""
        if isinstance(value, str):
            return value.strip().lower()
        return value


class PresignedUploadResponse(BaseModel):
    """Presigned PUT URL details returned to authorized uploaders."""

    upload_url: str
    object_key: str
    expires_in_seconds: int


def get_s3_client() -> S3ClientProtocol:
    """FastAPI dependency providing an S3 client bound to the public MinIO endpoint."""
    return create_s3_client(get_settings().MINIO_PUBLIC_ENDPOINT)


def get_internal_s3_client() -> S3DocumentClientProtocol:
    """FastAPI dependency providing an S3 client bound to the internal MinIO endpoint."""
    return create_s3_client(get_settings().MINIO_ENDPOINT)


def _upload_storage_bytes(
    *,
    data: bytes,
    object_key: str,
    mime_type: str,
    bucket: str,
    empty_error_message: str,
    upload_error_message: str,
    client: S3DocumentClientProtocol | None = None,
) -> str:
    """Upload validated byte payloads to a MinIO bucket and return the sanitized key."""
    if not data:
        raise UploadValidationError(empty_error_message, status_code=400)
    clean_bucket = bucket.strip()
    if not clean_bucket:
        raise UploadValidationError("Target storage bucket must not be empty.", status_code=400)
    clean_key = _sanitize_object_prefix(object_key)
    s3_client = client or create_s3_client(get_settings().MINIO_ENDPOINT)
    try:
        s3_client.put_object(
            Bucket=clean_bucket,
            Key=clean_key,
            Body=data,
            ContentType=mime_type.strip().lower(),
        )
    except (BotoCoreError, ClientError) as exc:
        raise UploadValidationError(upload_error_message, status_code=502) from exc
    return clean_key


def upload_document_bytes(
    *,
    data: bytes,
    object_key: str,
    mime_type: str = "application/pdf",
    bucket: str | None = None,
    client: S3DocumentClientProtocol | None = None,
) -> str:
    """Upload server-generated document bytes to MinIO and return the sanitized object key."""
    current_settings = get_settings()
    target_bucket = current_settings.MINIO_BUCKET_DOCUMENTS if bucket is None else bucket
    return _upload_storage_bytes(
        data=data,
        object_key=object_key,
        mime_type=mime_type,
        bucket=target_bucket,
        empty_error_message="Document content must not be empty.",
        upload_error_message="Failed to store generated PDF document in object storage.",
        client=client,
    )


def upload_evidence_bytes(
    *,
    data: bytes,
    object_key: str,
    mime_type: str = "image/jpeg",
    bucket: str | None = None,
    client: S3DocumentClientProtocol | None = None,
) -> str:
    """Upload sanitized evidence image bytes to MinIO and return the sanitized object key."""
    current_settings = get_settings()
    target_bucket = current_settings.MINIO_BUCKET_EVIDENCES if bucket is None else bucket
    return _upload_storage_bytes(
        data=data,
        object_key=object_key,
        mime_type=mime_type,
        bucket=target_bucket,
        empty_error_message="Evidence image content must not be empty.",
        upload_error_message="Failed to store sanitized evidence image in object storage.",
        client=client,
    )


def generate_presigned_download(
    *,
    object_key: str,
    bucket: str | None = None,
    client: S3ClientProtocol | None = None,
) -> PresignedDownloadResult:
    """Generate a 180-second presigned GET URL for downloading an existing document."""
    current_settings = get_settings()
    target_bucket = (current_settings.MINIO_BUCKET_DOCUMENTS if bucket is None else bucket).strip()
    if not target_bucket:
        raise UploadValidationError("Target document bucket must not be empty.", status_code=400)
    clean_key = _sanitize_object_prefix(object_key)
    s3_client = client or create_s3_client(current_settings.MINIO_PUBLIC_ENDPOINT)
    download_url = s3_client.generate_presigned_url(
        ClientMethod="get_object",
        Params={"Bucket": target_bucket, "Key": clean_key},
        ExpiresIn=PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    )
    return PresignedDownloadResult(
        download_url=download_url,
        object_key=clean_key,
        expires_in_seconds=PRESIGNED_UPLOAD_EXPIRY_SECONDS,
    )


def _is_s3_not_found_error(exc: ClientError) -> bool:
    error_code = str(exc.response.get("Error", {}).get("Code", ""))
    status_code = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
    return error_code in {"404", "NoSuchKey", "NotFound"} or status_code == 404


def verify_evidence_object(
    *,
    object_key: str,
    expected_mime_type: str,
    expected_size_bytes: int,
    bucket: str | None = None,
    client: S3DocumentClientProtocol | None = None,
) -> str:
    """Confirm an evidence object exists in MinIO and matches declared MIME and byte size."""
    current_settings = get_settings()
    target_bucket = (current_settings.MINIO_BUCKET_EVIDENCES if bucket is None else bucket).strip()
    if not target_bucket:
        raise UploadValidationError("Target storage bucket must not be empty.", status_code=400)
    clean_key = _sanitize_object_prefix(object_key)
    s3_client = client or create_s3_client(current_settings.MINIO_ENDPOINT)
    try:
        metadata = s3_client.head_object(Bucket=target_bucket, Key=clean_key)
    except ClientError as exc:
        if _is_s3_not_found_error(exc):
            raise UploadValidationError(
                "Uploaded evidence object was not found in storage.",
                status_code=422,
            ) from exc
        raise UploadValidationError(
            "Failed to verify evidence object in object storage.",
            status_code=502,
        ) from exc
    except BotoCoreError as exc:
        raise UploadValidationError(
            "Failed to verify evidence object in object storage.",
            status_code=502,
        ) from exc

    raw_size = metadata.get("ContentLength")
    if isinstance(raw_size, bool) or not isinstance(raw_size, int) or raw_size <= 0:
        raise UploadValidationError(
            "Stored evidence object has an invalid byte size.",
            status_code=422,
        )
    max_bytes = current_settings.MAX_UPLOAD_SIZE_BYTES
    if raw_size > max_bytes:
        raise UploadValidationError(
            f"File size exceeds maximum allowed limit of {max_bytes} bytes.",
            status_code=413,
        )
    if raw_size != expected_size_bytes:
        raise UploadValidationError(
            "Declared file_size_bytes does not match the uploaded object in storage.",
            status_code=422,
        )

    raw_mime = metadata.get("ContentType")
    if isinstance(raw_mime, str) and raw_mime.strip():
        actual_mime = raw_mime.split(";", 1)[0].strip().lower()
        if actual_mime != expected_mime_type.strip().lower():
            raise UploadValidationError(
                "Declared mime_type does not match the uploaded object in storage.",
                status_code=422,
            )
    return clean_key


def delete_storage_object(
    *,
    object_key: str,
    bucket: str,
    client: S3DocumentClientProtocol | None = None,
) -> None:
    """Delete an object from MinIO by key (idempotent on missing objects)."""
    clean_bucket = bucket.strip()
    if not clean_bucket:
        raise UploadValidationError("Target storage bucket must not be empty.", status_code=400)
    clean_key = _sanitize_object_prefix(object_key)
    s3_client = client or create_s3_client(get_settings().MINIO_ENDPOINT)
    try:
        s3_client.delete_object(Bucket=clean_bucket, Key=clean_key)
    except ClientError as exc:
        if _is_s3_not_found_error(exc):
            return
        raise UploadValidationError(
            "Failed to remove object from storage.",
            status_code=502,
        ) from exc
    except BotoCoreError as exc:
        raise UploadValidationError(
            "Failed to remove object from storage.",
            status_code=502,
        ) from exc


def fetch_evidence_bytes(
    *,
    object_key: str,
    bucket: str | None = None,
    client: S3DocumentClientProtocol | None = None,
) -> bytes:
    """Download verified evidence image bytes from MinIO for PDF photographic annex embedding."""
    current_settings = get_settings()
    target_bucket = (current_settings.MINIO_BUCKET_EVIDENCES if bucket is None else bucket).strip()
    if not target_bucket:
        raise UploadValidationError("Target storage bucket must not be empty.", status_code=400)
    clean_key = _sanitize_object_prefix(object_key)
    s3_client = client or create_s3_client(current_settings.MINIO_ENDPOINT)
    try:
        response = s3_client.get_object(Bucket=target_bucket, Key=clean_key)
    except ClientError as exc:
        if _is_s3_not_found_error(exc):
            raise UploadValidationError(
                "Uploaded evidence photo was not found in storage.",
                status_code=422,
            ) from exc
        raise UploadValidationError(
            "Failed to read evidence photo from object storage.",
            status_code=502,
        ) from exc
    except BotoCoreError as exc:
        raise UploadValidationError(
            "Failed to read evidence photo from object storage.",
            status_code=502,
        ) from exc

    body = response.get("Body")
    read_fn = getattr(body, "read", None)
    raw_bytes = read_fn() if callable(read_fn) else body
    if not isinstance(raw_bytes, (bytes, bytearray)) or len(raw_bytes) == 0:
        raise UploadValidationError("Stored evidence photo is empty.", status_code=422)
    if len(raw_bytes) > current_settings.MAX_UPLOAD_SIZE_BYTES:
        raise UploadValidationError(
            "Stored evidence photo exceeds maximum allowed byte size.",
            status_code=413,
        )
    return bytes(raw_bytes)


def validate_and_normalize_evidence_image(
    *,
    raw_bytes: bytes,
    expected_mime_type: str,
) -> NormalizedImage:
    """Verify real image bytes with Pillow, guard against pixel bombs, strip EXIF, and resize."""
    if not raw_bytes:
        raise UploadValidationError("Uploaded evidence photo is empty.", status_code=422)
    current_settings = get_settings()
    if len(raw_bytes) > current_settings.MAX_UPLOAD_SIZE_BYTES:
        raise UploadValidationError(
            "Uploaded evidence photo exceeds maximum allowed byte size.",
            status_code=413,
        )

    normalized_mime = expected_mime_type.strip().lower()
    expected_format = MIME_TO_PIL_FORMAT.get(normalized_mime)
    if expected_format is None:
        raise UploadValidationError(
            f"Unsupported MIME type '{expected_mime_type}'.",
            status_code=415,
        )

    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        try:
            with Image.open(io.BytesIO(raw_bytes)) as probe:
                if probe.format != expected_format:
                    raise UploadValidationError(
                        "Uploaded file image format does not match declared MIME type.",
                        status_code=422,
                    )
                width, height = probe.size
                if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
                    raise UploadValidationError(
                        "Uploaded image dimensions exceed maximum allowed pixel limit.",
                        status_code=422,
                    )
                probe.verify()
        except UploadValidationError:
            raise
        except (Image.DecompressionBombWarning, Image.DecompressionBombError) as exc:
            raise UploadValidationError(
                "Uploaded image exceeds safe pixel decompression limits.",
                status_code=422,
            ) from exc
        except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as exc:
            raise UploadValidationError(
                "Uploaded file is not a valid or readable image.",
                status_code=422,
            ) from exc

        try:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                img.load()
                transposed = ImageOps.exif_transpose(img)
                if transposed.mode in {"RGBA", "LA"} or (
                    transposed.mode == "P" and "transparency" in transposed.info
                ):
                    rgba = transposed.convert("RGBA")
                    background = Image.new("RGB", rgba.size, (255, 255, 255))
                    background.paste(rgba, mask=rgba.getchannel("A"))
                    rgb_image = background
                elif transposed.mode != "RGB":
                    rgb_image = transposed.convert("RGB")
                else:
                    rgb_image = transposed.copy()

                rgb_image.thumbnail(
                    (MAX_IMAGE_DIMENSION_PX, MAX_IMAGE_DIMENSION_PX),
                    Image.Resampling.LANCZOS,
                )
                output = io.BytesIO()
                rgb_image.save(
                    output,
                    format="JPEG",
                    quality=NORMALIZED_IMAGE_JPEG_QUALITY,
                    optimize=True,
                )
                normalized_bytes = output.getvalue()
        except (Image.DecompressionBombWarning, Image.DecompressionBombError) as exc:
            raise UploadValidationError(
                "Uploaded image exceeds safe pixel decompression limits.",
                status_code=422,
            ) from exc
        except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as exc:
            raise UploadValidationError(
                "Uploaded image could not be decoded safely.",
                status_code=422,
            ) from exc

    if not normalized_bytes:
        raise UploadValidationError("Normalized image output is empty.", status_code=422)
    if len(normalized_bytes) > current_settings.MAX_UPLOAD_SIZE_BYTES:
        raise UploadValidationError(
            "Normalized evidence photo exceeds maximum allowed byte size.",
            status_code=413,
        )

    return NormalizedImage(
        data=normalized_bytes,
        mime_type="image/jpeg",
        extension=".jpg",
    )


def resolve_attached_evidence_key(
    object_key: str,
    *,
    target_extension: str | None = None,
) -> str:
    """Map an expiring pending upload key to its durable attached key."""
    clean_key = _sanitize_object_prefix(object_key)
    pending_prefix = f"{PENDING_EVIDENCE_PREFIX}/"
    if clean_key.startswith(pending_prefix):
        suffix = clean_key.removeprefix(pending_prefix)
        resolved = f"{ATTACHED_EVIDENCE_PREFIX}/{suffix}"
    else:
        resolved = clean_key
    if target_extension is not None:
        stem, _dot, _ext = resolved.rpartition(".")
        if stem:
            resolved = f"{stem}{target_extension}"
    return resolved


def _resolve_evidence_bucket(current_settings: Settings) -> tuple[str, str]:
    """Return the configured MinIO bucket and pending key prefix for complaint photos."""
    target_bucket = current_settings.MINIO_BUCKET_EVIDENCES.strip()
    if not target_bucket:
        raise HTTPException(
            status_code=500,
            detail="Evidence storage bucket is not configured.",
        )
    return target_bucket, PENDING_EVIDENCE_PREFIX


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
    current_settings = get_settings()
    target_bucket, target_prefix = _resolve_evidence_bucket(current_settings)

    try:
        result = generate_presigned_upload(
            mime_type=payload.mime_type,
            file_size_bytes=payload.file_size_bytes,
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
