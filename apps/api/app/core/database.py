import unicodedata
from collections.abc import Generator
from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated

import sqlalchemy as sa
from fastapi import Depends, HTTPException, status
from sqlmodel import Session, create_engine

from app.core.config import settings

_DISALLOWED_UNICODE_CATEGORIES = frozenset({"Cc", "Cf", "Zl", "Zp"})


def has_disallowed_control_chars(value: str, *, allow_format_chars: bool = False) -> bool:
    """Detect ASCII/C1 control, line/paragraph separator, and optional invisible format chars."""
    blocked = {"Cc", "Zl", "Zp"} if allow_format_chars else _DISALLOWED_UNICODE_CATEGORIES
    return any(unicodedata.category(ch) in blocked for ch in value)


def build_like_search_pattern(search: str | None) -> str | None:
    """Validate search input and return a case-folded LIKE pattern with escaped wildcards."""
    if search is None:
        return None
    cleaned = search.strip()
    if not cleaned:
        return None
    if has_disallowed_control_chars(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="search contains disallowed control or invisible characters.",
        )
    escaped = (
        cleaned.lower()
        .replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )
    return f"%{escaped}%"


def utc_now() -> datetime:
    """Return current timezone-aware UTC datetime."""
    return datetime.now(UTC)


def str_enum_type(enum_cls: type[StrEnum], *, length: int = 32) -> sa.Enum:
    """Create a portable SQLAlchemy Enum storing StrEnum values instead of member names."""
    return sa.Enum(
        enum_cls,
        values_callable=lambda members: [member.value for member in members],
        native_enum=False,
        length=length,
    )


engine = create_engine(
    settings.DATABASE_URL,
    echo=settings.ENVIRONMENT == "development",
    pool_pre_ping=True,
)


def get_session() -> Generator[Session, None, None]:
    """Provide a transactional database session per request."""
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]
