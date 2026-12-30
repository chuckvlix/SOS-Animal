"""Pydantic v2 request and response schemas for lost pet reports."""

import math
import re
import unicodedata
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    field_validator,
    model_validator,
)

from app.core.database import has_disallowed_control_chars, utc_now
from app.modules.auth.schemas import PHONE_PATTERN
from app.modules.lost_pets.models import LostPetSpecies, LostPetStatus

PENDING_PHOTO_KEY_PATTERN = re.compile(
    r"^evidences/pending/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"\.(jpg|png|webp)$"
)
_BOLIVIA_TZ = timezone(timedelta(hours=-4))
_MAX_REWARD_AMOUNT = Decimal("1000000.00")


def _strip_if_str(value: object) -> object:
    if isinstance(value, str):
        return value.strip()
    return value


def _reject_bool_or_non_finite(value: object, label: str) -> object:
    if isinstance(value, bool):
        raise ValueError(f"{label} must be a valid number, not a boolean.")
    if isinstance(value, (int, float)) and not math.isfinite(float(value)):
        raise ValueError(f"{label} must be a finite number.")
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


def _coerce_lost_date(value: object) -> object:
    if isinstance(value, datetime):
        normalized = (
            value.replace(tzinfo=UTC).astimezone(_BOLIVIA_TZ)
            if value.tzinfo is None
            else value.astimezone(_BOLIVIA_TZ)
        )
        return normalized.date()
    return value


def _validate_lost_date(value: date) -> date:
    bolivia_today = utc_now().astimezone(_BOLIVIA_TZ).date()
    if value > bolivia_today:
        raise ValueError("lost_date cannot be in the future.")
    return value


def _validate_contact_phone(value: str) -> str:
    cleaned = value.strip()
    if has_disallowed_control_chars(cleaned):
        raise ValueError("contact_phone contains disallowed control or invisible characters.")
    if len(cleaned) < 7 or len(cleaned) > 30:
        raise ValueError("contact_phone must be between 7 and 30 characters.")
    if not PHONE_PATTERN.fullmatch(cleaned):
        raise ValueError("contact_phone contains invalid characters.")
    digit_count = sum(1 for ch in cleaned if ch.isdigit())
    if digit_count < 7:
        raise ValueError("contact_phone must contain at least 7 digits.")
    return cleaned


def _validate_reward_amount(value: object) -> Decimal | None:
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError("reward_amount must be a valid positive number, not a boolean.")
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return None
        raw = cleaned
    elif isinstance(value, (int, float, Decimal)):
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError("reward_amount must be a finite number.")
        raw = str(value)
    else:
        raise ValueError("reward_amount must be a numeric value.")
    try:
        dec = Decimal(raw)
    except InvalidOperation as exc:
        raise ValueError("reward_amount must be a valid decimal number.") from exc
    if not dec.is_finite():
        raise ValueError("reward_amount must be a finite number.")
    quantized = dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if quantized <= Decimal("0"):
        raise ValueError("reward_amount must be greater than 0.")
    if quantized > _MAX_REWARD_AMOUNT:
        raise ValueError(f"reward_amount cannot exceed {_MAX_REWARD_AMOUNT}.")
    return quantized


def _validate_photo_object_key(value: str) -> str:
    cleaned = value.strip()
    if not PENDING_PHOTO_KEY_PATTERN.fullmatch(cleaned):
        raise ValueError(
            "photo_object_key must be a valid UUIDv4 key under evidences/pending/."
        )
    return cleaned


def _validate_photo_mime_type(value: str) -> str:
    cleaned = value.strip().lower()
    if cleaned not in {"image/jpeg", "image/png", "image/webp"}:
        raise ValueError("photo_mime_type must be one of image/jpeg, image/png, image/webp.")
    return cleaned


class LostPetCreateRequest(BaseModel):
    """Payload submitted by an authenticated citizen to report a lost pet."""

    model_config = ConfigDict(extra="forbid")

    species: LostPetSpecies
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=10, max_length=1500)
    lost_date: date
    lost_zone: str = Field(min_length=3, max_length=255)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    contact_phone: str = Field(min_length=7, max_length=30)
    reward_amount: Decimal | None = Field(default=None)
    photo_object_key: str = Field(max_length=500)
    photo_mime_type: str = Field(max_length=100)
    photo_size_bytes: StrictInt = Field(gt=0)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _clean_single_line_text(value, "name", 1, 100)

    @field_validator("description", mode="before")
    @classmethod
    def strip_description(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        return _clean_multiline_text(value, "description", 10, 1500)

    @field_validator("lost_date", mode="before")
    @classmethod
    def coerce_lost_date(cls, value: object) -> object:
        return _coerce_lost_date(value)

    @field_validator("lost_date")
    @classmethod
    def validate_lost_date(cls, value: date) -> date:
        return _validate_lost_date(value)

    @field_validator("lost_zone", mode="before")
    @classmethod
    def strip_lost_zone(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("lost_zone")
    @classmethod
    def validate_lost_zone(cls, value: str) -> str:
        return _clean_single_line_text(value, "lost_zone", 3, 255)

    @field_validator("latitude", "longitude", mode="before")
    @classmethod
    def check_coords(cls, value: object) -> object:
        return _reject_bool_or_non_finite(value, "Coordinate")

    @field_validator("contact_phone", mode="before")
    @classmethod
    def strip_phone(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("contact_phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return _validate_contact_phone(value)

    @field_validator("reward_amount", mode="before")
    @classmethod
    def parse_reward(cls, value: object) -> Decimal | None:
        return _validate_reward_amount(value)

    @field_validator("photo_object_key")
    @classmethod
    def validate_photo_key(cls, value: str) -> str:
        return _validate_photo_object_key(value)

    @field_validator("photo_mime_type")
    @classmethod
    def validate_photo_mime(cls, value: str) -> str:
        return _validate_photo_mime_type(value)

    @model_validator(mode="after")
    def validate_coord_pair(self) -> Self:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be provided together.")
        return self


class LostPetUpdateRequest(BaseModel):
    """Partial update payload allowed only while the report status is EXTRAVIADA."""

    model_config = ConfigDict(extra="forbid")

    species: LostPetSpecies | None = None
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, min_length=10, max_length=1500)
    lost_date: date | None = None
    lost_zone: str | None = Field(default=None, min_length=3, max_length=255)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    contact_phone: str | None = Field(default=None, min_length=7, max_length=30)
    reward_amount: Decimal | None = None
    photo_object_key: str | None = Field(default=None, max_length=500)
    photo_mime_type: str | None = Field(default=None, max_length=100)
    photo_size_bytes: StrictInt | None = Field(default=None, gt=0)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_single_line_text(value, "name", 1, 100)

    @field_validator("description", mode="before")
    @classmethod
    def strip_description(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_multiline_text(value, "description", 10, 1500)

    @field_validator("lost_date", mode="before")
    @classmethod
    def coerce_lost_date(cls, value: object) -> object:
        return _coerce_lost_date(value)

    @field_validator("lost_date")
    @classmethod
    def validate_lost_date(cls, value: date | None) -> date | None:
        if value is None:
            return None
        return _validate_lost_date(value)

    @field_validator("lost_zone", mode="before")
    @classmethod
    def strip_lost_zone(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("lost_zone")
    @classmethod
    def validate_lost_zone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_single_line_text(value, "lost_zone", 3, 255)

    @field_validator("latitude", "longitude", mode="before")
    @classmethod
    def check_coords(cls, value: object) -> object:
        return _reject_bool_or_non_finite(value, "Coordinate")

    @field_validator("contact_phone", mode="before")
    @classmethod
    def strip_phone(cls, value: object) -> object:
        return _strip_if_str(value)

    @field_validator("contact_phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_contact_phone(value)

    @field_validator("reward_amount", mode="before")
    @classmethod
    def parse_reward(cls, value: object) -> Decimal | None:
        return _validate_reward_amount(value)

    @field_validator("photo_object_key")
    @classmethod
    def validate_photo_key(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_photo_object_key(value)

    @field_validator("photo_mime_type")
    @classmethod
    def validate_photo_mime(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_photo_mime_type(value)

    @model_validator(mode="after")
    def validate_grouped_fields(self) -> Self:
        fields_set = self.model_fields_set
        if not fields_set:
            raise ValueError("At least one field must be provided.")

        non_nullable_fields = {
            "species",
            "name",
            "description",
            "lost_date",
            "lost_zone",
            "contact_phone",
        }
        for field_name in non_nullable_fields:
            if field_name in fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")

        lat_set = "latitude" in fields_set
        lng_set = "longitude" in fields_set
        if lat_set or lng_set:
            if not (lat_set and lng_set):
                raise ValueError("latitude and longitude must be updated together.")
            if (self.latitude is None) != (self.longitude is None):
                raise ValueError("latitude and longitude must both be numbers or both be null.")

        photo_fields = {"photo_object_key", "photo_mime_type", "photo_size_bytes"}
        photo_set = photo_fields & fields_set
        if photo_set:
            if photo_set != photo_fields:
                raise ValueError(
                    "photo_object_key, photo_mime_type, and photo_size_bytes "
                    "must be provided together."
                )
            if (
                self.photo_object_key is None
                or self.photo_mime_type is None
                or self.photo_size_bytes is None
            ):
                raise ValueError("Photo replacement fields cannot be null.")

        return self


class LostPetArchiveRequest(BaseModel):
    """Optional moderation reason submitted when an admin archives a lost pet report."""

    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=255)

    @field_validator("reason", mode="before")
    @classmethod
    def normalize_reason(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            if not cleaned:
                return None
            return _clean_single_line_text(cleaned, "reason", 1, 255)
        raise ValueError("reason must be a string.")


class LostPetPublicCardRead(BaseModel):
    """Lean public card payload omitting phone, reward, description, and reporter identity."""

    id: uuid.UUID
    name: str
    lost_date: date
    lost_zone: str
    photo_url: str
    created_at: datetime


class LostPetPublicDetailRead(BaseModel):
    """Full public detail payload fetched only when opening a lost pet detail modal."""

    id: uuid.UUID
    species: LostPetSpecies
    name: str
    description: str
    lost_date: date
    lost_zone: str
    latitude: float | None
    longitude: float | None
    contact_phone: str
    reward_amount: float | None
    photo_url: str
    created_at: datetime


class LostPetOwnerRead(LostPetPublicDetailRead):
    """Owner view including status lifecycle and timestamps."""

    status: LostPetStatus
    archived_reason: str | None
    updated_at: datetime
    found_at: datetime | None
    archived_at: datetime | None


class LostPetAdminRead(LostPetOwnerRead):
    """Administrator view including reporter account identity for moderation."""

    user_id: uuid.UUID
    reporter_name: str
    reporter_email: str


class LostPetSpeciesStatRead(BaseModel):
    """Per-species aggregate counts for the University admin panel."""

    species: LostPetSpecies
    total: int
    active: int
    found: int
    archived: int


class LostPetStatsRead(BaseModel):
    """Global lost pet statistics separating found pets from admin-archived reports."""

    total_reported: int
    total_active: int
    total_found: int
    total_archived: int
    total_with_reward: int
    total_with_coordinates: int
    by_species: list[LostPetSpeciesStatRead]
