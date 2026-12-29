"""daily themes, submissions, votes and likes

Revision ID: 0005_daily_gallery
Revises: 0004_games
Create Date: 2026-12-29 00:00:00

Social loop tables for the daily theme board, gallery voting and likes.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_daily_gallery"
down_revision: str | Sequence[str] | None = "0004_games"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "daily_themes",
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("theme", sa.String(length=80), nullable=False),
        sa.Column("description", sa.String(length=240), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("date"),
    )
    op.create_table(
        "game_likes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("game_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["game_id"], ["games.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("game_id", "user_id", name="uq_game_likes_game_user"),
    )
    op.create_index("ix_game_likes_user_id", "game_likes", ["user_id"], unique=False)
    op.create_table(
        "game_submissions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("theme_date", sa.Date(), nullable=False),
        sa.Column("game_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["theme_date"],
            ["daily_themes.date"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["game_id"], ["games.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("theme_date", "game_id", name="uq_game_submissions_theme_game"),
        sa.UniqueConstraint("theme_date", "user_id", name="uq_game_submissions_theme_user"),
    )
    op.create_index(
        "ix_game_submissions_theme_created",
        "game_submissions",
        ["theme_date", "created_at"],
        unique=False,
    )
    op.create_table(
        "votes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("theme_date", sa.Date(), nullable=False),
        sa.Column("game_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["theme_date"],
            ["daily_themes.date"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["game_id"], ["games.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "theme_date",
            "game_id",
            "user_id",
            name="uq_votes_theme_game_user",
        ),
    )
    op.create_index(
        "ix_votes_theme_game",
        "votes",
        ["theme_date", "game_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_votes_theme_game", table_name="votes")
    op.drop_table("votes")
    op.drop_index("ix_game_submissions_theme_created", table_name="game_submissions")
    op.drop_table("game_submissions")
    op.drop_index("ix_game_likes_user_id", table_name="game_likes")
    op.drop_table("game_likes")
    op.drop_table("daily_themes")
