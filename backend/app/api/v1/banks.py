"""FastAPI router for SecureCross V2.1 multi-bank onboarding, directory, and tenant-isolated review."""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, HTTPException, status

from app.schemas.multi_bank import (
    ADMIN_ALLOWED_TRANSITIONS,
    APPLICANT_ALLOWED_TRANSITIONS,
    AdminReviewDecision,
    BankApplicationCreate,
    DocumentMetaCreate,
)

router = APIRouter(prefix="/api/v1/banks", tags=["Multi-Bank Directory & Onboarding"])


class Principal:
    def __init__(self, actor_id: str, email: str, is_platform_admin: bool = False, active_tenants: set[str] | None = None):
        self.actor_id = actor_id
        self.email = email
        self.is_platform_admin = is_platform_admin
        self.active_tenants = active_tenants or set()


def get_current_principal() -> Principal:
    # Integration boundary: replace with verified OIDC / JWT bearer token validation in deployment.
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")


def assert_tenant_access(principal: Principal, tenant_id: str, owner_actor_id: str) -> None:
    if principal.is_platform_admin:
        return
    if principal.actor_id == owner_actor_id:
        return
    if tenant_id in principal.active_tenants:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Cross-tenant access denied.",
    )


def validate_transition(current_status: str, target_status: str, is_platform_admin: bool, review_notes: str = "") -> None:
    allowed = ADMIN_ALLOWED_TRANSITIONS if is_platform_admin else APPLICANT_ALLOWED_TRANSITIONS
    if target_status not in allowed.get(current_status, set()):
        detail = (
            f"Invalid transition from {current_status} to {target_status}."
            if is_platform_admin
            else "Applicants cannot self-approve or execute administrative transitions."
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
    if is_platform_admin and target_status in {"Rejected", "Additional Information Required", "Suspended"}:
        if len(review_notes.strip()) < 8:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Review rationale (minimum 8 characters) is required.",
            )


@router.get("/directory")
def list_approved_banks():
    """Returns only approved banks and active authorized branches. Live integration stays DISABLED."""
    return {"items": [], "notice": "Connect PostgreSQL session via get_db() to query banks where listing_status = 'Approved'."}


@router.post("/applications", status_code=status.HTTP_201_CREATED)
def create_bank_application(payload: BankApplicationCreate, principal: Principal = Depends(get_current_principal)):
    """Creates a Draft bank onboarding application. Never auto-approves."""
    return {
        "id": str(uuid4()),
        "applicant_actor_id": principal.actor_id,
        "status": "Draft",
        "live_integration_status": "DISABLED",
        "legal_name": payload.legal_name,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/applications/{application_id}/documents", status_code=status.HTTP_201_CREATED)
def attach_document_metadata(
    application_id: UUID,
    payload: DocumentMetaCreate,
    principal: Principal = Depends(get_current_principal),
):
    """Stores verified metadata only (no raw binaries, secrets, or biometrics)."""
    return {
        "id": str(uuid4()),
        "application_id": str(application_id),
        "uploaded_by_actor_id": principal.actor_id,
        "verification_status": "Pending",
        "sha256_checksum": payload.sha256_checksum,
    }


@router.post("/applications/{application_id}/review")
def review_bank_application(
    application_id: UUID,
    decision: AdminReviewDecision,
    principal: Principal = Depends(get_current_principal),
):
    """Platform-administrator-only controlled review endpoint recording decision timestamp and approver."""
    if not principal.is_platform_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform administrator access required.")
    validate_transition("Under Review", decision.target_status, is_platform_admin=True, review_notes=decision.review_notes)
    return {
        "application_id": str(application_id),
        "status": decision.target_status,
        "live_integration_status": "DISABLED",
        "reviewed_by_actor_id": principal.actor_id,
        "decision_timestamp": datetime.now(timezone.utc).isoformat(),
    }
