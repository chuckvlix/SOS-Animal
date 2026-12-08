"""Pydantic v2 request/response schemas for complaints, offense catalog, and tracking."""

import math
import re
import unicodedata
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from app.core.database import utc_now
from app.modules.auth.schemas import has_disallowed_control_chars
from app.modules.complaints.models import (
    ComplaintStatus,
    EvidenceType,
    OffenseMainType,
    TargetAuthority,
)

EVIDENCE_OBJECT_KEY_PATTERN = re.compile(
    r"^evidences/(?:pending/)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"\.(jpg|png|webp)$"
)
TRACKING_CODE_PATTERN = re.compile(r"^SOS-[0-9]{6}-[0-9]{4}$")
DEFAULT_ACCUSED_NAME = "Autor o autores"
_BOLIVIA_TZ = timezone(timedelta(hours=-4))


def _strip_if_str(value: object) -> object:
    if isinstance(value, str):
        return value.strip()
    return value


def _reject_bool_or_non_finite(value: object) -> object:
    if isinstance(value, bool):
        raise ValueError("Coordinate must be a valid number, not a boolean.")
    if isinstance(value, (int, float)) and not math.isfinite(float(value)):
        raise ValueError("Coordinate must be a finite number.")
    return value


def _clean_single_line_text(value: str, field_name: str, min_len: int, max_len: int) -> str:
    cleaned = value.strip()
    if has_disallowed_control_chars(cleaned):
        raise ValueError(f"{field_name} contains disallowed control or invisible characters.")
    if len(cleaned) < min_len or len(cleaned) > max_len:
        raise ValueError(f"{field_name} must be between {min_len} and {max_len} characters.")
    if len(" ".join(cleaned.split())) < min_len:
        raise ValueError(f"{field_name} must contain at least {min_len} meaningful characters.")
    if "<" in cleaned or ">" in cleaned:
        raise ValueError(f"{field_name} must not contain '<' or '>' characters.")
    return cleaned


def _clean_multiline_text(value: str, field_name: str, min_len: int, max_len: int) -> str:
    normalized = value.replace("\r\n", "\n").replace("\r", "\n").strip()
    for ch in normalized:
        if ch in {"\n", "\t"}:
            continue
        if unicodedata.category(ch) in {"Cc", "Cf", "Zl", "Zp"}:
            raise ValueError(f"{field_name} contains disallowed control or invisible characters.")
    if len(normalized) < min_len or len(normalized) > max_len:
        raise ValueError(f"{field_name} must be between {min_len} and {max_len} characters.")
    if len(" ".join(normalized.split())) < min_len:
        raise ValueError(f"{field_name} must contain at least {min_len} meaningful characters.")
    if "<" in normalized or ">" in normalized:
        raise ValueError(f"{field_name} must not contain '<' or '>' characters.")
    return normalized


def _coerce_incident_date(value: object) -> object:
    if isinstance(value, datetime):
        normalized = (
            value.replace(tzinfo=UTC).astimezone(_BOLIVIA_TZ)
            if value.tzinfo is None
            else value.astimezone(_BOLIVIA_TZ)
        )
        return normalized.date()
    return value


def _normalize_incident_date(value: date) -> date:
    bolivia_today = utc_now().astimezone(_BOLIVIA_TZ).date()
    if value > bolivia_today:
        raise ValueError("incident_date cannot be in the future.")
    return value


def _normalize_accused_name(value: object) -> str:
    if value is None:
        return DEFAULT_ACCUSED_NAME
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return DEFAULT_ACCUSED_NAME
        return _clean_single_line_text(cleaned, "accused_name", 1, 200)
    raise ValueError("accused_name must be a string.")


def _normalize_optional_single_line(
    value: object,
    field_name: str,
    max_len: int,
) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return None
        return _clean_single_line_text(cleaned, field_name, 1, max_len)
    raise ValueError(f"{field_name} must be a string.")


class OffenseCategoryRead(BaseModel):
    """Public offense category output with statutory legal basis."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    main_type: OffenseMainType
    subtype_name: str
    legal_basis: str


class AccusedParty(BaseModel):
    """Structured accused party entry for a complaint."""

    model_config = ConfigDict(extra="forbid")

    first_name: str = Field(min_length=1, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=255)

    @field_validator("first_name", mode="before")
    @classmethod
    def strip_first_name(cls, value: object) -> object:
        """Trim surrounding spaces before enforcing length bounds."""
        return _strip_if_str(value)

    @field_validator("first_name")
    @classmethod
    def validate_first_name(cls, value: str) -> str:
        """Sanitize accused first name."""
        return _clean_single_line_text(value, "accused.first_name", 1, 100)

    @field_validator("last_name", mode="before")
    @classmethod
    def validate_last_name(cls, value: object) -> str | None:
        """Sanitize optional accused last name."""
        return _normalize_optional_single_line(value, "accused.last_name", 100)

    @field_validator("address", mode="before")
    @classmethod
    def validate_address(cls, value: object) -> str | None:
        """Sanitize optional accused notification address."""
        return _normalize_optional_single_line(value, "accused.address", 255)


class ComplaintWitness(BaseModel):
    """Optional witness entry attached to a complaint."""

    model_config = ConfigDict(extra="forbid")

    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)

    @field_validator("first_name", "last_name", mode="before")
    @classmethod
    def strip_names(cls, value: object) -> object:
        """Trim surrounding spaces before enforcing length bounds."""
        return _strip_if_str(value)

    @field_validator("first_name")
    @classmethod
    def validate_first_name(cls, value: str) -> str:
        """Sanitize witness first name."""
        return _clean_single_line_text(value, "witness.first_name", 1, 100)

    @field_validator("last_name")
    @classmethod
    def validate_last_name(cls, value: str) -> str:
        """Sanitize witness last name."""
        return _clean_single_line_text(value, "witness.last_name", 1, 100)


class ComplaintCreateRequest(BaseModel):
    """Payload to create a mutable citizen complaint draft (BORRADOR)."""

    model_config = ConfigDict(extra="forbid")

    offense_category_id: StrictInt = Field(gt=0)
    incident_date: date
    incident_address: str = Field(min_length=5, max_length=255)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0, allow_inf_nan=False)
    accused_name: str = Field(default=DEFAULT_ACCUSED_NAME, max_length=200)
    accused_address: str | None = Field(default=None, max_length=255)
    accused_parties: list[AccusedParty] = Field(default_factory=list, max_length=20)
    witnesses: list[ComplaintWitness] = Field(default_factory=list, max_length=20)
    target_authority: TargetAuthority | None = None
    animal_description: str = Field(min_length=15, max_length=1000)
    description: str = Field(min_length=10, max_length=5000)

    @field_validator("incident_address", "animal_description", "description", mode="before")
    @classmethod
    def strip_text_fields(cls, value: object) -> object:
        """Trim surrounding spaces before Pydantic checks length bounds."""
        return _strip_if_str(value)

    @field_validator("accused_name", mode="before")
    @classmethod
    def validate_accused_name(cls, value: object) -> str:
        """Default blank accused_name to 'Autor o autores' and sanitize."""
        return _normalize_accused_name(value)

    @field_validator("accused_address", mode="before")
    @classmethod
    def validate_accused_address(cls, value: object) -> str | None:
        """Sanitize optional accused notification address."""
        return _normalize_optional_single_line(value, "accused_address", 255)

    @field_validator("animal_description")
    @classmethod
    def validate_animal_description(cls, value: str) -> str:
        """Sanitize required affected animal description (min 15 meaningful chars)."""
        return _clean_multiline_text(value, "animal_description", 15, 1000)

    @field_validator("latitude", "longitude", mode="before")
    @classmethod
    def validate_coordinates(cls, value: object) -> object:
        """Reject boolean or non-finite coordinate inputs."""
        return _reject_bool_or_non_finite(value)

    @field_validator("incident_date", mode="before")
    @classmethod
    def coerce_incident_date(cls, value: object) -> object:
        """Convert datetime objects to Bolivia local date before date parsing."""
        return _coerce_incident_date(value)

    @field_validator("incident_date")
    @classmethod
    def validate_incident_date(cls, value: date) -> date:
        """Ensure incident_date is not in the future in Bolivia local time."""
        return _normalize_incident_date(value)

    @field_validator("incident_address")
    @classmethod
    def validate_incident_address(cls, value: str) -> str:
        """Sanitize single-line incident address."""
        return _clean_single_line_text(value, "incident_address", 5, 255)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        """Sanitize multiline complaint narrative."""
        return _clean_multiline_text(value, "description", 10, 5000)

    @model_validator(mode="after")
    def validate_coordinate_pair(self) -> Self:
        """Require latitude and longitude to be supplied or omitted together."""
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Both latitude and longitude must be provided together.")
        return self


class ComplaintUpdateRequest(BaseModel):
    """Partial update payload for a mutable BORRADOR complaint."""

    model_config = ConfigDict(extra="forbid")

    offense_category_id: StrictInt | None = Field(default=None, gt=0)
    incident_date: date | None = None
    incident_address: str | None = Field(default=None, min_length=5, max_length=255)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0, allow_inf_nan=False)
    accused_name: str | None = Field(default=None, max_length=200)
    accused_address: str | None = Field(default=None, max_length=255)
    accused_parties: list[AccusedParty] | None = Field(default=None, max_length=20)
    witnesses: list[ComplaintWitness] | None = Field(default=None, max_length=20)
    target_authority: TargetAuthority | None = None
    animal_description: str | None = Field(default=None, min_length=15, max_length=1000)
    description: str | None = Field(default=None, min_length=10, max_length=5000)

    @field_validator("incident_address", "animal_description", "description", mode="before")
    @classmethod
    def strip_text_fields(cls, value: object) -> object:
        """Trim surrounding spaces before Pydantic checks length bounds."""
        return _strip_if_str(value)

    @field_validator("accused_name", mode="before")
    @classmethod
    def validate_accused_name(cls, value: object) -> str:
        """Default blank accused_name to 'Autor o autores' and sanitize."""
        return _normalize_accused_name(value)

    @field_validator("accused_address", mode="before")
    @classmethod
    def validate_accused_address(cls, value: object) -> str | None:
        """Sanitize optional accused notification address."""
        return _normalize_optional_single_line(value, "accused_address", 255)

    @field_validator("animal_description")
    @classmethod
    def validate_animal_description(cls, value: str | None) -> str | None:
        """Sanitize optional patched affected animal description (min 15 chars)."""
        if value is None:
            return None
        return _clean_multiline_text(value, "animal_description", 15, 1000)

    @field_validator("latitude", "longitude", mode="before")
    @classmethod
    def validate_coordinates(cls, value: object) -> object:
        """Reject boolean or non-finite coordinate inputs."""
        return _reject_bool_or_non_finite(value)

    @field_validator("incident_date", mode="before")
    @classmethod
    def coerce_incident_date(cls, value: object) -> object:
        """Convert datetime objects to Bolivia local date before date parsing."""
        if value is None:
            return None
        return _coerce_incident_date(value)

    @field_validator("incident_date")
    @classmethod
    def validate_incident_date(cls, value: date | None) -> date | None:
        """Ensure optional incident_date is not in the future in Bolivia local time."""
        if value is None:
            return None
        return _normalize_incident_date(value)

    @field_validator("incident_address")
    @classmethod
    def validate_incident_address(cls, value: str | None) -> str | None:
        """Sanitize optional incident_address."""
        if value is None:
            return None
        return _clean_single_line_text(value, "incident_address", 5, 255)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        """Sanitize optional multiline complaint narrative."""
        if value is None:
            return None
        return _clean_multiline_text(value, "description", 10, 5000)

    @model_validator(mode="after")
    def validate_patch_fields(self) -> Self:
        """Reject empty PATCH bodies, non-nullable null overrides, and half-set coordinates."""
        if not self.model_fields_set:
            raise ValueError("At least one complaint field must be provided.")

        non_nullable = {
            "offense_category_id",
            "incident_date",
            "incident_address",
            "animal_description",
            "description",
            "accused_parties",
            "witnesses",
        }
        for field_name in self.model_fields_set & non_nullable:
            if getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be set to null.")

        coord_fields = {"latitude", "longitude"} & self.model_fields_set
        if coord_fields and (
            coord_fields != {"latitude", "longitude"}
            or (self.latitude is None) != (self.longitude is None)
        ):
            raise ValueError("Both latitude and longitude must be updated or cleared together.")
        return self


class ComplaintEvidenceCreateRequest(BaseModel):
    """Metadata payload linking an uploaded MinIO photo to a draft complaint."""

    model_config = ConfigDict(extra="forbid")

    evidence_type: EvidenceType = EvidenceType.FOTO
    object_key: str = Field(min_length=20, max_length=500)
    mime_type: str = Field(min_length=3, max_length=100)
    file_size_bytes: StrictInt = Field(gt=0)

    @field_validator("object_key", "mime_type", mode="before")
    @classmethod
    def normalize_strings(cls, value: object) -> object:
        """Trim surrounding whitespace before validating pattern and bounds."""
        return _strip_if_str(value)

    @field_validator("object_key")
    @classmethod
    def validate_object_key(cls, value: str) -> str:
        """Restrict object_key to evidences/(pending/)?<uuid4>.<ext> keys."""
        if not EVIDENCE_OBJECT_KEY_PATTERN.fullmatch(value):
            raise ValueError(
                "object_key must match 'evidences/<uuid4>.<ext>' or "
                "'evidences/pending/<uuid4>.<ext>' for an allowed evidence file."
            )
        return value

    @field_validator("mime_type")
    @classmethod
    def normalize_mime(cls, value: str) -> str:
        """Normalize MIME casing."""
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("mime_type must not be blank.")
        return cleaned


class ComplaintEvidenceRead(BaseModel):
    """Evidence attachment metadata returned inside complaint payloads."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    complaint_id: uuid.UUID
    evidence_type: EvidenceType
    object_key: str
    mime_type: str
    file_size_bytes: int
    created_at: datetime


class ComplaintRead(BaseModel):
    """Detailed complaint view for owner or institutional managers."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tracking_code: str | None
    user_id: uuid.UUID
    offense_category_id: int
    incident_date: date
    incident_address: str
    latitude: float | None
    longitude: float | None
    accused_name: str
    accused_address: str | None
    accused_parties: list[AccusedParty] = Field(default_factory=list)
    witnesses: list[ComplaintWitness] = Field(default_factory=list)
    target_authority: TargetAuthority | None = None
    animal_description: str | None
    description: str
    status: ComplaintStatus
    is_immutable: bool
    pdf_url: str | None
    created_at: datetime
    submitted_at: datetime | None
    offense_category: OffenseCategoryRead | None = None
    evidences: list[ComplaintEvidenceRead] = Field(default_factory=list)

    @field_validator("accused_parties", "witnesses", mode="before")
    @classmethod
    def coerce_none_lists(cls, value: object) -> object:
        """Default nullable JSON columns to empty lists during serialization."""
        return [] if value is None else value


class ComplaintPreviewResponse(BaseModel):
    """Step 4/5 preview payload for the Documento de Denuncia."""

    complaint_id: uuid.UUID
    title: Literal["DOCUMENTO DE DENUNCIA"] = "DOCUMENTO DE DENUNCIA"
    html_preview: str


class ComplaintDownloadUrlResponse(BaseModel):
    """Presigned download URL response for a submitted Documento de Denuncia PDF."""

    download_url: str
    object_key: str
    expires_in_seconds: int


class ComplaintCategoryStat(BaseModel):
    """Submitted complaint count grouped by offense category."""

    category_id: int
    main_type: OffenseMainType
    subtype_name: str
    count: int


class ComplaintStatsRead(BaseModel):
    """Historical and statistical summary for the University admin panel."""

    total_submitted: int
    total_maltrato: int
    total_biocidio: int
    total_with_coordinates: int
    total_photos: int
    by_category: list[ComplaintCategoryStat]
