"""Pydantic schemas for presigned MinIO/S3 object storage uploads."""

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator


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
