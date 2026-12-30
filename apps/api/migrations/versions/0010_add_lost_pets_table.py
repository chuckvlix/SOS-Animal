"""add_lost_pets_table

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-29 17:20:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create lost_pets table with status/species indexes and unique photo_object_key."""
    op.create_table(
        "lost_pets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "species",
            sa.Enum("PERRO", "GATO", "OTRO", name="lostpetspecies", native_enum=False, length=32),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("lost_date", sa.Date(), nullable=False),
        sa.Column("lost_zone", sa.String(length=255), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column("contact_phone", sa.String(length=30), nullable=False),
        sa.Column("reward_amount", sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column("photo_object_key", sa.String(length=500), nullable=False),
        sa.Column("photo_mime_type", sa.String(length=100), nullable=False),
        sa.Column("photo_size_bytes", sa.Integer(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "EXTRAVIADA",
                "ENCONTRADA",
                "ARCHIVADA",
                name="lostpetstatus",
                native_enum=False,
                length=32,
            ),
            nullable=False,
            server_default="EXTRAVIADA",
        ),
        sa.Column("archived_reason", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("found_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("photo_object_key"),
    )
    op.create_index("ix_lost_pets_user_id", "lost_pets", ["user_id"], unique=False)
    op.create_index("ix_lost_pets_species", "lost_pets", ["species"], unique=False)
    op.create_index("ix_lost_pets_status", "lost_pets", ["status"], unique=False)
    op.create_index("ix_lost_pets_created_at", "lost_pets", ["created_at"], unique=False)


def downgrade() -> None:
    """Drop lost_pets indexes and table."""
    op.drop_index("ix_lost_pets_created_at", table_name="lost_pets")
    op.drop_index("ix_lost_pets_status", table_name="lost_pets")
    op.drop_index("ix_lost_pets_species", table_name="lost_pets")
    op.drop_index("ix_lost_pets_user_id", table_name="lost_pets")
    op.drop_table("lost_pets")
