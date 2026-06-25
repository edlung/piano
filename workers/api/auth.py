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

_secret = os.getenv("SECRET_KEY")
if _secret:
    SECRET_KEY = _secret
elif APP_ENV == "production":
    raise RuntimeError(
        "SECRET_KEY environment variable is required in production. "
        "Generate a strong random secret (e.g. `openssl rand -hex 32`) "
        "and set it via SECRET_KEY in your deployment environment."
    )
else:
    SECRET_KEY = _DEV_SECRET_KEY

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
