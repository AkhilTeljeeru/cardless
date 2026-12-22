"""V2.1 multi-bank onboarding, directory, tenant memberships, document metadata, and bank audit trail.

Revision ID: 002_v2_1_multi_bank_onboarding
Revises: 001_v2_core_schema
Create Date: 2026-12-22
"""
from alembic import op
import sqlalchemy as sa

revision = "002_v2_1_multi_bank_onboarding"
down_revision = "001_v2_core_schema"
branch_labels = None
depends_on = None


LIFECYCLE_STATUSES = (
    "'Draft', 'Submitted', 'Under Review', "
    "'Additional Information Required', 'Approved', 'Rejected', 'Suspended'"
)


def upgrade() -> None:
    op.create_table(
        "banks",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("legal_name", sa.String(160), nullable=False),
        sa.Column("trade_name", sa.String(120), nullable=False),
        sa.Column("entity_type", sa.String(80), nullable=False),
        sa.Column("country", sa.String(80), nullable=False),
        sa.Column("headquarters_city", sa.String(100), nullable=False),
        sa.Column("regulator_name", sa.String(140), nullable=False),
        sa.Column("registration_number", sa.String(80), nullable=False, unique=True),
        sa.Column("swift_bic", sa.String(11), nullable=False, unique=True),
        sa.Column("official_website", sa.String(240), nullable=False),
        sa.Column("official_contact_email", sa.String(160), nullable=False),
        sa.Column("listing_status", sa.String(24), nullable=False, server_default="Approved"),
        # Directory listing approval is strictly separated from live banking integration authorization.
        sa.Column("live_integration_status", sa.String(32), nullable=False, server_default="DISABLED"),
        sa.Column("approved_by_actor_id", sa.String(128), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("listing_status IN ('Approved', 'Suspended')", name="ck_banks_listing_status"),
        sa.CheckConstraint(
            "live_integration_status IN ('DISABLED', 'PENDING_AUTHORIZATION', 'AUTHORIZED_SANDBOX')",
            name="ck_banks_live_integration_status",
        ),
    )

    op.create_table(
        "bank_applications",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("applicant_actor_id", sa.String(128), nullable=False),
        sa.Column("applicant_email", sa.String(160), nullable=False),
        sa.Column("status", sa.String(40), nullable=False, server_default="Draft"),
        sa.Column("legal_name", sa.String(160), nullable=False),
        sa.Column("trade_name", sa.String(120), nullable=False),
        sa.Column("entity_type", sa.String(80), nullable=False),
        sa.Column("country", sa.String(80), nullable=False),
        sa.Column("incorporation_date", sa.Date(), nullable=False),
        sa.Column("headquarters_address", sa.String(240), nullable=False),
        sa.Column("headquarters_city", sa.String(100), nullable=False),
        sa.Column("regulator_name", sa.String(140), nullable=False),
        sa.Column("registration_number", sa.String(80), nullable=False),
        sa.Column("regulatory_jurisdiction", sa.String(100), nullable=False),
        sa.Column("swift_bic", sa.String(11), nullable=False),
        sa.Column("official_email", sa.String(160), nullable=False),
        sa.Column("official_phone", sa.String(32), nullable=False),
        sa.Column("official_website", sa.String(240), nullable=False),
        sa.Column("authorized_rep_name", sa.String(120), nullable=False),
        sa.Column("authorized_rep_title", sa.String(100), nullable=False),
        sa.Column("authorized_rep_email", sa.String(160), nullable=False),
        sa.Column("authorized_rep_id_ref", sa.String(64), nullable=False),
        sa.Column("tech_contact_name", sa.String(120), nullable=False),
        sa.Column("tech_contact_email", sa.String(160), nullable=False),
        sa.Column("tech_contact_phone", sa.String(32), nullable=False),
        sa.Column("tech_integration_tier", sa.String(32), nullable=False, server_default="Directory Only"),
        sa.Column("live_integration_status", sa.String(32), nullable=False, server_default="DISABLED"),
        sa.Column("review_notes", sa.Text(), nullable=True),
        sa.Column("last_reviewed_by_actor_id", sa.String(128), nullable=True),
        sa.Column("decision_timestamp", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_bank_id", sa.UUID(), sa.ForeignKey("banks.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(f"status IN ({LIFECYCLE_STATUSES})", name="ck_bank_applications_status"),
        sa.CheckConstraint(
            "live_integration_status IN ('DISABLED', 'PENDING_AUTHORIZATION', 'AUTHORIZED_SANDBOX')",
            name="ck_bank_applications_live_status",
        ),
    )
    op.create_index("ix_bank_applications_status", "bank_applications", ["status"])
    op.create_index("ix_bank_applications_applicant", "bank_applications", ["applicant_actor_id"])

    op.create_table(
        "bank_branches",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("bank_id", sa.UUID(), sa.ForeignKey("banks.id", ondelete="CASCADE"), nullable=True),
        sa.Column("application_id", sa.UUID(), sa.ForeignKey("bank_applications.id", ondelete="CASCADE"), nullable=True),
        sa.Column("branch_code", sa.String(32), nullable=False),
        sa.Column("branch_name", sa.String(120), nullable=False),
        sa.Column("city", sa.String(80), nullable=False),
        sa.Column("address", sa.String(240), nullable=False),
        sa.Column("routing_code", sa.String(24), nullable=False),
        sa.Column("branch_type", sa.String(32), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="Active"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("bank_id", "branch_code", name="uq_bank_branches_code"),
    )

    op.create_table(
        "bank_documents",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("application_id", sa.UUID(), sa.ForeignKey("bank_applications.id", ondelete="CASCADE"), nullable=False),
        sa.Column("uploaded_by_actor_id", sa.String(128), nullable=False),
        sa.Column("document_type", sa.String(64), nullable=False),
        sa.Column("file_name", sa.String(160), nullable=False),
        sa.Column("mime_type", sa.String(64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256_checksum", sa.CHAR(64), nullable=False),
        sa.Column("verification_status", sa.String(32), nullable=False, server_default="Pending"),
        sa.Column("verifier_notes", sa.String(500), nullable=True),
        sa.Column("verified_by_actor_id", sa.String(128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("size_bytes > 0 AND size_bytes <= 20971520", name="ck_bank_docs_size"),
        sa.CheckConstraint(
            "verification_status IN ('Pending', 'Verified', 'Rejected', 'Additional Info Needed')",
            name="ck_bank_docs_status",
        ),
    )

    op.create_table(
        "bank_memberships",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("user_actor_id", sa.String(128), nullable=False),
        sa.Column("user_email", sa.String(160), nullable=False),
        sa.Column("role", sa.String(32), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="Active"),
        sa.Column("assigned_by_actor_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("tenant_id", "user_actor_id", name="uq_bank_memberships_tenant_user"),
        sa.CheckConstraint(
            "role IN ('bank_admin', 'branch_operator', 'compliance_auditor', 'integration_lead')",
            name="ck_bank_memberships_role",
        ),
        sa.CheckConstraint("status IN ('Active', 'Revoked')", name="ck_bank_memberships_status"),
    )
    op.create_index("ix_bank_memberships_user", "bank_memberships", ["user_actor_id"])

    op.create_table(
        "bank_audit_events",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("application_id", sa.UUID(), sa.ForeignKey("bank_applications.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("actor_id", sa.String(128), nullable=False),
        sa.Column("actor_email", sa.String(160), nullable=False),
        sa.Column("event_type", sa.String(80), nullable=False),
        sa.Column("from_status", sa.String(40), nullable=True),
        sa.Column("to_status", sa.String(40), nullable=True),
        sa.Column("outcome", sa.String(16), nullable=False),
        sa.Column("summary", sa.String(500), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_bank_audit_events_app_ts", "bank_audit_events", ["application_id", "created_at"])

    # Scope existing branches table optionally to banks for multi-bank growth
    op.add_column("branches", sa.Column("bank_id", sa.UUID(), sa.ForeignKey("banks.id", ondelete="SET NULL"), nullable=True))


def downgrade() -> None:
    op.drop_column("branches", "bank_id")
    op.drop_table("bank_audit_events")
    op.drop_table("bank_memberships")
    op.drop_table("bank_documents")
    op.drop_table("bank_branches")
    op.drop_table("bank_applications")
    op.drop_table("banks")
