import asyncio
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

from app.models import UsageAlert, UsageEvent, UsageLimit
from app.usage_logic import (
    FinalUsageEventStatus,
    LimitSettings,
    PeriodWindow,
    UsageEventStatus,
    UsageLimitExceededError,
    UsageReservationError,
    UsageSnapshot,
    UsageTotals,
    alerting_metrics,
    blocked_metrics,
    metric_period,
    period_window,
)
from app.usage_store import settings_from_record

_MONTHLY_ALERT_METRICS = ("monthly_tokens", "monthly_generations")


def clone_limit(row: UsageLimit) -> UsageLimit:
    return UsageLimit(
        user_id=row.user_id,
        monthly_token_limit=row.monthly_token_limit,
        daily_generation_limit=row.daily_generation_limit,
        monthly_generation_limit=row.monthly_generation_limit,
        alert_threshold=row.alert_threshold,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def clone_event(row: UsageEvent) -> UsageEvent:
    return UsageEvent(
        id=row.id,
        user_id=row.user_id,
        connection_id=row.connection_id,
        provider=row.provider,
        model=row.model,
        input_tokens=row.input_tokens,
        output_tokens=row.output_tokens,
        total_tokens=row.total_tokens,
        estimated=row.estimated,
        latency_ms=row.latency_ms,
        status=row.status,
        created_at=row.created_at,
    )


def clone_alert(row: UsageAlert) -> UsageAlert:
    return UsageAlert(
        id=row.id,
        user_id=row.user_id,
        metric=row.metric,
        period=row.period,
        threshold=row.threshold,
        triggered_at=row.triggered_at,
        acknowledged_at=row.acknowledged_at,
    )


class FakeUsageStore:
    """In-memory store with the same rules as SqlUsageStore, for fast route tests.

    Real concurrency is tested separately against PostgreSQL; this fake is
    deliberately simple (no threads/transactions).
    """

    def __init__(self) -> None:
        self.limits: dict[str, UsageLimit] = {}
        self.events: dict[UUID, UsageEvent] = {}
        self.alerts: dict[UUID, UsageAlert] = {}

    def _totals(self, user_id: str, window: PeriodWindow) -> UsageTotals:
        rows = [event for event in self.events.values() if event.user_id == user_id]
        daily = [event for event in rows if event.created_at >= window.day_start]
        monthly = [event for event in rows if event.created_at >= window.month_start]
        return UsageTotals(
            daily_generations=len(daily),
            monthly_generations=len(monthly),
            monthly_input_tokens=sum(event.input_tokens for event in monthly),
            monthly_output_tokens=sum(event.output_tokens for event in monthly),
        )

    def _insert_alerts(
        self,
        user_id: str,
        settings: LimitSettings,
        totals: UsageTotals,
        window: PeriodWindow,
    ) -> None:
        for metric in alerting_metrics(totals, settings):
            period = metric_period(metric, window)
            exists = any(
                row.user_id == user_id and row.metric == metric and row.period == period
                for row in self.alerts.values()
            )
            if exists:
                continue
            alert = UsageAlert(
                id=uuid4(),
                user_id=user_id,
                metric=metric,
                period=period,
                threshold=settings.alert_threshold,
                triggered_at=window.now,
                acknowledged_at=None,
            )
            self.alerts[alert.id] = clone_alert(alert)

    async def get_limits(self, user_id: str) -> UsageLimit | None:
        row = self.limits.get(user_id)
        return None if row is None else clone_limit(row)

    async def save_limits(
        self,
        user_id: str,
        settings: LimitSettings,
        *,
        now: datetime,
    ) -> UsageLimit:
        window = period_window(now)
        existing = self.limits.get(user_id)
        created_at = window.now if existing is None else existing.created_at
        record = UsageLimit(
            user_id=user_id,
            monthly_token_limit=settings.monthly_token_limit,
            daily_generation_limit=settings.daily_generation_limit,
            monthly_generation_limit=settings.monthly_generation_limit,
            alert_threshold=settings.alert_threshold,
            created_at=created_at,
            updated_at=window.now,
        )
        self.limits[user_id] = clone_limit(record)
        totals = self._totals(user_id, window)
        self._insert_alerts(user_id, settings, totals, window)
        return clone_limit(record)

    async def delete_limits(self, user_id: str) -> None:
        self.limits.pop(user_id, None)

    async def get_snapshot(self, user_id: str, *, now: datetime) -> UsageSnapshot:
        window = period_window(now)
        record = self.limits.get(user_id)
        return UsageSnapshot(
            totals=self._totals(user_id, window),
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
        rows = [event for event in self.events.values() if event.user_id == user_id]
        rows.sort(key=lambda row: (row.created_at, str(row.id)), reverse=True)
        return [clone_event(row) for row in rows[offset : offset + limit]], len(rows)

    async def list_alerts(
        self,
        user_id: str,
        *,
        unacknowledged_only: bool,
        limit: int,
    ) -> list[UsageAlert]:
        rows = [alert for alert in self.alerts.values() if alert.user_id == user_id]
        if unacknowledged_only:
            rows = [alert for alert in rows if alert.acknowledged_at is None]
        rows.sort(key=lambda row: (row.triggered_at, str(row.id)), reverse=True)
        return [clone_alert(row) for row in rows[:limit]]

    async def current_period_alerts(self, user_id: str, *, now: datetime) -> list[UsageAlert]:
        window = period_window(now)
        rows = []
        for alert in self.alerts.values():
            if alert.user_id != user_id:
                continue
            monthly_match = (
                alert.metric in _MONTHLY_ALERT_METRICS and alert.period == window.month_key
            )
            daily_match = alert.metric == "daily_generations" and alert.period == window.day_key
            if monthly_match or daily_match:
                rows.append(alert)
        rows.sort(key=lambda row: (row.triggered_at, str(row.id)), reverse=True)
        return [clone_alert(row) for row in rows]

    async def acknowledge_alert(
        self,
        user_id: str,
        alert_id: UUID,
        *,
        now: datetime,
    ) -> UsageAlert | None:
        row = self.alerts.get(alert_id)
        if row is None or row.user_id != user_id:
            return None
        updated = clone_alert(row)
        if updated.acknowledged_at is None:
            updated.acknowledged_at = now
        self.alerts[alert_id] = clone_alert(updated)
        return clone_alert(updated)

    async def reserve_generation(
        self,
        *,
        user_id: str,
        connection_id: UUID | None,
        provider: str,
        model: str,
        now: datetime,
    ) -> UsageEvent:
        window = period_window(now)
        settings = settings_from_record(self.limits.get(user_id))
        totals = self._totals(user_id, window)
        blocked = blocked_metrics(totals, settings)
        if blocked:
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
        self.events[event.id] = clone_event(event)
        reserved_totals = UsageTotals(
            daily_generations=totals.daily_generations + 1,
            monthly_generations=totals.monthly_generations + 1,
            monthly_input_tokens=totals.monthly_input_tokens,
            monthly_output_tokens=totals.monthly_output_tokens,
        )
        self._insert_alerts(user_id, settings, reserved_totals, window)
        return clone_event(event)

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
        row = self.events.get(reservation_id)
        if row is None or row.user_id != user_id:
            raise UsageReservationError("Usage reservation not found.")
        if row.status != "pending":
            raise UsageReservationError("Usage reservation was already finalized.")
        window = period_window(now)
        updated = clone_event(row)
        updated.status = status
        updated.input_tokens = max(0, input_tokens)
        updated.output_tokens = max(0, output_tokens)
        updated.total_tokens = updated.input_tokens + updated.output_tokens
        updated.latency_ms = max(0, latency_ms)
        updated.estimated = estimated
        self.events[reservation_id] = clone_event(updated)
        settings = settings_from_record(self.limits.get(user_id))
        totals = self._totals(user_id, window)
        self._insert_alerts(user_id, settings, totals, window)
        return clone_event(updated)


def seed_usage_event(
    store: FakeUsageStore,
    user_id: str = "user-1",
    *,
    input_tokens: int = 0,
    output_tokens: int = 0,
    status: UsageEventStatus = "ok",
    created_at: datetime | None = None,
    provider: str = "openai",
    model: str = "gpt-5.4-mini",
    connection_id: UUID | None = None,
    latency_ms: int = 120,
    estimated: bool = False,
) -> UsageEvent:
    event = UsageEvent(
        id=uuid4(),
        user_id=user_id,
        connection_id=connection_id,
        provider=provider,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        total_tokens=input_tokens + output_tokens,
        estimated=estimated,
        latency_ms=latency_ms,
        status=status,
        created_at=created_at or datetime.now(UTC),
    )
    store.events[event.id] = clone_event(event)
    return clone_event(event)


def reserve(
    store: FakeUsageStore,
    user_id: str = "user-1",
    *,
    connection_id: UUID | None = None,
    provider: str = "openai",
    model: str = "gpt-5.4-mini",
    now: datetime | None = None,
) -> UsageEvent:
    return asyncio.run(
        store.reserve_generation(
            user_id=user_id,
            connection_id=connection_id,
            provider=provider,
            model=model,
            now=now or datetime.now(UTC),
        )
    )


def finish(
    store: FakeUsageStore,
    reservation_id: UUID,
    user_id: str = "user-1",
    *,
    status: FinalUsageEventStatus = "ok",
    input_tokens: int = 0,
    output_tokens: int = 0,
    latency_ms: int = 100,
    estimated: bool = False,
    now: datetime | None = None,
) -> UsageEvent:
    return asyncio.run(
        store.finish_generation(
            reservation_id=reservation_id,
            user_id=user_id,
            status=status,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            latency_ms=latency_ms,
            estimated=estimated,
            now=now or datetime.now(UTC),
        )
    )
