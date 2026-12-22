"""FastAPI email/password authentication router reusing the existing `operators` table."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Response, status

from backend.app.core.security import (
    ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS,
    create_access_token,
    decode_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from backend.app.schemas.auth import (
    AuthUserResponse,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
)

router = APIRouter(tags=["auth"])

REFRESH_COOKIE_NAME = "scx_refresh"

# In-memory reference store mirroring `operators` and `refresh_tokens` PostgreSQL tables.
# Replace with SQLAlchemy AsyncSession/Session queries in PostgreSQL deployment.
_operators_by_email: Dict[str, Dict[str, object]] = {}
_operators_by_id: Dict[str, Dict[str, object]] = {}
_refresh_tokens: Dict[str, Dict[str, object]] = {}


def _set_refresh_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_token,
        max_age=REFRESH_TOKEN_TTL_SECONDS,
        httponly=True,
        secure=True,
        samesite="none",
        path="/",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/", samesite="none", secure=True)


def _issue_tokens(operator: Dict[str, object], response: Response) -> TokenResponse:
    op_id = str(operator["id"])
    access_token = create_access_token(
        {
            "sub": op_id,
            "email": str(operator["email"]),
            "role": str(operator["role"]),
            "homeBranchId": operator.get("branch_id"),
            "homeBranchName": operator.get("home_branch_name"),
            "bankId": operator.get("bank_id"),
        }
    )
    raw_refresh = generate_refresh_token()
    token_hash = hash_refresh_token(raw_refresh)
    _refresh_tokens[token_hash] = {
        "id": str(uuid.uuid4()),
        "operator_id": op_id,
        "token_hash": token_hash,
        "expires_at": datetime.now(timezone.utc) + timedelta(seconds=REFRESH_TOKEN_TTL_SECONDS),
        "revoked_at": None,
    }
    _set_refresh_cookie(response, raw_refresh)
    return TokenResponse(
        accessToken=access_token,
        expiresIn=ACCESS_TOKEN_TTL_SECONDS,
        user=AuthUserResponse(
            id=op_id,
            email=str(operator["email"]),
            displayName=str(operator["display_name"]),
            role=str(operator["role"]),
            homeBranchId=str(operator["branch_id"]) if operator.get("branch_id") else None,
            homeBranchName=str(operator["home_branch_name"]) if operator.get("home_branch_name") else None,
            bankId=str(operator["bank_id"]) if operator.get("bank_id") else None,
            status=str(operator.get("status", "ACTIVE")),
        ),
    )


def get_authenticated_operator(authorization: Optional[str] = Header(default=None)) -> Dict[str, object]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    token = authorization.replace("Bearer ", "", 1).strip()
    claims = decode_access_token(token)
    if not claims or not claims.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")
    operator = _operators_by_id.get(str(claims["sub"]))
    if not operator or operator.get("status") != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Operator account is inactive or not found.")
    return operator


@router.post("/api/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
@router.post("/api/v1/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, response: Response) -> TokenResponse:
    if body.email in _operators_by_email:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")
    op_id = str(uuid.uuid4())
    operator: Dict[str, object] = {
        "id": op_id,
        "username": body.email,
        "email": body.email,
        "display_name": body.displayName.strip(),
        "password_hash": hash_password(body.password),
        # Always default new registrations to least-privilege Non-Home Branch Officer.
        "role": "non_home_branch_officer",
        "branch_id": None,
        "home_branch_name": None,
        "bank_id": None,
        "status": "ACTIVE",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _operators_by_email[body.email] = operator
    _operators_by_id[op_id] = operator
    return _issue_tokens(operator, response)


@router.post("/api/auth/login", response_model=TokenResponse)
@router.post("/api/v1/auth/login", response_model=TokenResponse)
async def login(body: LoginRequest, response: Response) -> TokenResponse:
    operator = _operators_by_email.get(body.email)
    if not operator or not verify_password(body.password, str(operator.get("password_hash", ""))):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if operator.get("status") != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Operator account has been disabled.")
    return _issue_tokens(operator, response)


@router.post("/api/auth/refresh", response_model=TokenResponse)
@router.post("/api/v1/auth/refresh", response_model=TokenResponse)
async def refresh(
    response: Response,
    body: Optional[RefreshRequest] = None,
    scx_refresh: Optional[str] = Cookie(default=None),
) -> TokenResponse:
    raw_token = scx_refresh or (body.refreshToken if body else None)
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required.")
    token_hash = hash_refresh_token(raw_token)
    stored = _refresh_tokens.get(token_hash)
    if not stored or stored.get("revoked_at") is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token is invalid or revoked.")
    expires_at = stored["expires_at"]
    if not isinstance(expires_at, datetime) or expires_at <= datetime.now(timezone.utc):
        stored["revoked_at"] = datetime.now(timezone.utc)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token has expired.")
    operator = _operators_by_id.get(str(stored["operator_id"]))
    if not operator or operator.get("status") != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account inactive or not found.")
    # Rotate refresh token on every use
    stored["revoked_at"] = datetime.now(timezone.utc)
    return _issue_tokens(operator, response)


@router.post("/api/auth/logout")
@router.post("/api/v1/auth/logout")
async def logout(
    response: Response,
    body: Optional[RefreshRequest] = None,
    scx_refresh: Optional[str] = Cookie(default=None),
) -> Dict[str, bool]:
    raw_token = scx_refresh or (body.refreshToken if body else None)
    if raw_token:
        token_hash = hash_refresh_token(raw_token)
        stored = _refresh_tokens.get(token_hash)
        if stored:
            stored["revoked_at"] = datetime.now(timezone.utc)
    _clear_refresh_cookie(response)
    return {"loggedOut": True}


@router.get("/api/auth/me", response_model=AuthUserResponse)
@router.get("/api/v1/auth/me", response_model=AuthUserResponse)
async def me(operator: Dict[str, object] = Depends(get_authenticated_operator)) -> AuthUserResponse:
    return AuthUserResponse(
        id=str(operator["id"]),
        email=str(operator["email"]),
        displayName=str(operator["display_name"]),
        role=str(operator["role"]),
        homeBranchId=str(operator["branch_id"]) if operator.get("branch_id") else None,
        homeBranchName=str(operator["home_branch_name"]) if operator.get("home_branch_name") else None,
        bankId=str(operator["bank_id"]) if operator.get("bank_id") else None,
        status=str(operator.get("status", "ACTIVE")),
    )
