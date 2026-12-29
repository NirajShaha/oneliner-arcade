"""usage limits, events and alerts

Revision ID: 0003_usage
Revises: 0002_connections
Create Date: 2026-12-29 00:00:00

Server-side usage tracking for user-set limits and 80% alerts. The app schema
(`public`) is owned by Alembic; the Better Auth `auth` schema stays with Drizzle.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_usage"
down_revision: str | Sequence[str] | None = "0002_connections"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "usage_limits",
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column("monthly_token_limit", sa.Integer(), nullable=True),
        sa.Column("daily_generation_limit", sa.Integer(), nullable=True),
        sa.Column("monthly_generation_limit", sa.Integer(), nullable=True),
        sa.Column(
            "alert_threshold",
            sa.Float(),
            server_default=sa.text("0.8"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(monthly_token_limit IS NULL OR monthly_token_limit > 0) AND "
            "(daily_generation_limit IS NULL OR daily_generation_limit > 0) AND "
            "(monthly_generation_limit IS NULL OR monthly_generation_limit > 0)",
            name="ck_usage_limits_positive",
        ),
        sa.CheckConstraint(
            "alert_threshold > 0 AND alert_threshold <= 1.0",
            name="ck_usage_limits_alert_threshold",
        ),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.create_table(
        "usage_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column("connection_id", sa.Uuid(), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("model", sa.String(length=128), nullable=False),
        sa.Column("input_tokens", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("output_tokens", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("total_tokens", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "estimated",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("latency_ms", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "status",
            sa.String(length=16),
            server_default="pending",
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0 AND total_tokens >= 0",
            name="ck_usage_events_tokens_non_negative",
        ),
        sa.CheckConstraint(
            "latency_ms >= 0",
            name="ck_usage_events_latency_non_negative",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'ok', 'error')",
            name="ck_usage_events_status",
        ),
        sa.ForeignKeyConstraint(
            ["connection_id"],
            ["connections.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_usage_events_user_created",
        "usage_events",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_table(
        "usage_alerts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column("metric", sa.String(length=32), nullable=False),
        sa.Column("period", sa.String(length=16), nullable=False),
        sa.Column("threshold", sa.Float(), nullable=False),
        sa.Column(
            "triggered_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "metric",
            "period",
            name="uq_usage_alerts_user_metric_period",
        ),
    )
    op.create_index(
        "ix_usage_alerts_user_triggered",
        "usage_alerts",
        ["user_id", "triggered_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_usage_alerts_user_triggered", table_name="usage_alerts")
    op.drop_table("usage_alerts")
    op.drop_index("ix_usage_events_user_created", table_name="usage_events")
    op.drop_table("usage_events")
    op.drop_table("usage_limits")
