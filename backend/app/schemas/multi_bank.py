"""Pydantic schemas and lifecycle transition guards for SecureCross V2.1 multi-bank endpoints."""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

ApplicationStatus = Literal[
    "Draft",
    "Submitted",
    "Under Review",
    "Additional Information Required",
    "Approved",
    "Rejected",
    "Suspended",
]

LiveIntegrationStatus = Literal["DISABLED", "PENDING_AUTHORIZATION", "AUTHORIZED_SANDBOX"]

ADMIN_ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "Draft": set(),
    "Submitted": {"Under Review", "Additional Information Required", "Rejected"},
    "Under Review": {"Additional Information Required", "Approved", "Rejected"},
    "Additional Information Required": {"Under Review", "Rejected"},
    "Approved": {"Suspended"},
    "Rejected": {"Under Review"},
    "Suspended": {"Approved"},
}

APPLICANT_ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "Draft": {"Draft", "Submitted"},
    "Submitted": set(),
    "Under Review": set(),
    "Additional Information Required": {"Submitted"},
    "Approved": set(),
    "Rejected": set(),
    "Suspended": set(),
}


class BankApplicationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")  # Blocks prohibited secrets, PINs, or biometric keys

    legal_name: str = Field(min_length=2, max_length=160)
    trade_name: str = Field(min_length=2, max_length=120)
    entity_type: str = Field(min_length=2, max_length=80)
    country: str = Field(min_length=2, max_length=80)
    incorporation_date: date
    headquarters_address: str = Field(min_length=5, max_length=240)
    headquarters_city: str = Field(min_length=2, max_length=100)
    regulator_name: str = Field(min_length=2, max_length=140)
    registration_number: str = Field(min_length=3, max_length=80)
    regulatory_jurisdiction: str = Field(min_length=2, max_length=100)
    swift_bic: str = Field(min_length=8, max_length=11)
    official_email: EmailStr
    official_phone: str = Field(min_length=6, max_length=32)
    official_website: str = Field(min_length=8, max_length=240)
    authorized_rep_name: str = Field(min_length=2, max_length=120)
    authorized_rep_title: str = Field(min_length=2, max_length=100)
    authorized_rep_email: EmailStr
    authorized_rep_id_ref: str = Field(min_length=3, max_length=64)
    initial_branch_code: str = Field(min_length=2, max_length=32)
    initial_branch_name: str = Field(min_length=2, max_length=120)
    initial_branch_city: str = Field(min_length=2, max_length=80)
    initial_branch_address: str = Field(min_length=5, max_length=240)
    initial_branch_routing_code: str = Field(min_length=4, max_length=24)
    initial_branch_type: Literal["Headquarters", "Full-Service", "Regional Hub", "Cross-Branch Node"]
    tech_contact_name: str = Field(min_length=2, max_length=120)
    tech_contact_email: EmailStr
    tech_contact_phone: str = Field(min_length=6, max_length=32)
    tech_integration_tier: Literal["Directory Only", "Sandbox Planned", "mTLS Planned"] = "Directory Only"

    @field_validator("swift_bic")
    @classmethod
    def check_swift(cls, value: str) -> str:
        upper = value.strip().upper()
        if not re.match(r"^[A-Z0-9]{8,11}$", upper):
            raise ValueError("Invalid SWIFT/BIC format")
        return upper

    @field_validator("official_website")
    @classmethod
    def check_website(cls, value: str) -> str:
        if not (value.startswith("https://") or value.startswith("http://")):
            raise ValueError("Website must begin with https:// or http://")
        return value


class AdminReviewDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_status: ApplicationStatus
    review_notes: str = Field(default="", max_length=1000)


class DocumentMetaCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_type: Literal[
        "Banking License",
        "Certificate of Incorporation",
        "Board Resolution",
        "Authorized Rep Mandate",
        "Regulatory Good Standing",
        "Technical Architecture Attestation",
    ]
    file_name: str = Field(min_length=3, max_length=160)
    mime_type: Literal["application/pdf", "image/png", "image/jpeg"]
    size_bytes: int = Field(gt=0, le=20971520)
    sha256_checksum: str = Field(pattern=r"^[a-f0-9]{64}$")


class DirectoryBankResponse(BaseModel):
    id: UUID
    legal_name: str
    trade_name: str
    country: str
    headquarters_city: str
    regulator_name: str
    swift_bic: str
    listing_status: str
    live_integration_status: LiveIntegrationStatus
    approved_at: datetime
