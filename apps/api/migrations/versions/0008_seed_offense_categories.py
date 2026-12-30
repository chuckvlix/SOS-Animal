"""seed_offense_categories

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-08 16:30:00.000000

"""

from collections.abc import Sequence

from alembic import op
from sqlmodel import Session

from app.modules.complaints.service import ensure_offense_categories_seeded

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Idempotently seed the 10 statutory offense categories in the database."""
    bind = op.get_bind()
    with Session(bind=bind) as session:
        ensure_offense_categories_seeded(session, commit=False)


def downgrade() -> None:
    """Preserve seeded catalog rows on downgrade to avoid breaking complaint FKs."""
    pass
