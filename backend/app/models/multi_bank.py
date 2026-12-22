"""SQLAlchemy ORM models for SecureCross V2.1 multi-bank onboarding and directory."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from sqlalchemy import CHAR, CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Bank(Base):
    __tablename__ = "banks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    legal_name: Mapped[str] = mapped_column(String(160), nullable=False)
    trade_name: Mapped[str] = mapped_column(String(120), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(80), nullable=False)
    country: Mapped[str] = mapped_column(String(80), nullable=False)
    headquarters_city: Mapped[str] = mapped_column(String(100), nullable=False)
    regulator_name: Mapped[str] = mapped_column(String(140), nullable=False)
    registration_number: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    swift_bic: Mapped[str] = mapped_column(String(11), unique=True, nullable=False)
    official_website: Mapped[str] = mapped_column(String(240), nullable=False)
    official_contact_email: Mapped[str] = mapped_column(String(160), nullable=False)
    listing_status: Mapped[str] = mapped_column(String(24), default="Approved", nullable=False)
    live_integration_status: Mapped[str] = mapped_column(String(32), default="DISABLED", nullable=False)
    approved_by_actor_id: Mapped[str] = mapped_column(String(128), nullable=False)
    approved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    branches: Mapped[list["BankBranch"]] = relationship(back_populates="bank", cascade="all, delete-orphan")


class BankApplication(Base):
    __tablename__ = "bank_applications"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    applicant_actor_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    applicant_email: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="Draft", index=True, nullable=False)
    legal_name: Mapped[str] = mapped_column(String(160), nullable=False)
    trade_name: Mapped[str] = mapped_column(String(120), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(80), nullable=False)
    country: Mapped[str] = mapped_column(String(80), nullable=False)
    incorporation_date: Mapped[date] = mapped_column(Date, nullable=False)
    headquarters_address: Mapped[str] = mapped_column(String(240), nullable=False)
    headquarters_city: Mapped[str] = mapped_column(String(100), nullable=False)
    regulator_name: Mapped[str] = mapped_column(String(140), nullable=False)
    registration_number: Mapped[str] = mapped_column(String(80), nullable=False)
    regulatory_jurisdiction: Mapped[str] = mapped_column(String(100), nullable=False)
    swift_bic: Mapped[str] = mapped_column(String(11), nullable=False)
    official_email: Mapped[str] = mapped_column(String(160), nullable=False)
    official_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    official_website: Mapped[str] = mapped_column(String(240), nullable=False)
    authorized_rep_name: Mapped[str] = mapped_column(String(120), nullable=False)
    authorized_rep_title: Mapped[str] = mapped_column(String(100), nullable=False)
    authorized_rep_email: Mapped[str] = mapped_column(String(160), nullable=False)
    authorized_rep_id_ref: Mapped[str] = mapped_column(String(64), nullable=False)
    tech_contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    tech_contact_email: Mapped[str] = mapped_column(String(160), nullable=False)
    tech_contact_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    tech_integration_tier: Mapped[str] = mapped_column(String(32), default="Directory Only", nullable=False)
    live_integration_status: Mapped[str] = mapped_column(String(32), default="DISABLED", nullable=False)
    review_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_reviewed_by_actor_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    decision_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_bank_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("banks.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    documents: Mapped[list["BankDocument"]] = relationship(back_populates="application", cascade="all, delete-orphan")
    audit_events: Mapped[list["BankAuditEvent"]] = relationship(back_populates="application")


class BankBranch(Base):
    __tablename__ = "bank_branches"
    __table_args__ = (UniqueConstraint("bank_id", "branch_code", name="uq_bank_branches_code"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    bank_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("banks.id", ondelete="CASCADE"), nullable=True)
    application_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("bank_applications.id", ondelete="CASCADE"), nullable=True)
    branch_code: Mapped[str] = mapped_column(String(32), nullable=False)
    branch_name: Mapped[str] = mapped_column(String(120), nullable=False)
    city: Mapped[str] = mapped_column(String(80), nullable=False)
    address: Mapped[str] = mapped_column(String(240), nullable=False)
    routing_code: Mapped[str] = mapped_column(String(24), nullable=False)
    branch_type: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="Active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    bank: Mapped["Bank | None"] = relationship(back_populates="branches")


class BankDocument(Base):
    __tablename__ = "bank_documents"
    __table_args__ = (CheckConstraint("size_bytes > 0 AND size_bytes <= 20971520", name="ck_bank_docs_size"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    application_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("bank_applications.id", ondelete="CASCADE"), nullable=False)
    uploaded_by_actor_id: Mapped[str] = mapped_column(String(128), nullable=False)
    document_type: Mapped[str] = mapped_column(String(64), nullable=False)
    file_name: Mapped[str] = mapped_column(String(160), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_checksum: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    verification_status: Mapped[str] = mapped_column(String(32), default="Pending", nullable=False)
    verifier_notes: Mapped[str | None] = mapped_column(String(500), nullable=True)
    verified_by_actor_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    application: Mapped["BankApplication"] = relationship(back_populates="documents")


class BankMembership(Base):
    __tablename__ = "bank_memberships"
    __table_args__ = (UniqueConstraint("tenant_id", "user_actor_id", name="uq_bank_memberships_tenant_user"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    user_actor_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    user_email: Mapped[str] = mapped_column(String(160), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="Active", nullable=False)
    assigned_by_actor_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class BankAuditEvent(Base):
    __tablename__ = "bank_audit_events"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    application_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("bank_applications.id", ondelete="RESTRICT"), nullable=False)
    actor_id: Mapped[str] = mapped_column(String(128), nullable=False)
    actor_email: Mapped[str] = mapped_column(String(160), nullable=False)
    event_type: Mapped[str] = mapped_column(String(80), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(40), nullable=True)
    to_status: Mapped[str | None] = mapped_column(String(40), nullable=True)
    outcome: Mapped[str] = mapped_column(String(16), nullable=False)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    application: Mapped["BankApplication"] = relationship(back_populates="audit_events")
