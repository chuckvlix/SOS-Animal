"""Institutional complaint registry queries and statistical aggregations."""

import sqlalchemy as sa
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.core.database import build_like_search_pattern
from app.modules.auth.models import UserRole
from app.modules.complaints.models import (
    Complaint,
    ComplaintEvidence,
    OffenseCategory,
    OffenseMainType,
)
from app.modules.complaints.schemas import ComplaintCategoryStat, ComplaintStatsRead

_INSTITUTIONAL_ROLES: frozenset[UserRole] = frozenset({UserRole.ADMIN})


def list_institutional_complaints(
    *,
    session: Session,
    main_type: OffenseMainType | None = None,
    category_id: int | None = None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[Complaint]:
    """List emitted immutable complaints for the University historical registry."""
    stmt = (
        select(Complaint)
        .where(Complaint.is_immutable == sa.true())
        .options(
            selectinload(Complaint.offense_category),  # type: ignore[arg-type]
            selectinload(Complaint.evidences),  # type: ignore[arg-type]
        )
    )
    if main_type is not None:
        stmt = stmt.join(OffenseCategory).where(OffenseCategory.main_type == main_type)
    if category_id is not None:
        stmt = stmt.where(Complaint.offense_category_id == category_id)
    pattern = build_like_search_pattern(search)
    if pattern is not None:
        stmt = stmt.where(
            sa.or_(
                sa.func.lower(sa.cast(Complaint.tracking_code, sa.String)).like(
                    pattern,
                    escape="\\",
                ),
                sa.func.lower(sa.cast(Complaint.incident_address, sa.String)).like(
                    pattern,
                    escape="\\",
                ),
            )
        )
    stmt = (
        stmt.order_by(sa.desc(Complaint.submitted_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    return list(session.exec(stmt).all())


def get_institutional_complaint_stats(*, session: Session) -> ComplaintStatsRead:
    """Compute historical statistics of emitted complaints for the University admin panel."""
    categories = list(
        session.exec(select(OffenseCategory).order_by(sa.asc(OffenseCategory.id))).all()  # type: ignore[arg-type]
    )
    category_map = {category.id: category for category in categories}

    grouped_rows = session.exec(
        select(Complaint.offense_category_id, sa.func.count())
        .where(Complaint.is_immutable == sa.true())
        .group_by(Complaint.offense_category_id)
    ).all()

    total_submitted = 0
    total_maltrato = 0
    total_biocidio = 0
    by_category: list[ComplaintCategoryStat] = []

    for cat_id, raw_count in grouped_rows:
        count = int(raw_count)
        category = category_map.get(cat_id)
        if category is None:
            continue
        total_submitted += count
        if category.main_type == OffenseMainType.MALTRATO:
            total_maltrato += count
        else:
            total_biocidio += count
        by_category.append(
            ComplaintCategoryStat(
                category_id=cat_id,
                main_type=category.main_type,
                subtype_name=category.subtype_name,
                count=count,
            )
        )

    by_category.sort(key=lambda item: (-item.count, item.category_id))

    total_with_coordinates = int(
        session.exec(
            select(sa.func.count())
            .select_from(Complaint)
            .where(
                Complaint.is_immutable == sa.true(),
                sa.cast(Complaint.latitude, sa.Float).is_not(None),
                sa.cast(Complaint.longitude, sa.Float).is_not(None),
            )
        ).one()
    )
    total_photos = int(
        session.exec(
            select(sa.func.count())
            .select_from(ComplaintEvidence)
            .join(Complaint, ComplaintEvidence.complaint_id == Complaint.id)  # type: ignore[arg-type]
            .where(Complaint.is_immutable == sa.true())
        ).one()
    )

    return ComplaintStatsRead(
        total_submitted=total_submitted,
        total_maltrato=total_maltrato,
        total_biocidio=total_biocidio,
        total_with_coordinates=total_with_coordinates,
        total_photos=total_photos,
        by_category=by_category,
    )
