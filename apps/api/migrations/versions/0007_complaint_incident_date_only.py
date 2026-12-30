"""complaint_incident_date_only

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-02 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Convert complaints.incident_date from TIMESTAMPTZ to DATE."""
    op.alter_column(
        "complaints",
        "incident_date",
        existing_type=sa.DateTime(timezone=True),
        type_=sa.Date(),
        existing_nullable=False,
        postgresql_using="(incident_date AT TIME ZONE 'America/La_Paz')::date",
    )


def downgrade() -> None:
    """Restore complaints.incident_date from DATE to TIMESTAMPTZ."""
    op.alter_column(
        "complaints",
        "incident_date",
        existing_type=sa.Date(),
        type_=sa.DateTime(timezone=True),
        existing_nullable=False,
        postgresql_using="(incident_date::timestamp AT TIME ZONE 'America/La_Paz')",
    )
