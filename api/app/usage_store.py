"""Usage persistence: protocol + PostgreSQL implementation.

PostgreSQL is the concurrency boundary. Mutations that can change limit state
(``reserve_generation``, ``finish_generation``, ``save_limits``) take a
transaction-scoped advisory lock derived from ``user_id`` before reading usage
and limits. ``reserve_generation`` also inserts a ``pending`` usage event in
the same transaction, so concurrent requests see the reserved generation and a
hard limit cannot be bypassed by firing many requests at once.
"""

from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID, uuid4

from sqlalchemy import and_, delete, func, or_, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import UsageAlert, UsageEvent, UsageLimit
from app.usage_logic import (
    LimitSettings,
    PeriodWindow,
    UsageLimitExceededError,
    UsageReservationError,
    UsageSnapshot,
    UsageTotals,
    alerting_metrics,
    blocked_metrics,
    metric_period,
    period_window,
)

_LOCK_USER_SQL = text("SELECT pg_advisory_xact_lock(hashtextextended(:user_id, 0))")
_MONTHLY_ALERT_METRICS = ("monthly_tokens", "monthly_generations")


def settings_from_record(record: UsageLimit | None) -> LimitSettings:
    if record is None:
        return LimitSettings()
    return LimitSettings(
        monthly_token_limit=record.monthly_token_limit,
        daily_generation_limit=record.daily_generation_limit,
        monthly_generation_limit=record.monthly_generation_limit,
        alert_threshold=record.alert_threshold,
    )


class UsageStore(Protocol):
    async def get_limits(self, user_id: str) -> UsageLimit | None: ...

    async def save_limits(
        self,
        user_id: str,
        settings: LimitSettings,
        *,
        now: datetime,
    ) -> UsageLimit: ...

    async def delete_limits(self, user_id: str) -> None: ...

    async def get_snapshot(self, user_id: str, *, now: datetime) -> UsageSnapshot: ...

    async def list_events(
        self,
        user_id: str,
        *,
        limit: int,
        offset: int,
    ) -> tuple[list[UsageEvent], int]: ...

    async def list_alerts(
        self,
        user_id: str,
        *,
        unacknowledged_only: bool,
        limit: int,
    ) -> list[UsageAlert]: ...

    async def current_period_alerts(self, user_id: str, *, now: datetime) -> list[UsageAlert]: ...

    async def acknowledge_alert(
        self,
        user_id: str,
        alert_id: UUID,
        *,
        now: datetime,
    ) -> UsageAlert | None: ...

    async def reserve_generation(
        self,
        *,
        user_id: str,
        connection_id: UUID | None,
        provider: str,
        model: str,
        now: datetime,
    ) -> UsageEvent: ...

    async def finish_generation(
        self,
        *,
        reservation_id: UUID,
        user_id: str,
        status: Literal["ok", "error"],
        input_tokens: int,
        output_tokens: int,
        latency_ms: int,
        estimated: bool,
        now: datetime,
    ) -> UsageEvent: ...


class SqlUsageStore:
    """PostgreSQL usage store; Alembic owns ``usage_limits/events/alerts``."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _lock_user(self, user_id: str) -> None:
        await self._session.execute(_LOCK_USER_SQL, {"user_id": user_id})

    async def _select_limits(self, user_id: str) -> UsageLimit | None:
        result = await self._session.execute(
            select(UsageLimit)
            .where(UsageLimit.user_id == user_id)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def _totals(self, user_id: str, window: PeriodWindow) -> UsageTotals:
        monthly_row = (
            await self._session.execute(
                select(
                    func.count(UsageEvent.id),
                    func.coalesce(func.sum(UsageEvent.input_tokens), 0),
                    func.coalesce(func.sum(UsageEvent.output_tokens), 0),
                ).where(
                    UsageEvent.user_id == user_id,
                    UsageEvent.created_at >= window.month_start,
                )
            )
        ).one()
        daily_value = (
            await self._session.execute(
                select(func.count(UsageEvent.id)).where(
                    UsageEvent.user_id == user_id,
                    UsageEvent.created_at >= window.day_start,
                )
            )
        ).scalar_one()
        return UsageTotals(
            daily_generations=int(daily_value or 0),
            monthly_generations=int(monthly_row[0] or 0),
            monthly_input_tokens=int(monthly_row[1] or 0),
            monthly_output_tokens=int(monthly_row[2] or 0),
        )

    async def _insert_alerts(
        self,
        user_id: str,
        settings: LimitSettings,
        totals: UsageTotals,
        window: PeriodWindow,
    ) -> None:
        for metric in alerting_metrics(totals, settings):
            statement = (
                pg_insert(UsageAlert)
                .values(
                    id=uuid4(),
                    user_id=user_id,
                    metric=metric,
                    period=metric_period(metric, window),
                    threshold=settings.alert_threshold,
                    triggered_at=window.now,
                    acknowledged_at=None,
                )
                .on_conflict_do_nothing(index_elements=["user_id", "metric", "period"])
            )
            await self._session.execute(statement)

    async def get_limits(self, user_id: str) -> UsageLimit | None:
        return await self._select_limits(user_id)

    async def save_limits(
        self,
        user_id: str,
        settings: LimitSettings,
        *,
        now: datetime,
    ) -> UsageLimit:
        window = period_window(now)
        try:
            await self._lock_user(user_id)
            record = await self._select_limits(user_id)
            if record is None:
                record = UsageLimit(
                    user_id=user_id,
                    monthly_token_limit=settings.monthly_token_limit,
                    daily_generation_limit=settings.daily_generation_limit,
                    monthly_generation_limit=settings.monthly_generation_limit,
                    alert_threshold=settings.alert_threshold,
                    created_at=window.now,
                    updated_at=window.now,
                )
                self._session.add(record)
            else:
                record.monthly_token_limit = settings.monthly_token_limit
                record.daily_generation_limit = settings.daily_generation_limit
                record.monthly_generation_limit = settings.monthly_generation_limit
                record.alert_threshold = settings.alert_threshold
                record.updated_at = window.now
            await self._session.flush()
            totals = await self._totals(user_id, window)
            await self._insert_alerts(user_id, settings, totals, window)
            await self._session.commit()
            await self._session.refresh(record)
            return record
        except Exception:
            await self._session.rollback()
            raise

    async def delete_limits(self, user_id: str) -> None:
        try:
            await self._session.execute(delete(UsageLimit).where(UsageLimit.user_id == user_id))
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    async def get_snapshot(self, user_id: str, *, now: datetime) -> UsageSnapshot:
        window = period_window(now)
        record = await self._select_limits(user_id)
        totals = await self._totals(user_id, window)
        return UsageSnapshot(
            totals=totals,
            settings=settings_from_record(record),
            limits_updated_at=None if record is None else record.updated_at,
        )

    async def list_events(
        self,
        user_id: str,
        *,
        limit: int,
        offset: int,
    ) -> tuple[list[UsageEvent], int]:
        total = int(
            (
                await self._session.execute(
                    select(func.count())
                    .select_from(UsageEvent)
                    .where(UsageEvent.user_id == user_id)
                )
            ).scalar_one()
        )
        result = await self._session.execute(
            select(UsageEvent)
            .where(UsageEvent.user_id == user_id)
            .order_by(UsageEvent.created_at.desc(), UsageEvent.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars().all()), total

    async def list_alerts(
        self,
        user_id: str,
        *,
        unacknowledged_only: bool,
        limit: int,
    ) -> list[UsageAlert]:
        statement = select(UsageAlert).where(UsageAlert.user_id == user_id)
        if unacknowledged_only:
            statement = statement.where(UsageAlert.acknowledged_at.is_(None))
        statement = statement.order_by(
            UsageAlert.triggered_at.desc(),
            UsageAlert.id.desc(),
        ).limit(limit)
        result = await self._session.execute(statement)
        return list(result.scalars().all())

    async def current_period_alerts(self, user_id: str, *, now: datetime) -> list[UsageAlert]:
        window = period_window(now)
        result = await self._session.execute(
            select(UsageAlert)
            .where(
                UsageAlert.user_id == user_id,
                or_(
                    and_(
                        UsageAlert.metric.in_(_MONTHLY_ALERT_METRICS),
                        UsageAlert.period == window.month_key,
                    ),
                    and_(
                        UsageAlert.metric == "daily_generations",
                        UsageAlert.period == window.day_key,
                    ),
                ),
            )
            .order_by(UsageAlert.triggered_at.desc(), UsageAlert.id.desc())
        )
        return list(result.scalars().all())

    async def acknowledge_alert(
        self,
        user_id: str,
        alert_id: UUID,
        *,
        now: datetime,
    ) -> UsageAlert | None:
        try:
            result = await self._session.execute(
                select(UsageAlert)
                .where(
                    UsageAlert.id == alert_id,
                    UsageAlert.user_id == user_id,
                )
                .with_for_update()
            )
            alert = result.scalar_one_or_none()
            if alert is None:
                await self._session.rollback()
                return None
            if alert.acknowledged_at is None:
                alert.acknowledged_at = now
            await self._session.commit()
            await self._session.refresh(alert)
            return alert
        except Exception:
            await self._session.rollback()
            raise

    async def reserve_generation(
        self,
        *,
        user_id: str,
        connection_id: UUID | None,
        provider: str,
        model: str,
        now: datetime,
    ) -> UsageEvent:
        """Atomically check limits and reserve one generation before calling a provider.

        Raises ``UsageLimitExceededError`` when a limit is already at 100%.
        """
        window = period_window(now)
        try:
            await self._lock_user(user_id)
            record = await self._select_limits(user_id)
            settings = settings_from_record(record)
            totals = await self._totals(user_id, window)
            blocked = blocked_metrics(totals, settings)
            if blocked:
                await self._session.rollback()
                raise UsageLimitExceededError(blocked)
            event = UsageEvent(
                id=uuid4(),
                user_id=user_id,
                connection_id=connection_id,
                provider=provider,
                model=model,
                input_tokens=0,
                output_tokens=0,
                total_tokens=0,
                estimated=False,
                latency_ms=0,
                status="pending",
                created_at=window.now,
            )
            self._session.add(event)
            await self._session.flush()
            reserved_totals = UsageTotals(
                daily_generations=totals.daily_generations + 1,
                monthly_generations=totals.monthly_generations + 1,
                monthly_input_tokens=totals.monthly_input_tokens,
                monthly_output_tokens=totals.monthly_output_tokens,
            )
            await self._insert_alerts(user_id, settings, reserved_totals, window)
            await self._session.commit()
            await self._session.refresh(event)
            return event
        except UsageLimitExceededError:
            raise
        except Exception:
            await self._session.rollback()
            raise

    async def finish_generation(
        self,
        *,
        reservation_id: UUID,
        user_id: str,
        status: Literal["ok", "error"],
        input_tokens: int,
        output_tokens: int,
        latency_ms: int,
        estimated: bool,
        now: datetime,
    ) -> UsageEvent:
        """Finalize a pending reservation with actual tokens, latency and final status."""
        window = period_window(now)
        safe_input = max(0, int(input_tokens))
        safe_output = max(0, int(output_tokens))
        safe_latency = max(0, int(latency_ms))
        try:
            await self._lock_user(user_id)
            result = await self._session.execute(
                select(UsageEvent)
                .where(
                    UsageEvent.id == reservation_id,
                    UsageEvent.user_id == user_id,
                )
                .with_for_update()
            )
            event = result.scalar_one_or_none()
            if event is None:
                await self._session.rollback()
                raise UsageReservationError("Usage reservation not found.")
            if event.status != "pending":
                await self._session.rollback()
                raise UsageReservationError("Usage reservation was already finalized.")
            event.status = status
            event.input_tokens = safe_input
            event.output_tokens = safe_output
            event.total_tokens = safe_input + safe_output
            event.latency_ms = safe_latency
            event.estimated = estimated
            await self._session.flush()
            record = await self._select_limits(user_id)
            settings = settings_from_record(record)
            totals = await self._totals(user_id, window)
            await self._insert_alerts(user_id, settings, totals, window)
            await self._session.commit()
            await self._session.refresh(event)
            return event
        except UsageReservationError:
            raise
        except Exception:
            await self._session.rollback()
            raise
