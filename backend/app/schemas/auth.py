"""Pydantic schemas for SecureCross backend email/password authentication."""
from __future__ import annotations

import re
from typing import Optional
from pydantic import BaseModel, Field, field_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_email(value: str) -> str:
    clean = value.strip().lower()
    if not EMAIL_RE.match(clean) or len(clean) > 160:
        raise ValueError("Enter a valid institutional email address.")
    return clean


class RegisterRequest(BaseModel):
    displayName: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., max_length=160)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return _normalize_email(v)


class LoginRequest(BaseModel):
    email: str = Field(..., max_length=160)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return _normalize_email(v)


class RefreshRequest(BaseModel):
    refreshToken: Optional[str] = Field(default=None, max_length=256)


class AuthUserResponse(BaseModel):
    id: str
    email: str
    displayName: str
    role: str
    homeBranchId: Optional[str] = None
    homeBranchName: Optional[str] = None
    bankId: Optional[str] = None
    status: str = "ACTIVE"


class TokenResponse(BaseModel):
    accessToken: str
    tokenType: str = "Bearer"
    expiresIn: int
    user: AuthUserResponse
