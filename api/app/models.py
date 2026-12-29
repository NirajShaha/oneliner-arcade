from datetime import date, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Connection(Base):
    """Per-user encrypted AI provider connection (public schema, Alembic-owned)."""

    __tablename__ = "connections"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "provider",
            "label",
            name="uq_connections_user_provider_label",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(64), nullable=False)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    account_id: Mapped[str | None] = mapped_column(String(128))
    base_url: Mapped[str | None] = mapped_column(String(255))
    encrypted_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    key_nonce: Mapped[bytes] = mapped_column(LargeBinary(12), nullable=False)
    key_last4: Mapped[str] = mapped_column(String(4), nullable=False)
    encryption_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_test_status: Mapped[str | None] = mapped_column(String(16))
    last_test_error: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class UsageLimit(Base):
    """Per-user limits; a missing row means unlimited with the default alert threshold."""

    __tablename__ = "usage_limits"
    __table_args__ = (
        CheckConstraint(
            "(monthly_token_limit IS NULL OR monthly_token_limit > 0) AND "
            "(daily_generation_limit IS NULL OR daily_generation_limit > 0) AND "
            "(monthly_generation_limit IS NULL OR monthly_generation_limit > 0)",
            name="ck_usage_limits_positive",
        ),
        CheckConstraint(
            "alert_threshold > 0 AND alert_threshold <= 1.0",
            name="ck_usage_limits_alert_threshold",
        ),
    )

    user_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    monthly_token_limit: Mapped[int | None] = mapped_column(Integer)
    daily_generation_limit: Mapped[int | None] = mapped_column(Integer)
    monthly_generation_limit: Mapped[int | None] = mapped_column(Integer)
    alert_threshold: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=0.8,
        server_default=text("0.8"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class UsageEvent(Base):
    """One generation attempt (pending while the provider call runs, then ok/error)."""

    __tablename__ = "usage_events"
    __table_args__ = (
        CheckConstraint(
            "input_tokens >= 0 AND output_tokens >= 0 AND total_tokens >= 0",
            name="ck_usage_events_tokens_non_negative",
        ),
        CheckConstraint("latency_ms >= 0", name="ck_usage_events_latency_non_negative"),
        CheckConstraint("status IN ('pending', 'ok', 'error')", name="ck_usage_events_status"),
        Index("ix_usage_events_user_created", "user_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[str] = mapped_column(String(128), nullable=False)
    connection_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("connections.id", ondelete="SET NULL"),
        nullable=True,
    )
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    input_tokens: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    output_tokens: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    total_tokens: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    estimated: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    latency_ms: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="pending",
        server_default="pending",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class UsageAlert(Base):
    """One alert per user/metric/period (created lazily when usage crosses the threshold)."""

    __tablename__ = "usage_alerts"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "metric",
            "period",
            name="uq_usage_alerts_user_metric_period",
        ),
        Index("ix_usage_alerts_user_triggered", "user_id", "triggered_at"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[str] = mapped_column(String(128), nullable=False)
    metric: Mapped[str] = mapped_column(String(32), nullable=False)
    period: Mapped[str] = mapped_column(String(16), nullable=False)
    threshold: Mapped[float] = mapped_column(Float, nullable=False)
    triggered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Game(Base):
    """A generated game: validated GameSpec JSON plus owner, slug and share state."""

    __tablename__ = "games"
    __table_args__ = (
        UniqueConstraint("slug", name="uq_games_slug"),
        CheckConstraint(
            "status IN ('draft', 'unlisted', 'published', 'removed')",
            name="ck_games_status",
        ),
        CheckConstraint(
            "template IN ('catcher', 'runner', 'whack', 'match')",
            name="ck_games_template",
        ),
        CheckConstraint("plays >= 0 AND likes >= 0", name="ck_games_counters_non_negative"),
        CheckConstraint(
            "derivation IS NULL OR derivation IN ('tweak', 'remix')",
            name="ck_games_derivation",
        ),
        CheckConstraint(
            "parent_game_id IS NULL OR derivation IS NOT NULL",
            name="ck_games_parent_derivation",
        ),
        Index("ix_games_user_created", "user_id", "created_at"),
        Index("ix_games_status_published", "status", "published_at"),
        Index("ix_games_parent_game_id", "parent_game_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    slug: Mapped[str] = mapped_column(String(64), nullable=False)
    user_id: Mapped[str] = mapped_column(String(128), nullable=False)
    creator_name: Mapped[str] = mapped_column(
        String(80),
        nullable=False,
        default="Arcade player",
        server_default="Arcade player",
    )
    title: Mapped[str] = mapped_column(String(40), nullable=False)
    prompt: Mapped[str] = mapped_column(String(500), nullable=False)
    template: Mapped[str] = mapped_column(String(16), nullable=False)
    spec: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="draft",
        server_default="draft",
    )
    plays: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    likes: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    parent_game_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("games.id", ondelete="SET NULL"),
        nullable=True,
    )
    parent_slug: Mapped[str | None] = mapped_column(String(64))
    derivation: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DailyTheme(Base):
    """One daily prompt per UTC date (seeded deterministically from the built-in pool)."""

    __tablename__ = "daily_themes"

    date: Mapped[date] = mapped_column(Date, primary_key=True)
    theme: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(String(240), nullable=False)
    active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class GameSubmission(Base):
    """A published game submitted to a daily theme (one per user and one per game per day)."""

    __tablename__ = "game_submissions"
    __table_args__ = (
        UniqueConstraint("theme_date", "game_id", name="uq_game_submissions_theme_game"),
        UniqueConstraint("theme_date", "user_id", name="uq_game_submissions_theme_user"),
        Index("ix_game_submissions_theme_created", "theme_date", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    theme_date: Mapped[date] = mapped_column(
        Date,
        ForeignKey("daily_themes.date", ondelete="CASCADE"),
        nullable=False,
    )
    game_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class Vote(Base):
    """One daily vote per user per submitted game (toggleable)."""

    __tablename__ = "votes"
    __table_args__ = (
        UniqueConstraint("theme_date", "game_id", "user_id", name="uq_votes_theme_game_user"),
        Index("ix_votes_theme_game", "theme_date", "game_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    theme_date: Mapped[date] = mapped_column(
        Date,
        ForeignKey("daily_themes.date", ondelete="CASCADE"),
        nullable=False,
    )
    game_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class GameLike(Base):
    """One like per user per game (toggleable); ``games.likes`` keeps the denormalized count."""

    __tablename__ = "game_likes"
    __table_args__ = (
        UniqueConstraint("game_id", "user_id", name="uq_game_likes_game_user"),
        Index("ix_game_likes_user_id", "user_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    game_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
