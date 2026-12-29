"""Pure usage-limit rules (no database or FastAPI imports).

One place computes periods, ratios, which limits block the next provider call,
and which alerts should exist. The SQL store, the in-memory test store and the
API routes all share these functions so they cannot disagree.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

UsageMetric = Literal["monthly_tokens", "daily_generations", "monthly_generations"]
UsageEventStatus = Literal["pending", "ok", "error"]
FinalUsageEventStatus = Literal["ok", "error"]
UsageSummaryStatus = Literal["ok", "alert", "blocked"]

METRICS: tuple[UsageMetric, ...] = (
    "monthly_tokens",
    "daily_generations",
    "monthly_generations",
)
DEFAULT_ALERT_THRESHOLD = 0.8
ALERT_THRESHOLD_MIN = 0.05
MAX_TOKEN_LIMIT = 1_000_000_000
MAX_GENERATION_LIMIT = 100_000

LIMIT_REACHED_MESSAGES: dict[UsageMetric, str] = {
    "monthly_tokens": (
        "Monthly token limit reached. Raise your limit or wait for the next UTC month."
    ),
    "daily_generations": (
        "Daily generation limit reached. Raise your limit or try again after UTC midnight."
    ),
    "monthly_generations": (
        "Monthly generation limit reached. Raise your limit or wait for the next UTC month."
    ),
}


@dataclass(frozen=True)
class LimitSettings:
    """User-selected limits. ``None`` means unlimited; alert threshold is a ratio."""

    monthly_token_limit: int | None = None
    daily_generation_limit: int | None = None
    monthly_generation_limit: int | None = None
    alert_threshold: float = DEFAULT_ALERT_THRESHOLD


@dataclass(frozen=True)
class UsageTotals:
    """Counts for the current UTC day/month. Pending events count as generations."""

    daily_generations: int = 0
    monthly_generations: int = 0
    monthly_input_tokens: int = 0
    monthly_output_tokens: int = 0

    @property
    def monthly_tokens(self) -> int:
        return self.monthly_input_tokens + self.monthly_output_tokens


@dataclass(frozen=True)
class PeriodWindow:
    """UTC day/month window for one instant, plus the keys stored on alerts."""

    now: datetime
    day_start: datetime
    month_start: datetime
    day_key: str
    month_key: str


@dataclass(frozen=True)
class UsageSnapshot:
    totals: UsageTotals
    settings: LimitSettings
    limits_updated_at: datetime | None


class UsageLimitExceededError(Exception):
    """Raised before a provider call when a user has hit a hard limit."""

    def __init__(self, blocked_metrics: Sequence[UsageMetric]) -> None:
        self.blocked_metrics: tuple[UsageMetric, ...] = tuple(blocked_metrics)
        first: UsageMetric = self.blocked_metrics[0] if self.blocked_metrics else "monthly_tokens"
        self.message = LIMIT_REACHED_MESSAGES[first]
        super().__init__(self.message)


class UsageReservationError(Exception):
    """Raised when a usage reservation cannot be finalized safely."""


def period_window(now: datetime | None = None) -> PeriodWindow:
    """Return the UTC day and month containing ``now`` (naive values are treated as UTC)."""
    current = now or datetime.now(UTC)
    if current.tzinfo is None:
        current = current.replace(tzinfo=UTC)
    current = current.astimezone(UTC)
    day_start = current.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = day_start.replace(day=1)
    return PeriodWindow(
        now=current,
        day_start=day_start,
        month_start=month_start,
        day_key=day_start.date().isoformat(),
        month_key=day_start.strftime("%Y-%m"),
    )


def metric_limit(metric: UsageMetric, settings: LimitSettings) -> int | None:
    if metric == "monthly_tokens":
        return settings.monthly_token_limit
    if metric == "daily_generations":
        return settings.daily_generation_limit
    return settings.monthly_generation_limit


def metric_used(metric: UsageMetric, totals: UsageTotals) -> int:
    if metric == "monthly_tokens":
        return totals.monthly_tokens
    if metric == "daily_generations":
        return totals.daily_generations
    return totals.monthly_generations


def metric_period(metric: UsageMetric, window: PeriodWindow) -> str:
    if metric == "daily_generations":
        return window.day_key
    return window.month_key


def compute_ratios(
    totals: UsageTotals,
    settings: LimitSettings,
) -> dict[UsageMetric, float | None]:
    ratios: dict[UsageMetric, float | None] = {}
    for metric in METRICS:
        limit = metric_limit(metric, settings)
        ratios[metric] = None if limit is None else metric_used(metric, totals) / limit
    return ratios


def blocked_metrics(totals: UsageTotals, settings: LimitSettings) -> list[UsageMetric]:
    """Metrics at or above 100% of their limit: the next provider call must be refused."""
    blocked: list[UsageMetric] = []
    for metric in METRICS:
        limit = metric_limit(metric, settings)
        if limit is not None and metric_used(metric, totals) >= limit:
            blocked.append(metric)
    return blocked


def alerting_metrics(totals: UsageTotals, settings: LimitSettings) -> list[UsageMetric]:
    """Metrics at or above the user's alert threshold (default 80%) of their limit."""
    alerting: list[UsageMetric] = []
    for metric in METRICS:
        limit = metric_limit(metric, settings)
        if limit is None:
            continue
        if metric_used(metric, totals) / limit >= settings.alert_threshold:
            alerting.append(metric)
    return alerting


def usage_status(
    *,
    blocked: Sequence[UsageMetric],
    alerting: Sequence[UsageMetric],
) -> UsageSummaryStatus:
    if blocked:
        return "blocked"
    if alerting:
        return "alert"
    return "ok"
