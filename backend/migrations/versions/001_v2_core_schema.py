"""V2.0 core schema: branches, customers, operators, verification_sessions, transactions, authorization_tokens, daily_withdrawal_usage, audit_events.

Revision ID: 001_v2_core_schema
Revises:
Create Date: 2026-12-01
"""
from alembic import op
import sqlalchemy as sa

revision = "001_v2_core_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "branches",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("branch_code", sa.String(32), nullable=False, unique=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("location", sa.String(160), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="ACTIVE"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "customers",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("customer_reference", sa.String(64), nullable=False, unique=True),
        sa.Column("full_name", sa.String(120), nullable=False),
        sa.Column("home_branch_id", sa.UUID(), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("account_status", sa.String(24), nullable=False, server_default="ACTIVE"),
        sa.Column("available_balance", sa.Numeric(14, 2), nullable=False),
        sa.Column("daily_withdrawal_limit", sa.Numeric(14, 2), nullable=False, server_default="50000.00"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("available_balance >= 0", name="ck_customers_balance_non_negative"),
        sa.CheckConstraint("daily_withdrawal_limit > 0", name="ck_customers_limit_positive"),
    )

    op.create_table(
        "operators",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("username", sa.String(80), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(40), nullable=False),
        sa.Column("branch_id", sa.UUID(), sa.ForeignKey("branches.id", ondelete="SET NULL"), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="ACTIVE"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "verification_sessions",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("customer_id", sa.UUID(), sa.ForeignKey("customers.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("branch_id", sa.UUID(), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("session_status", sa.String(32), nullable=False),
        sa.Column("face_result", sa.String(16), nullable=False, server_default="PENDING"),
        sa.Column("liveness_result", sa.String(16), nullable=False, server_default="PENDING"),
        sa.Column("additional_biometric_result", sa.String(16), nullable=False, server_default="PENDING"),
        sa.Column("overall_result", sa.String(16), nullable=False, server_default="PENDING"),
        sa.Column("verification_mode", sa.String(32), nullable=False, server_default="SIMULATED_MOCK"),
        sa.Column("failure_reason_code", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "transactions",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("transaction_reference", sa.String(64), nullable=False, unique=True),
        sa.Column("customer_id", sa.UUID(), sa.ForeignKey("customers.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("branch_id", sa.UUID(), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("operator_id", sa.UUID(), sa.ForeignKey("operators.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("verification_session_id", sa.UUID(), sa.ForeignKey("verification_sessions.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("authorized_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("redeemed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("amount > 0", name="ck_transactions_amount_positive"),
    )

    op.create_table(
        "authorization_tokens",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("transaction_id", sa.UUID(), sa.ForeignKey("transactions.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("token_jti", sa.String(128), nullable=False, unique=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("redeemed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="ISSUED"),
    )

    op.create_table(
        "daily_withdrawal_usage",
        sa.Column("customer_id", sa.UUID(), sa.ForeignKey("customers.id", ondelete="RESTRICT"), primary_key=True),
        sa.Column("usage_date", sa.Date(), primary_key=True),
        sa.Column("total_redeemed", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("total_redeemed >= 0 AND total_redeemed <= 50000.00", name="ck_daily_usage_prototype_cap"),
    )

    op.create_table(
        "audit_events",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("event_type", sa.String(80), nullable=False),
        sa.Column("actor_id", sa.String(128), nullable=False),
        sa.Column("transaction_id", sa.UUID(), sa.ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("event_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("outcome", sa.String(24), nullable=False),
        sa.Column("reason_code", sa.String(80), nullable=False),
        sa.Column("correlation_id", sa.String(128), nullable=True),
        sa.Column("metadata", sa.JSON(), nullable=False, server_default="{}"),
    )
    op.create_index("ix_audit_events_type_ts", "audit_events", ["event_type", "event_timestamp"])


def downgrade() -> None:
    op.drop_table("audit_events")
    op.drop_table("daily_withdrawal_usage")
    op.drop_table("authorization_tokens")
    op.drop_table("transactions")
    op.drop_table("verification_sessions")
    op.drop_table("operators")
    op.drop_table("customers")
    op.drop_table("branches")
