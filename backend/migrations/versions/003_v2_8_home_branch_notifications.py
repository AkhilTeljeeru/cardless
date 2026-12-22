"""V2.8 Home Branch withdrawal approval workflow and real-time notifications.

Revision ID: 003_v2_8_home_branch_notifications
Revises: 002_v2_1_multi_bank_onboarding
Create Date: 2026-12-22
"""

from alembic import op
import sqlalchemy as sa

revision = "003_v2_8_home_branch_notifications"
down_revision = "002_v2_1_multi_bank_onboarding"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "withdrawal_applications",
        sa.Column("application_id", sa.String(length=64), primary_key=True),
        sa.Column("transaction_ref", sa.String(length=64), nullable=False, unique=True),
        sa.Column("submitter_uid", sa.String(length=128), nullable=False, index=True),
        sa.Column("requesting_bank_id", sa.String(length=64), nullable=False),
        sa.Column("requesting_branch_id", sa.String(length=64), nullable=False, index=True),
        sa.Column("home_branch_id", sa.String(length=64), nullable=False, index=True),
        sa.Column("customer_id", sa.String(length=64), nullable=False),
        sa.Column("masked_account_number", sa.String(length=32), nullable=False),
        sa.Column("requested_amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("daily_limit_policy", sa.Numeric(12, 2), nullable=False, server_default="50000.00"),
        sa.Column("face_result", sa.String(length=24), nullable=False),
        sa.Column("liveness_result", sa.String(length=24), nullable=False),
        sa.Column("biometric_result", sa.String(length=24), nullable=False),
        sa.Column("verification_mode", sa.String(length=32), nullable=False),
        sa.Column("home_branch_validation", sa.String(length=24), nullable=False),
        sa.Column("status", sa.String(length=64), nullable=False, index=True),
        sa.Column("decision_by_uid", sa.String(length=128), nullable=True),
        sa.Column("decision_timestamp", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
        sa.Column("token_jti", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("requesting_branch_id <> home_branch_id", name="ck_non_home_branch_differs"),
        sa.CheckConstraint("requested_amount > 0 AND requested_amount <= 50000", name="ck_withdrawal_amount_cap"),
    )

    op.create_table(
        "withdrawal_application_history",
        sa.Column("event_id", sa.String(length=64), primary_key=True),
        sa.Column(
            "application_id",
            sa.String(length=64),
            sa.ForeignKey("withdrawal_applications.application_id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("event_type", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=64), nullable=False),
        sa.Column("actor_email", sa.String(length=160), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "notifications",
        sa.Column("notification_id", sa.String(length=64), primary_key=True),
        sa.Column("recipient_uid", sa.String(length=128), nullable=False, index=True),
        sa.Column("target_branch_id", sa.String(length=64), nullable=False, index=True),
        sa.Column("target_role", sa.String(length=32), nullable=False),
        sa.Column("application_id", sa.String(length=64), nullable=True),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("message", sa.String(length=500), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False, server_default="info"),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("notifications")
    op.drop_table("withdrawal_application_history")
    op.drop_table("withdrawal_applications")
