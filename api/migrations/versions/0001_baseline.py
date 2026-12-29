"""baseline

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-29 00:00:00

The baseline migration intentionally creates no domain tables; auth tables are
owned by Better Auth (Session 3) and app tables arrive in later sessions.
"""

from collections.abc import Sequence

revision: str = "0001_baseline"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
