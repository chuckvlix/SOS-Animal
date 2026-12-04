"""complaint_accused_and_animal

Revision ID: 0005
Revises: 0003
Create Date: 2026-11-29 11:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision: str = "0005"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add accused_name, accused_address, and animal_description to complaints."""
    op.add_column(
        "complaints",
        sa.Column(
            "accused_name",
            sqlmodel.sql.sqltypes.AutoString(length=200),
            nullable=False,
            server_default="Autor o autores",
        ),
    )
    op.add_column(
        "complaints",
        sa.Column(
            "accused_address",
            sqlmodel.sql.sqltypes.AutoString(length=255),
            nullable=True,
        ),
    )
    op.add_column(
        "complaints",
        sa.Column("animal_description", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    """Remove accused_name, accused_address, and animal_description from complaints."""
    op.drop_column("complaints", "animal_description")
    op.drop_column("complaints", "accused_address")
    op.drop_column("complaints", "accused_name")
