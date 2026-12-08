"""Shared pytest configuration resetting rate-limiter and settings cache between tests."""

from collections.abc import Generator

import pytest

from app.core.config import get_settings
from app.core.rate_limit import limiter


@pytest.fixture(autouse=True)
def reset_rate_limiter() -> Generator[None, None, None]:
    """Ensure SlowAPI counters and cached settings never leak across test functions."""
    limiter.reset()
    get_settings.cache_clear()
    yield
    limiter.reset()
    get_settings.cache_clear()
