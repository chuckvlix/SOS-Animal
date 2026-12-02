"""complaint_5steps_parties_witnesses_authority

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-01 18:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add accused_parties, witnesses, and target_authority to complaints."""
    op.add_column(
        "complaints",
        sa.Column(
            "accused_parties",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    op.add_column(
        "complaints",
        sa.Column(
            "witnesses",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    op.add_column(
        "complaints",
        sa.Column("target_authority", sa.String(length=32), nullable=True),
    )
    op.create_index(
        "ix_complaints_target_authority",
        "complaints",
        ["target_authority"],
        unique=False,
    )

    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT id, accused_name, accused_address FROM complaints "
            "WHERE accused_name IS NOT NULL AND accused_name <> 'Autor o autores'"
        )
    ).fetchall()
    for row in rows:
        parties = [
            {
                "first_name": str(row.accused_name)[:100],
                "last_name": None,
                "address": row.accused_address,
            }
        ]
        bind.execute(
            sa.text(
                "UPDATE complaints SET accused_parties = :parties WHERE id = :complaint_id"
            ).bindparams(sa.bindparam("parties", type_=sa.JSON())),
            {"parties": parties, "complaint_id": row.id},
        )


def downgrade() -> None:
    """Remove target_authority, witnesses, and accused_parties from complaints."""
    op.drop_index("ix_complaints_target_authority", table_name="complaints")
    op.drop_column("complaints", "target_authority")
    op.drop_column("complaints", "witnesses")
    op.drop_column("complaints", "accused_parties")
