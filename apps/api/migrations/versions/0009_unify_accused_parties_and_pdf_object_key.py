"""unify_accused_parties_and_pdf_object_key

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-08 19:00:00.000000

"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_DEFAULT_ACCUSED_NAME = "Autor o autores"


def _parse_json_list(raw: object) -> list[dict[str, object]]:
    if isinstance(raw, list):
        return [item for item in raw if isinstance(item, dict)]
    if isinstance(raw, str) and raw.strip():
        try:
            loaded = json.loads(raw)
        except ValueError:
            return []
        if isinstance(loaded, list):
            return [item for item in loaded if isinstance(item, dict)]
    return []


def upgrade() -> None:
    """Backfill remaining legacy accused data, drop legacy columns, and rename pdf_url."""
    bind = op.get_bind()
    rows = bind.execute(
        sa.text("SELECT id, accused_name, accused_address, accused_parties FROM complaints")
    ).fetchall()
    for row in rows:
        if _parse_json_list(row.accused_parties):
            continue
        clean_name = (str(row.accused_name).strip() if row.accused_name is not None else "")
        clean_address = (
            str(row.accused_address).strip() if row.accused_address is not None else ""
        ) or None
        if (clean_name and clean_name != _DEFAULT_ACCUSED_NAME) or clean_address is not None:
            parties = [
                {
                    "first_name": (clean_name or _DEFAULT_ACCUSED_NAME)[:100],
                    "last_name": None,
                    "address": clean_address[:255] if clean_address is not None else None,
                }
            ]
            bind.execute(
                sa.text(
                    "UPDATE complaints SET accused_parties = :parties WHERE id = :complaint_id"
                ).bindparams(sa.bindparam("parties", type_=sa.JSON())),
                {"parties": parties, "complaint_id": row.id},
            )

    with op.batch_alter_table("complaints") as batch_op:
        batch_op.alter_column(
            "pdf_url",
            new_column_name="pdf_object_key",
            existing_type=sa.String(length=500),
            existing_nullable=True,
        )
        batch_op.drop_column("accused_address")
        batch_op.drop_column("accused_name")


def downgrade() -> None:
    """Restore legacy accused columns and pdf_url column name from accused_parties."""
    with op.batch_alter_table("complaints") as batch_op:
        batch_op.alter_column(
            "pdf_object_key",
            new_column_name="pdf_url",
            existing_type=sa.String(length=500),
            existing_nullable=True,
        )
        batch_op.add_column(
            sa.Column(
                "accused_name",
                sa.String(length=200),
                nullable=False,
                server_default=_DEFAULT_ACCUSED_NAME,
            )
        )
        batch_op.add_column(
            sa.Column("accused_address", sa.String(length=255), nullable=True)
        )

    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id, accused_parties FROM complaints")).fetchall()
    for row in rows:
        parties = _parse_json_list(row.accused_parties)
        if not parties:
            continue
        names: list[str] = []
        first_address: str | None = None
        for item in parties:
            first_name = str(item.get("first_name") or "").strip()
            last_name = str(item.get("last_name") or "").strip()
            full_name = f"{first_name} {last_name}".strip() if last_name else first_name
            if full_name:
                names.append(full_name)
            if first_address is None:
                addr = str(item.get("address") or "").strip()
                if addr:
                    first_address = addr[:255]
        joined = "; ".join(names) or _DEFAULT_ACCUSED_NAME
        if len(joined) > 200:
            joined = joined[:197].rstrip() + "..."
        bind.execute(
            sa.text(
                "UPDATE complaints "
                "SET accused_name = :accused_name, accused_address = :accused_address "
                "WHERE id = :complaint_id"
            ),
            {
                "accused_name": joined,
                "accused_address": first_address,
                "complaint_id": row.id,
            },
        )
