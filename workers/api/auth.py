"""Authentication utilities — password hashing, JWT creation and verification."""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

APP_ENV = os.getenv("APP_ENV", os.getenv("ENVIRONMENT", "development"))

_DEV_SECRET_KEY = "piano-dev-key--not-for-production-use-only"

# Every key this public repository has printed: the development default, the
# placeholders of the example files and the fixed keys of earlier CI runs.
# Anyone can read them here and sign a token for any account.
PUBLISHED_KEYS = frozenset(
    {
        _DEV_SECRET_KEY,
        "change-me-in-production",
        "replace-with-long-random-secret",
        "piano-dev-secret-change-in-production",
        "test-secret-for-ci",
        "test-secret-for-ci-only-do-not-use-in-prod",
        "e2e-secret-not-for-production",
    }
)


def signing_key(configured: str | None, app_env: str) -> str:
    """The key that signs sessions. Production takes a private one or does not start."""
    key = configured or ""
    if app_env != "production":
        return key or _DEV_SECRET_KEY
    if not key.strip() or key.strip() in PUBLISHED_KEYS:
        problem = "is a placeholder published in the repository" if key.strip() else "is required in production"
        raise RuntimeError(
            f"SECRET_KEY {problem}. Generate a private one with `openssl rand -hex 32` "
            "and set it in the environment of this deployment (.env or .env.prod)."
        )
    return key


SECRET_KEY = signing_key(os.getenv("SECRET_KEY"), APP_ENV)

ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "1440"))  # 24h

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/token", auto_error=False)


# ---------------------------------------------------------------------------
# Password helpers
# ---------------------------------------------------------------------------


def hash_password(password: str) -> str:
    return pwd_context.hash(password)  # type: ignore[no-any-return]


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)  # type: ignore[no-any-return]


# ---------------------------------------------------------------------------
# JWT helpers
# ---------------------------------------------------------------------------


def create_access_token(data: dict[str, Any], expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(UTC) + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode["exp"] = expire
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)  # type: ignore[no-any-return]


def decode_access_token(token: str) -> dict[str, Any] | None:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])  # type: ignore[no-any-return]
    except JWTError:
        return None


# ---------------------------------------------------------------------------
# Dependency: get current user (optional)
# ---------------------------------------------------------------------------


async def get_current_user_optional(token: str | None = Depends(oauth2_scheme)) -> dict[str, Any] | None:
    """Extract user info from token. Returns None if no/invalid token."""
    if not token:
        return None
    payload = decode_access_token(token)
    if payload is None:
        return None
    return {"user_id": payload.get("sub"), "username": payload.get("username", "")}


async def get_current_user(token: str | None = Depends(oauth2_scheme)) -> dict[str, Any]:
    """Require valid token — raises 401 if missing or invalid."""
    user = await get_current_user_optional(token)
    if user is None or not user.get("user_id"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
