"""Extend existing operators table for email/password auth and add refresh_tokens table.

Revision ID: 004_backend_email_auth
Revises: 003_v2_8_home_branch_notifications
Create Date: 2026-12-22
"""
from alembic import op
import sqlalchemy as sa

revision = "004_backend_email_auth"
down_revision = "003_v2_8_home_branch_notifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Reuse the existing `operators` table instead of creating a duplicate `users` table.
    op.add_column("operators", sa.Column("email", sa.String(160), nullable=True))
    op.add_column("operators", sa.Column("display_name", sa.String(120), nullable=True))
    op.add_column("operators", sa.Column("home_branch_name", sa.String(160), nullable=True))
    op.add_column("operators", sa.Column("bank_id", sa.String(128), nullable=True))
    op.add_column(
        "operators",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_unique_constraint("uq_operators_email", "operators", ["email"])
    op.create_index("ix_operators_email", "operators", ["email"])

    op.create_table(
        "refresh_tokens",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "operator_id",
            sa.UUID(),
            sa.ForeignKey("operators.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_refresh_tokens_expires_at", "refresh_tokens", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_refresh_tokens_expires_at", table_name="refresh_tokens")
    op.drop_table("refresh_tokens")
    op.drop_index("ix_operators_email", table_name="operators")
    op.drop_constraint("uq_operators_email", "operators", type_="unique")
    op.drop_column("operators", "updated_at")
    op.drop_column("operators", "bank_id")
    op.drop_column("operators", "home_branch_name")
    op.drop_column("operators", "display_name")
    op.drop_column("operators", "email")
