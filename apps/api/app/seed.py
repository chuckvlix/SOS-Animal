"""Idempotent CLI seed entrypoint for SOS Animal reference data."""

from sqlmodel import Session

from app.core.database import engine
from app.modules.complaints.service import ensure_offense_categories_seeded


def main() -> None:
    """Seed statutory offense categories using the configured database engine."""
    with Session(engine) as session:
        ensure_offense_categories_seeded(session)


if __name__ == "__main__":
    main()
