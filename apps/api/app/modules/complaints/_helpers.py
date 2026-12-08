"""Shared complaint lookup, access control, and party normalization helpers."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.modules.auth.models import User
from app.modules.complaints._stats import _INSTITUTIONAL_ROLES
from app.modules.complaints.models import Complaint
from app.modules.complaints.schemas import DEFAULT_ACCUSED_NAME


def _get_complaint_or_404(
    session: Session,
    complaint_id: uuid.UUID,
    *,
    lock_for_update: bool = False,
) -> Complaint:
    stmt = (
        select(Complaint)
        .where(Complaint.id == complaint_id)
        .options(
            selectinload(Complaint.offense_category),  # type: ignore[arg-type]
            selectinload(Complaint.evidences),  # type: ignore[arg-type]
        )
    )
    if lock_for_update:
        stmt = stmt.with_for_update()
    complaint = session.exec(stmt).first()
    if complaint is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint not found.",
        )
    return complaint


def _ensure_complaint_read_access(complaint: Complaint, current_user: User) -> None:
    is_owner = complaint.user_id == current_user.id
    if is_owner:
        return
    if current_user.role in _INSTITUTIONAL_ROLES and complaint.is_immutable:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have permission to access this complaint.",
    )


def _format_party_full_name(first_name: str, last_name: str | None) -> str:
    clean_first = first_name.strip()
    clean_last = (last_name or "").strip()
    return f"{clean_first} {clean_last}".strip() if clean_last else clean_first


def _resolve_accused_parties_for_render(complaint: Complaint) -> list[dict[str, str | None]]:
    raw_parties = getattr(complaint, "accused_parties", None) or []
    resolved: list[dict[str, str | None]] = []
    for item in raw_parties:
        first_name = str(item.get("first_name") or "").strip()
        last_name_raw = item.get("last_name")
        last_name = str(last_name_raw).strip() if last_name_raw else None
        address_raw = item.get("address")
        address = str(address_raw).strip() if address_raw else None
        full_name = _format_party_full_name(first_name, last_name)
        if full_name:
            resolved.append({"full_name": full_name, "address": address})
    if not resolved and complaint.accused_name and complaint.accused_name != DEFAULT_ACCUSED_NAME:
        resolved.append(
            {
                "full_name": complaint.accused_name,
                "address": complaint.accused_address,
            }
        )
    return resolved


def _resolve_witnesses_for_render(complaint: Complaint) -> list[dict[str, str]]:
    raw_witnesses = getattr(complaint, "witnesses", None) or []
    resolved: list[dict[str, str]] = []
    for item in raw_witnesses:
        full_name = _format_party_full_name(
            str(item.get("first_name") or ""),
            item.get("last_name"),
        )
        if full_name:
            resolved.append({"full_name": full_name})
    return resolved
