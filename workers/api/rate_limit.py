"""Minimal in-memory rate limiter for single-process MVP.

Provides IP-based request-rate enforcement without external dependencies.
Suitable for development and small deployments.  For multi-process or
high-traffic production setups, replace with Redis-backed limiting or
a reverse-proxy (nginx/Caddy) rate-limit layer.

Configuration
-------------
RATE_LIMIT_ENABLED  — "1" (default) enables limiting; "0" / "false" / "no" disables.
                      Disable in tests or trusted internal environments.

Limitations
-----------
- In-memory state is lost on restart.
- IP is extracted from X-Forwarded-For (first entry) or request.client.host.
  Behind a trusted reverse proxy, ensure X-Forwarded-For is set correctly.
- Not suitable for multi-worker deployments without a shared store (Redis).
"""

from __future__ import annotations

import os
import time
from collections import defaultdict
from collections.abc import Callable

from fastapi import HTTPException, Request

RATE_LIMIT_ENABLED = os.getenv("RATE_LIMIT_ENABLED", "1") not in ("0", "false", "no")

# ---------------------------------------------------------------------------
# In-memory store:  key (ip:path) → sorted list of request timestamps
# ---------------------------------------------------------------------------
_store: dict[str, list[float]] = defaultdict(list)

# Periodic cleanup bookkeeping
_last_cleanup = time.monotonic()
_CLEANUP_INTERVAL_S = 60  # run at most once per minute


def _client_ip(request: Request) -> str:
    """Return the best-guess client IP, respecting X-Forwarded-For."""
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        # The left-most IP is the original client (when proxies append).
        return forwarded.split(",")[0].strip()
    if request.client:
        return request.client.host
    return "unknown"


def _prune_store(now: float) -> None:
    """Drop entries whose newest timestamp is older than 120 s (safety margin)."""
    global _last_cleanup
    if now - _last_cleanup < _CLEANUP_INTERVAL_S:
        return
    _last_cleanup = now
    cutoff = now - 120.0
    stale = [k for k, stamps in _store.items() if not any(t > cutoff for t in stamps)]
    for k in stale:
        del _store[k]


def reset_limits() -> None:
    """Reset all counters — useful in tests."""
    _store.clear()


# ---------------------------------------------------------------------------
# Public factory
# ---------------------------------------------------------------------------


def create_limit(max_requests: int, window_seconds: int) -> Callable:
    """Return a FastAPI dependency that enforces *max_requests* per *window_seconds*.

    Example
    -------
        @router.post("/api/auth/register")
        async def register(
            payload: UserCreate,
            request: Request,                                    # ← required
            _rate: None = Depends(create_limit(5, 60)),          # 5 / minute
        ):
            ...
    """

    async def _limiter(request: Request) -> None:
        if not RATE_LIMIT_ENABLED:
            return

        now = time.monotonic()
        _prune_store(now)

        ip = _client_ip(request)
        key = f"{ip}:{request.url.path}"
        cutoff = now - window_seconds

        # Drop timestamps outside the sliding window
        stamps = [t for t in _store[key] if t > cutoff]

        if len(stamps) >= max_requests:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait and try again.",
            )

        stamps.append(now)
        _store[key] = stamps

    return _limiter
