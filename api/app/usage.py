"""Usage limits, usage events and alerts API.

All endpoints are scoped to the authenticated user. The same ``UsageStore``
methods are meant to be called by generation routes before/after a provider
call: ``reserve_generation`` (atomic hard-stop check) and ``finish_generation``.
"""

from datetime import UTC, datetime
from typing import Annotated, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.auth import CurrentUser, get_current_user
from app.deps import get_usage_store
from app.models import UsageAlert, UsageEvent, UsageLimit
from app.usage_logic import (
    ALERT_THRESHOLD_MIN,
    DEFAULT_ALERT_THRESHOLD,
    MAX_GENERATION_LIMIT,
    MAX_TOKEN_LIMIT,
    LimitSettings,
    UsageMetric,
    UsageTotals,
    alerting_metrics,
    blocked_metrics,
    compute_ratios,
    period_window,
    usage_status,
)
from app.usage_store import UsageStore, settings_from_record

router = APIRouter(prefix="/api/usage", tags=["usage"])

CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
UsageStoreDep = Annotated[UsageStore, Depends(get_usage_store)]


class UsageLimitsUpdate(BaseModel):
    """Full replacement payload for PUT /api/usage/limits (null/omitted = unlimited)."""

    model_config = ConfigDict(extra="forbid")

    monthly_token_limit: int | None = Field(default=None, ge=1, le=MAX_TOKEN_LIMIT)
    daily_generation_limit: int | None = Field(
        default=None,
        ge=1,
        le=MAX_GENERATION_LIMIT,
    )
    monthly_generation_limit: int | None = Field(
        default=None,
        ge=1,
        le=MAX_GENERATION_LIMIT,
    )
    alert_threshold: float = Field(
        default=DEFAULT_ALERT_THRESHOLD,
        ge=ALERT_THRESHOLD_MIN,
        le=1.0,
        allow_inf_nan=False,
    )

    def to_settings(self) -> LimitSettings:
        return LimitSettings(
            monthly_token_limit=self.monthly_token_limit,
            daily_generation_limit=self.daily_generation_limit,
            monthly_generation_limit=self.monthly_generation_limit,
            alert_threshold=self.alert_threshold,
        )


class UsageLimitsResponse(BaseModel):
    monthly_token_limit: int | None
    daily_generation_limit: int | None
    monthly_generation_limit: int | None
    alert_threshold: float
    updated_at: datetime | None

    @classmethod
    def from_settings(
        cls,
        settings: LimitSettings,
        updated_at: datetime | None,
    ) -> "UsageLimitsResponse":
        return cls(
            monthly_token_limit=settings.monthly_token_limit,
            daily_generation_limit=settings.daily_generation_limit,
            monthly_generation_limit=settings.monthly_generation_limit,
            alert_threshold=settings.alert_threshold,
            updated_at=updated_at,
        )

    @classmethod
    def from_record(cls, record: UsageLimit | None) -> "UsageLimitsResponse":
        return cls.from_settings(
            settings_from_record(record),
            None if record is None else record.updated_at,
        )


class UsageCountsResponse(BaseModel):
    daily_generations: int
    monthly_generations: int
    monthly_input_tokens: int
    monthly_output_tokens: int
    monthly_tokens: int

    @classmethod
    def from_totals(cls, totals: UsageTotals) -> "UsageCountsResponse":
        return cls(
            daily_generations=totals.daily_generations,
            monthly_generations=totals.monthly_generations,
            monthly_input_tokens=totals.monthly_input_tokens,
            monthly_output_tokens=totals.monthly_output_tokens,
            monthly_tokens=totals.monthly_tokens,
        )


class UsageRatiosResponse(BaseModel):
    monthly_tokens: float | None
    daily_generations: float | None
    monthly_generations: float | None


class UsageAlertResponse(BaseModel):
    id: UUID
    metric: UsageMetric
    period: str
    threshold: float
    triggered_at: datetime
    acknowledged_at: datetime | None

    @classmethod
    def from_record(cls, record: UsageAlert) -> "UsageAlertResponse":
        return cls(
            id=record.id,
            metric=cast(UsageMetric, record.metric),
            period=record.period,
            threshold=record.threshold,
            triggered_at=record.triggered_at,
            acknowledged_at=record.acknowledged_at,
        )


class UsageSummaryResponse(BaseModel):
    as_of: datetime
    day_start: datetime
    month_start: datetime
    timezone: Literal["UTC"] = "UTC"
    usage: UsageCountsResponse
    limits: UsageLimitsResponse
    ratios: UsageRatiosResponse
    alerting: list[UsageMetric]
    blocked: list[UsageMetric]
    status: Literal["ok", "alert", "blocked"]
    alerts: list[UsageAlertResponse]


class UsageEventResponse(BaseModel):
    id: UUID
    connection_id: UUID | None
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    total_tokens: int
    estimated: bool
    latency_ms: int
    status: Literal["pending", "ok", "error"]
    created_at: datetime

    @classmethod
    def from_record(cls, record: UsageEvent) -> "UsageEventResponse":
        raw_status = record.status
        event_state: Literal["pending", "ok", "error"] = (
            "ok" if raw_status == "ok" else "error" if raw_status == "error" else "pending"
        )
        return cls(
            id=record.id,
            connection_id=record.connection_id,
            provider=record.provider,
            model=record.model,
            input_tokens=record.input_tokens,
            output_tokens=record.output_tokens,
            total_tokens=record.total_tokens,
            estimated=record.estimated,
            latency_ms=record.latency_ms,
            status=event_state,
            created_at=record.created_at,
        )


class UsageEventListResponse(BaseModel):
    items: list[UsageEventResponse]
    total: int
    limit: int
    offset: int


@router.get("/limits", response_model=UsageLimitsResponse)
async def get_limits(
    current_user: CurrentUserDep,
    store: UsageStoreDep,
) -> UsageLimitsResponse:
    record = await store.get_limits(current_user.id)
    return UsageLimitsResponse.from_record(record)


@router.put("/limits", response_model=UsageLimitsResponse)
async def put_limits(
    payload: UsageLimitsUpdate,
    current_user: CurrentUserDep,
    store: UsageStoreDep,
) -> UsageLimitsResponse:
    saved = await store.save_limits(
        current_user.id,
        payload.to_settings(),
        now=datetime.now(UTC),
    )
    return UsageLimitsResponse.from_record(saved)


@router.delete("/limits", status_code=status.HTTP_204_NO_CONTENT)
async def delete_limits(
    current_user: CurrentUserDep,
    store: UsageStoreDep,
) -> Response:
    await store.delete_limits(current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/summary", response_model=UsageSummaryResponse)
async def get_summary(
    current_user: CurrentUserDep,
    store: UsageStoreDep,
) -> UsageSummaryResponse:
    now = datetime.now(UTC)
    window = period_window(now)
    snapshot = await store.get_snapshot(current_user.id, now=now)
    alerts = await store.current_period_alerts(current_user.id, now=now)

    ratios = compute_ratios(snapshot.totals, snapshot.settings)
    alerting = alerting_metrics(snapshot.totals, snapshot.settings)
    blocked = blocked_metrics(snapshot.totals, snapshot.settings)
    alerting_lookup = set(alerting)

    return UsageSummaryResponse(
        as_of=window.now,
        day_start=window.day_start,
        month_start=window.month_start,
        usage=UsageCountsResponse.from_totals(snapshot.totals),
        limits=UsageLimitsResponse.from_settings(
            snapshot.settings,
            snapshot.limits_updated_at,
        ),
        ratios=UsageRatiosResponse(
            monthly_tokens=ratios["monthly_tokens"],
            daily_generations=ratios["daily_generations"],
            monthly_generations=ratios["monthly_generations"],
        ),
        alerting=alerting,
        blocked=blocked,
        status=usage_status(blocked=blocked, alerting=alerting),
        alerts=[
            UsageAlertResponse.from_record(alert)
            for alert in alerts
            if alert.metric in alerting_lookup
        ],
    )


@router.get("/events", response_model=UsageEventListResponse)
async def list_events(
    current_user: CurrentUserDep,
    store: UsageStoreDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> UsageEventListResponse:
    events, total = await store.list_events(current_user.id, limit=limit, offset=offset)
    return UsageEventListResponse(
        items=[UsageEventResponse.from_record(event) for event in events],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/alerts", response_model=list[UsageAlertResponse])
async def list_alerts(
    current_user: CurrentUserDep,
    store: UsageStoreDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    unacknowledged_only: bool = False,
) -> list[UsageAlertResponse]:
    alerts = await store.list_alerts(
        current_user.id,
        unacknowledged_only=unacknowledged_only,
        limit=limit,
    )
    return [UsageAlertResponse.from_record(alert) for alert in alerts]


@router.post("/alerts/{alert_id}/acknowledge", response_model=UsageAlertResponse)
async def acknowledge_alert(
    alert_id: UUID,
    current_user: CurrentUserDep,
    store: UsageStoreDep,
) -> UsageAlertResponse:
    alert = await store.acknowledge_alert(
        current_user.id,
        alert_id,
        now=datetime.now(UTC),
    )
    if alert is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Alert not found.",
        )
    return UsageAlertResponse.from_record(alert)
