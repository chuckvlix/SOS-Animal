"""SQLModel table definitions for the lost_pets module."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

import sqlalchemy as sa
from sqlmodel import Field, SQLModel

from app.core.database import str_enum_type, utc_now


class LostPetSpecies(StrEnum):
    """Supported pet species categories for lost pet reports."""

    PERRO = "PERRO"
    GATO = "GATO"
    OTRO = "OTRO"


class LostPetStatus(StrEnum):
    """Lifecycle states distinguishing active, owner-found, and admin-archived reports."""

    EXTRAVIADA = "EXTRAVIADA"
    ENCONTRADA = "ENCONTRADA"
    ARCHIVADA = "ARCHIVADA"


class LostPet(SQLModel, table=True):
    """Citizen-submitted lost pet report with optional reward and coordinates."""

    __tablename__ = "lost_pets"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="users.id", index=True)
    species: LostPetSpecies = Field(
        sa_type=str_enum_type(LostPetSpecies),
        index=True,
    )
    name: str = Field(max_length=100)
    description: str = Field(sa_type=sa.Text)
    lost_date: date = Field(sa_type=sa.Date())
    lost_zone: str = Field(max_length=255)
    latitude: float | None = Field(default=None)
    longitude: float | None = Field(default=None)
    contact_phone: str = Field(max_length=30)
    reward_amount: Decimal | None = Field(
        default=None,
        sa_type=sa.Numeric(10, 2),
    )
    photo_object_key: str = Field(unique=True, max_length=500)
    photo_mime_type: str = Field(max_length=100)
    photo_size_bytes: int
    status: LostPetStatus = Field(
        default=LostPetStatus.EXTRAVIADA,
        sa_type=str_enum_type(LostPetStatus),
        index=True,
    )
    archived_reason: str | None = Field(default=None, max_length=255)
    created_at: datetime = Field(
        default_factory=utc_now,
        sa_type=sa.DateTime(timezone=True),
        index=True,
    )
    updated_at: datetime = Field(
        default_factory=utc_now,
        sa_type=sa.DateTime(timezone=True),
    )
    found_at: datetime | None = Field(
        default=None,
        sa_type=sa.DateTime(timezone=True),
    )
    archived_at: datetime | None = Field(
        default=None,
        sa_type=sa.DateTime(timezone=True),
    )
