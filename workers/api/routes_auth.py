"""Authentication routes — register, login, token refresh."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from workers.api.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from workers.api.db import db_create_user, db_get_user_by_id, db_get_user_by_username
from workers.api.models import TokenResponse, UserCreate, UserResponse
from workers.api.rate_limit import create_limit

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: UserCreate,
    _rate: None = Depends(create_limit(5, 60)),
):
    """Create a new user account. Rate limited: 5/minute."""
    existing = await db_get_user_by_username(payload.username)
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username already taken.")

    user_id = await db_create_user(
        username=payload.username,
        email=payload.email or "",
        password_hash=hash_password(payload.password),
    )

    return UserResponse(id=user_id, username=payload.username, email=payload.email or "")


@router.post("/token", response_model=TokenResponse)
async def login(
    payload: UserCreate,
    _rate: None = Depends(create_limit(10, 60)),
):
    """Get an access token (login). Reuses UserCreate for simplicity. Rate limited: 10/minute."""
    user = await db_get_user_by_username(payload.username)
    if not user or not verify_password(payload.password, user.get("password_hash", "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    token = create_access_token({"sub": user["id"], "username": user["username"]})
    return TokenResponse(access_token=token, token_type="bearer", user_id=user["id"], username=user["username"])


@router.get("/me", response_model=UserResponse)
async def me(current_user: dict = Depends(get_current_user)):  # noqa: B008
    """Return the currently authenticated user's profile."""
    user = await db_get_user_by_id(current_user["user_id"])
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return UserResponse(id=user["id"], username=user["username"], email=user.get("email", ""))
