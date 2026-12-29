from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.usage_logic import (
    DEFAULT_ALERT_THRESHOLD,
    LIMIT_REACHED_MESSAGES,
    LimitSettings,
    UsageLimitExceededError,
    UsageTotals,
    alerting_metrics,
    blocked_metrics,
    compute_ratios,
    metric_limit,
    metric_period,
    metric_used,
    period_window,
    usage_status,
)


def test_period_window_uses_utc_day_and_month_boundaries() -> None:
    window = period_window(datetime(2026, 12, 31, 23, 59, 59, tzinfo=UTC))

    assert window.day_key == "2026-12-31"
    assert window.month_key == "2026-12"
    assert window.day_start == datetime(2026, 12, 31, 0, 0, tzinfo=UTC)
    assert window.month_start == datetime(2026, 12, 1, 0, 0, tzinfo=UTC)

    january = period_window(datetime(2027, 1, 1, 0, 0, 1, tzinfo=UTC))
    assert january.day_key == "2027-01-01"
    assert january.month_key == "2027-01"
    assert january.month_start == datetime(2027, 1, 1, 0, 0, tzinfo=UTC)


def test_period_window_converts_offsets_and_treats_naive_as_utc() -> None:
    # 00:30 on 1 March in India is still 19:00 on 28 February in UTC.
    india = timezone(timedelta(hours=5, minutes=30))
    window = period_window(datetime(2026, 3, 1, 0, 30, tzinfo=india))
    assert window.day_key == "2026-02-28"
    assert window.month_key == "2026-02"
    assert window.now == datetime(2026, 2, 28, 19, 0, tzinfo=UTC)

    naive = period_window(datetime(2026, 6, 15, 12, 0))
    assert naive.day_key == "2026-06-15"
    assert naive.month_key == "2026-06"
    assert naive.now.tzinfo is UTC


def test_defaults_are_unlimited_with_80_percent_alert_threshold() -> None:
    settings = LimitSettings()
    assert settings.alert_threshold == DEFAULT_ALERT_THRESHOLD == 0.8
    assert settings.monthly_token_limit is None
    assert settings.daily_generation_limit is None
    assert settings.monthly_generation_limit is None

    totals = UsageTotals(
        daily_generations=99,
        monthly_generations=500,
        monthly_input_tokens=1_000_000,
        monthly_output_tokens=1_000_000,
    )
    assert compute_ratios(totals, settings) == {
        "monthly_tokens": None,
        "daily_generations": None,
        "monthly_generations": None,
    }
    assert alerting_metrics(totals, settings) == []
    assert blocked_metrics(totals, settings) == []


def test_ratios_alerts_and_hard_stop_use_limit_and_threshold() -> None:
    settings = LimitSettings(
        monthly_token_limit=1000,
        daily_generation_limit=4,
        monthly_generation_limit=10,
    )
    totals = UsageTotals(
        daily_generations=3,
        monthly_generations=8,
        monthly_input_tokens=500,
        monthly_output_tokens=300,
    )

    ratios = compute_ratios(totals, settings)
    assert ratios["monthly_tokens"] == pytest.approx(0.8)
    assert ratios["daily_generations"] == pytest.approx(0.75)
    assert ratios["monthly_generations"] == pytest.approx(0.8)
    assert alerting_metrics(totals, settings) == ["monthly_tokens", "monthly_generations"]
    assert blocked_metrics(totals, settings) == []
    assert metric_limit("monthly_tokens", settings) == 1000
    assert metric_used("monthly_tokens", totals) == 800

    # One more generation reaches the daily limit and hard-stops the next call.
    totals = UsageTotals(
        daily_generations=4,
        monthly_generations=10,
        monthly_input_tokens=500,
        monthly_output_tokens=500,
    )
    assert compute_ratios(totals, settings) == {
        "monthly_tokens": pytest.approx(1.0),
        "daily_generations": pytest.approx(1.0),
        "monthly_generations": pytest.approx(1.0),
    }
    assert alerting_metrics(totals, settings) == [
        "monthly_tokens",
        "daily_generations",
        "monthly_generations",
    ]
    assert blocked_metrics(totals, settings) == [
        "monthly_tokens",
        "daily_generations",
        "monthly_generations",
    ]


def test_alert_threshold_boundary_is_inclusive_and_stop_is_at_100_percent() -> None:
    settings = LimitSettings(monthly_token_limit=1000, alert_threshold=0.8)

    just_below = UsageTotals(monthly_input_tokens=799)
    assert alerting_metrics(just_below, settings) == []
    assert blocked_metrics(just_below, settings) == []

    at_threshold = UsageTotals(monthly_input_tokens=800)
    assert alerting_metrics(at_threshold, settings) == ["monthly_tokens"]
    assert blocked_metrics(at_threshold, settings) == []

    at_limit = UsageTotals(monthly_input_tokens=1000)
    assert alerting_metrics(at_limit, settings) == ["monthly_tokens"]
    assert blocked_metrics(at_limit, settings) == ["monthly_tokens"]

    over_limit = UsageTotals(monthly_input_tokens=1500)
    assert blocked_metrics(over_limit, settings) == ["monthly_tokens"]

    custom_threshold = LimitSettings(monthly_token_limit=1000, alert_threshold=0.5)
    at_half = UsageTotals(monthly_input_tokens=500)
    assert alerting_metrics(at_half, custom_threshold) == ["monthly_tokens"]
    assert alerting_metrics(UsageTotals(monthly_input_tokens=499), custom_threshold) == []

    full_alert = LimitSettings(monthly_token_limit=1000, alert_threshold=1.0)
    assert alerting_metrics(UsageTotals(monthly_input_tokens=999), full_alert) == []
    assert alerting_metrics(UsageTotals(monthly_input_tokens=1000), full_alert) == [
        "monthly_tokens"
    ]


def test_metric_period_keys_put_daily_limits_in_day_buckets() -> None:
    window = period_window(datetime(2026, 12, 29, 8, 0, tzinfo=UTC))
    assert metric_period("daily_generations", window) == "2026-12-29"
    assert metric_period("monthly_tokens", window) == "2026-12"
    assert metric_period("monthly_generations", window) == "2026-12"


def test_usage_status_prioritises_blocked_over_alert() -> None:
    assert usage_status(blocked=[], alerting=[]) == "ok"
    assert usage_status(blocked=[], alerting=["monthly_tokens"]) == "alert"
    assert usage_status(blocked=["daily_generations"], alerting=["monthly_tokens"]) == "blocked"


def test_limit_exceeded_error_exposes_blocked_metrics_and_safe_message() -> None:
    error = UsageLimitExceededError(["daily_generations", "monthly_tokens"])
    assert error.blocked_metrics == ("daily_generations", "monthly_tokens")
    assert "Daily generation limit reached" in error.message
    assert str(error) == error.message

    tokens_error = UsageLimitExceededError(["monthly_tokens"])
    assert "Monthly token limit reached" in str(tokens_error)
    monthly_error = UsageLimitExceededError(["monthly_generations"])
    assert "Monthly generation limit reached" in str(monthly_error)
    assert UsageLimitExceededError([]).message == LIMIT_REACHED_MESSAGES["monthly_tokens"]
