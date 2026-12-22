"""Home Branch withdrawal approval workflow API (reference FastAPI router)."""

from datetime import datetime, timezone
from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/v1/home-branch/applications", tags=["home-branch"])

ALLOWED_TRANSITIONS: Dict[str, List[str]] = {
    "Pending Home-Branch Approval": ["Home-Branch Approved", "Home-Branch Rejected", "Expired", "Cancelled"],
    "Home-Branch Approved": ["Final Transaction Authorization Pending", "Withdrawal Authorized", "Withdrawal Rejected"],
    "Home-Branch Rejected": [],
    "Withdrawal Authorized": [],
    "Withdrawal Rejected": [],
}

ALLOWED_HOME_ROLES = {"home_branch_officer", "home_branch", "super_admin", "platform_admin"}
PROTOTYPE_DAILY_LIMIT_INR = 50000


class Principal:
    def __init__(self, uid: str, email: str, role: str, home_branch_id: Optional[str] = None) -> None:
        self.uid = uid
        self.email = email
        self.role = role
        self.home_branch_id = home_branch_id


from backend.app.core.security import decode_access_token


def get_current_principal(
    authorization: Optional[str] = Header(default=None),
) -> Principal:
    """Authentication boundary: require a valid backend-issued JWT access token."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    token = authorization.replace("Bearer ", "", 1).strip()
    claims = decode_access_token(token)
    if not claims or not claims.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")
    return Principal(
        uid=str(claims["sub"]),
        email=str(claims.get("email") or ""),
        role=str(claims.get("role") or "non_home_branch_officer"),
        home_branch_id=str(claims["homeBranchId"]) if claims.get("homeBranchId") else None,
    )


class SubmitApplicationRequest(BaseModel):
    applicationId: str = Field(..., min_length=4, max_length=128)
    transactionRef: str = Field(..., min_length=4, max_length=64)
    requestingBranchId: str = Field(..., min_length=1, max_length=128)
    homeBranchId: str = Field(..., min_length=1, max_length=128)
    homeBranchName: str = Field(..., min_length=1, max_length=160)
    customerId: str = Field(..., min_length=1, max_length=64)
    customerName: str = Field(..., min_length=1, max_length=120)
    requestedAmount: float = Field(..., gt=0, le=PROTOTYPE_DAILY_LIMIT_INR)
    faceResult: str
    livenessResult: str
    biometricResult: str
    homeBranchValidation: str


class ReviewApplicationRequest(BaseModel):
    applicationId: Optional[str] = None
    currentStatus: str
    targetStatus: str
    homeBranchId: Optional[str] = None
    submitterUid: Optional[str] = None
    decisionReason: str = Field(default="", max_length=500)


# In-memory reference store for FastAPI contract parity (PostgreSQL session replaces this in production deploy)
_routed_applications: Dict[str, Dict[str, object]] = {}


@router.get("")
async def list_home_branch_applications(
    branch_id: Optional[str] = Query(default=None, alias="branchId"),
    principal: Principal = Depends(get_current_principal),
) -> Dict[str, object]:
    """Return ONLY requests routed to the authorized Home Branch Officer's home branch."""
    if principal.role not in ALLOWED_HOME_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. Only authorized Home Branch Officers or Super Administrators may access this dashboard.",
        )

    is_super = principal.role in {"super_admin", "platform_admin"}
    effective_branch = branch_id if is_super else principal.home_branch_id

    if not is_super and not effective_branch:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Home Branch Officer account is not assigned to a home branch.",
        )

    if not is_super and branch_id and branch_id != principal.home_branch_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cross-branch access denied.",
        )

    items = [
        app
        for app in _routed_applications.values()
        if is_super or app.get("homeBranchId") == effective_branch
    ]
    return {"applications": items, "count": len(items), "authorizedBranchId": effective_branch}


@router.post("/submit", status_code=status.HTTP_201_CREATED)
async def submit_application(
    body: SubmitApplicationRequest,
    principal: Principal = Depends(get_current_principal),
) -> Dict[str, object]:
    """Validate identity verification and route application strictly to customer's registered Home Branch."""
    if body.requestingBranchId == body.homeBranchId:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Requesting visiting branch must differ from the customer's registered Home Branch.",
        )
    if body.faceResult != "PASS" or body.livenessResult != "PASS" or body.biometricResult != "PASS":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Mandatory identity verification must pass before routing to the Home Branch.",
        )
    if body.homeBranchValidation != "VERIFIED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Home Branch account eligibility validation must succeed before submission.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    record: Dict[str, object] = {
        "applicationId": body.applicationId,
        "transactionRef": body.transactionRef,
        "submitterUid": principal.uid,
        "submitterEmail": principal.email,
        "requestingBranchId": body.requestingBranchId,
        "homeBranchId": body.homeBranchId,
        "homeBranchName": body.homeBranchName,
        "customerId": body.customerId,
        "customerName": body.customerName,
        "requestedAmount": body.requestedAmount,
        "status": "Pending Home-Branch Approval",
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    _routed_applications[body.applicationId] = record
    return {"routed": True, "application": record}


@router.post("/review")
async def review_application(
    body: ReviewApplicationRequest,
    principal: Principal = Depends(get_current_principal),
) -> Dict[str, object]:
    if principal.role not in ALLOWED_HOME_ROLES:
        raise HTTPException(status_code=403, detail="Only authorized Home Branch staff may decide applications.")

    is_super = principal.role in {"super_admin", "platform_admin"}
    existing = _routed_applications.get(body.applicationId) if body.applicationId else None
    submitter_uid = (existing.get("submitterUid") if existing else None) or body.submitterUid
    target_home_branch = (existing.get("homeBranchId") if existing else None) or body.homeBranchId

    # Strictly block self-approval across ALL roles including super administrators
    if submitter_uid and str(submitter_uid) == principal.uid:
        raise HTTPException(status_code=403, detail="Submitting officer cannot approve or reject their own application.")

    if not is_super and target_home_branch and principal.home_branch_id != target_home_branch:
        raise HTTPException(status_code=403, detail="Not authorized to decide applications for a different Home Branch.")

    allowed = ALLOWED_TRANSITIONS.get(body.currentStatus, [])
    if body.targetStatus not in allowed:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot transition application from '{body.currentStatus}' to '{body.targetStatus}'.",
        )

    if body.targetStatus == "Home-Branch Rejected" and len(body.decisionReason.strip()) < 5:
        raise HTTPException(status_code=422, detail="Rejection reason (minimum 5 characters) is required.")

    now_iso = datetime.now(timezone.utc).isoformat()
    if existing:
        existing["status"] = body.targetStatus
        existing["decisionByUid"] = principal.uid
        existing["decisionReason"] = body.decisionReason.strip()
        existing["decisionTimestamp"] = now_iso
        existing["updatedAt"] = now_iso

    return {
        "allowed": True,
        "fromStatus": body.currentStatus,
        "toStatus": body.targetStatus,
        "decisionTimestamp": now_iso,
    }
