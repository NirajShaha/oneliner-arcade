"""games

Revision ID: 0004_games
Revises: 0003_usage
Create Date: 2026-12-29 00:00:00

Generated games with share slugs, publish state and tweak/remix attribution.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_games"
down_revision: str | Sequence[str] | None = "0003_usage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "games",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("slug", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column(
            "creator_name",
            sa.String(length=80),
            server_default=sa.text("'Arcade player'"),
            nullable=False,
        ),
        sa.Column("title", sa.String(length=40), nullable=False),
        sa.Column("prompt", sa.String(length=500), nullable=False),
        sa.Column("template", sa.String(length=16), nullable=False),
        sa.Column("spec", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="draft", nullable=False),
        sa.Column("plays", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("likes", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("parent_game_id", sa.Uuid(), nullable=True),
        sa.Column("parent_slug", sa.String(length=64), nullable=True),
        sa.Column("derivation", sa.String(length=16), nullable=True),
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
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('draft', 'unlisted', 'published', 'removed')",
            name="ck_games_status",
        ),
        sa.CheckConstraint(
            "template IN ('catcher', 'runner', 'whack', 'match')",
            name="ck_games_template",
        ),
        sa.CheckConstraint(
            "plays >= 0 AND likes >= 0",
            name="ck_games_counters_non_negative",
        ),
        sa.CheckConstraint(
            "derivation IS NULL OR derivation IN ('tweak', 'remix')",
            name="ck_games_derivation",
        ),
        sa.CheckConstraint(
            "parent_game_id IS NULL OR derivation IS NOT NULL",
            name="ck_games_parent_derivation",
        ),
        sa.ForeignKeyConstraint(
            ["parent_game_id"],
            ["games.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug", name="uq_games_slug"),
    )
    op.create_index(
        "ix_games_user_created",
        "games",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_games_status_published",
        "games",
        ["status", "published_at"],
        unique=False,
    )
    op.create_index(
        "ix_games_parent_game_id",
        "games",
        ["parent_game_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_games_parent_game_id", table_name="games")
    op.drop_index("ix_games_status_published", table_name="games")
    op.drop_index("ix_games_user_created", table_name="games")
    op.drop_table("games")
