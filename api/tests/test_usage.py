from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.config import Settings
from app.deps import get_usage_store
from app.main import create_app
from app.usage_logic import (
    UsageLimitExceededError,
    UsageReservationError,
    period_window,
)
from tests.test_connections import _current_user_from_header, headers
from tests.usage_helpers import FakeUsageStore, finish, reserve, seed_usage_event

EVENT_KEYS = {
    "id",
    "connection_id",
    "provider",
    "model",
    "input_tokens",
    "output_tokens",
    "total_tokens",
    "estimated",
    "latency_ms",
    "status",
    "created_at",
}
LIMIT_KEYS = {
    "monthly_token_limit",
    "daily_generation_limit",
    "monthly_generation_limit",
    "alert_threshold",
    "updated_at",
}


@pytest.fixture
def store() -> FakeUsageStore:
    return FakeUsageStore()


@pytest.fixture
def client(store: FakeUsageStore) -> Iterator[TestClient]:
    app: FastAPI = create_app(Settings(_env_file=None, better_auth_url="http://auth.test"))
    app.dependency_overrides[get_current_user] = _current_user_from_header
    app.dependency_overrides[get_usage_store] = lambda: store
    with TestClient(app) as test_client:
        yield test_client


def put_limits(
    client: TestClient,
    user_id: str = "user-1",
    **body: object,
) -> dict[str, Any]:
    response = client.put(
        "/api/usage/limits",
        json=body,
        headers=headers(user_id),
    )
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def get_summary(client: TestClient, user_id: str = "user-1") -> dict[str, Any]:
    response = client.get("/api/usage/summary", headers=headers(user_id))
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def test_usage_endpoints_require_authentication(store: FakeUsageStore) -> None:
    app = create_app(Settings(_env_file=None, better_auth_url="http://auth.test"))
    app.dependency_overrides[get_usage_store] = lambda: store
    with TestClient(app) as client:
        requests: list[tuple[str, str, dict[str, object] | None]] = [
            ("GET", "/api/usage/limits", None),
            ("PUT", "/api/usage/limits", {"daily_generation_limit": 5}),
            ("DELETE", "/api/usage/limits", None),
            ("GET", "/api/usage/summary", None),
            ("GET", "/api/usage/events", None),
            ("GET", "/api/usage/alerts", None),
            ("POST", f"/api/usage/alerts/{uuid4()}/acknowledge", None),
        ]
        for method, path, body in requests:
            response = client.request(method, path, json=body)
            assert response.status_code == 401, (method, path)
            assert response.headers["www-authenticate"] == "Bearer"
    assert store.limits == {}
    assert store.events == {}
    assert store.alerts == {}


def test_limits_defaults_put_get_delete_round_trip(client: TestClient) -> None:
    default = client.get("/api/usage/limits", headers=headers())
    assert default.status_code == 200
    assert default.json() == {
        "monthly_token_limit": None,
        "daily_generation_limit": None,
        "monthly_generation_limit": None,
        "alert_threshold": 0.8,
        "updated_at": None,
    }

    saved = put_limits(
        client,
        monthly_token_limit=50_000,
        daily_generation_limit=5,
        monthly_generation_limit=80,
        alert_threshold=0.75,
    )
    assert set(saved) == LIMIT_KEYS
    assert saved["monthly_token_limit"] == 50_000
    assert saved["daily_generation_limit"] == 5
    assert saved["monthly_generation_limit"] == 80
    assert saved["alert_threshold"] == 0.75
    assert saved["updated_at"] is not None

    fetched = client.get("/api/usage/limits", headers=headers())
    assert fetched.status_code == 200
    assert fetched.json() == saved
    assert get_summary(client)["limits"] == saved

    deleted = client.delete("/api/usage/limits", headers=headers())
    assert deleted.status_code == 204
    assert deleted.content == b""

    after_delete = client.get("/api/usage/limits", headers=headers())
    assert after_delete.json() == {
        "monthly_token_limit": None,
        "daily_generation_limit": None,
        "monthly_generation_limit": None,
        "alert_threshold": 0.8,
        "updated_at": None,
    }
    assert client.delete("/api/usage/limits", headers=headers()).status_code == 204


def test_put_limits_replaces_omitted_fields_with_unlimited(client: TestClient) -> None:
    put_limits(client, monthly_token_limit=1000, daily_generation_limit=2)

    replaced = put_limits(client, alert_threshold=0.5)

    assert replaced["monthly_token_limit"] is None
    assert replaced["daily_generation_limit"] is None
    assert replaced["monthly_generation_limit"] is None
    assert replaced["alert_threshold"] == 0.5
    assert replaced["updated_at"] is not None

    lower_min = put_limits(client, alert_threshold=0.05, monthly_token_limit=1)
    assert lower_min["alert_threshold"] == 0.05
    assert lower_min["monthly_token_limit"] == 1
    upper_max = put_limits(
        client,
        alert_threshold=1.0,
        monthly_generation_limit=100_000,
    )
    assert upper_max["alert_threshold"] == 1.0
    assert upper_max["monthly_generation_limit"] == 100_000


@pytest.mark.parametrize(
    "body",
    [
        {"monthly_token_limit": 0},
        {"monthly_token_limit": -5},
        {"monthly_token_limit": 1_000_000_001},
        {"monthly_token_limit": 3.5},
        {"daily_generation_limit": 0},
        {"daily_generation_limit": 100_001},
        {"monthly_generation_limit": 0},
        {"monthly_generation_limit": 100_001},
        {"alert_threshold": 0.04},
        {"alert_threshold": 1.01},
        {"alert_threshold": "high"},
        {"monthly_token_limit": "lots"},
        {"user_id": "someone-else"},
    ],
)
def test_invalid_limits_are_rejected_without_saving(
    client: TestClient,
    body: dict[str, object],
) -> None:
    response = client.put("/api/usage/limits", json=body, headers=headers())

    assert response.status_code == 422, body
    unchanged = client.get("/api/usage/limits", headers=headers()).json()
    assert unchanged["updated_at"] is None
    assert unchanged["monthly_token_limit"] is None


def test_limits_are_scoped_to_the_current_user(client: TestClient) -> None:
    put_limits(client, "user-1", daily_generation_limit=1)

    other_default = client.get("/api/usage/limits", headers=headers("user-2")).json()
    assert other_default["daily_generation_limit"] is None

    put_limits(client, "user-2", daily_generation_limit=9)
    mine = client.get("/api/usage/limits", headers=headers("user-1")).json()
    assert mine["daily_generation_limit"] == 1

    client.delete("/api/usage/limits", headers=headers("user-2"))
    assert (
        client.get("/api/usage/limits", headers=headers("user-1")).json()["daily_generation_limit"]
        == 1
    )
    assert (
        client.get("/api/usage/limits", headers=headers("user-2")).json()["daily_generation_limit"]
        is None
    )


def test_summary_goes_from_ok_to_alert_to_blocked_and_blocks_next_call(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    put_limits(
        client,
        monthly_token_limit=1000,
        daily_generation_limit=2,
        monthly_generation_limit=5,
        alert_threshold=0.8,
    )

    initial = get_summary(client)
    assert initial["usage"] == {
        "daily_generations": 0,
        "monthly_generations": 0,
        "monthly_input_tokens": 0,
        "monthly_output_tokens": 0,
        "monthly_tokens": 0,
    }
    assert initial["ratios"] == {
        "monthly_tokens": 0.0,
        "daily_generations": 0.0,
        "monthly_generations": 0.0,
    }
    assert initial["alerting"] == []
    assert initial["blocked"] == []
    assert initial["status"] == "ok"
    assert initial["alerts"] == []
    assert initial["timezone"] == "UTC"
    assert initial["as_of"] and initial["day_start"] and initial["month_start"]

    first = reserve(store)
    finish(store, first.id, input_tokens=300, output_tokens=100, latency_ms=210)
    after_first = get_summary(client)
    assert after_first["usage"]["daily_generations"] == 1
    assert after_first["usage"]["monthly_generations"] == 1
    assert after_first["usage"]["monthly_input_tokens"] == 300
    assert after_first["usage"]["monthly_output_tokens"] == 100
    assert after_first["usage"]["monthly_tokens"] == 400
    assert after_first["ratios"]["monthly_tokens"] == pytest.approx(0.4)
    assert after_first["ratios"]["daily_generations"] == pytest.approx(0.5)
    assert after_first["status"] == "ok"
    assert after_first["alerts"] == []

    second = reserve(store)
    finish(store, second.id, input_tokens=300, output_tokens=100, latency_ms=150)
    after_second = get_summary(client)
    assert after_second["usage"] == {
        "daily_generations": 2,
        "monthly_generations": 2,
        "monthly_input_tokens": 600,
        "monthly_output_tokens": 200,
        "monthly_tokens": 800,
    }
    assert after_second["ratios"]["monthly_tokens"] == pytest.approx(0.8)
    assert after_second["ratios"]["daily_generations"] == pytest.approx(1.0)
    assert after_second["ratios"]["monthly_generations"] == pytest.approx(0.4)
    assert after_second["alerting"] == ["monthly_tokens", "daily_generations"]
    assert after_second["blocked"] == ["daily_generations"]
    assert after_second["status"] == "blocked"

    window = period_window()
    alerts = after_second["alerts"]
    assert {alert["metric"] for alert in alerts} == {"monthly_tokens", "daily_generations"}
    assert len(alerts) == 2
    for alert in alerts:
        assert set(alert) == {
            "id",
            "metric",
            "period",
            "threshold",
            "triggered_at",
            "acknowledged_at",
        }
        assert alert["threshold"] == 0.8
        assert alert["acknowledged_at"] is None
        expected_period = (
            window.day_key if alert["metric"] == "daily_generations" else window.month_key
        )
        assert alert["period"] == expected_period

    with pytest.raises(UsageLimitExceededError) as exc_info:
        reserve(store)
    assert exc_info.value.blocked_metrics == ("daily_generations",)
    assert "Daily generation limit reached" in str(exc_info.value)
    assert len(store.events) == 2

    events_response = client.get("/api/usage/events", headers=headers())
    assert events_response.status_code == 200
    events = events_response.json()
    assert events["total"] == 2
    assert events["limit"] == 20
    assert events["offset"] == 0
    items = events["items"]
    assert [item["id"] for item in items] == [str(second.id), str(first.id)]
    assert set(items[0]) == EVENT_KEYS
    assert items[0]["status"] == "ok"
    assert items[0]["provider"] == "openai"
    assert items[0]["model"] == "gpt-5.4-mini"
    assert items[0]["input_tokens"] == 300
    assert items[0]["output_tokens"] == 100
    assert items[0]["total_tokens"] == 400
    assert items[0]["estimated"] is False
    assert items[0]["latency_ms"] == 150
    assert items[0]["connection_id"] is None
    assert items[1]["latency_ms"] == 210


def test_80_percent_token_alert_does_not_block_but_100_percent_does(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    put_limits(client, monthly_token_limit=100, alert_threshold=0.8)

    first = reserve(store)
    finish(store, first.id, input_tokens=50, output_tokens=30)
    at_80 = get_summary(client)
    assert at_80["usage"]["monthly_tokens"] == 80
    assert at_80["ratios"]["monthly_tokens"] == pytest.approx(0.8)
    assert at_80["alerting"] == ["monthly_tokens"]
    assert at_80["blocked"] == []
    assert at_80["status"] == "alert"
    assert len(at_80["alerts"]) == 1
    assert at_80["alerts"][0]["metric"] == "monthly_tokens"
    assert at_80["alerts"][0]["threshold"] == 0.8

    second = reserve(store)
    finish(store, second.id, input_tokens=60, output_tokens=60)
    over = get_summary(client)
    assert over["usage"]["monthly_tokens"] == 200
    assert over["ratios"]["monthly_tokens"] == pytest.approx(2.0)
    assert over["alerting"] == ["monthly_tokens"]
    assert over["blocked"] == ["monthly_tokens"]
    assert over["status"] == "blocked"
    assert len(over["alerts"]) == 1

    with pytest.raises(UsageLimitExceededError) as exc_info:
        reserve(store)
    assert exc_info.value.blocked_metrics == ("monthly_tokens",)
    assert "Monthly token limit reached" in str(exc_info.value)
    assert len(store.events) == 2


def test_monthly_generation_limit_blocks_after_limit(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    put_limits(client, monthly_generation_limit=1, daily_generation_limit=5)

    first = reserve(store)
    finish(store, first.id, input_tokens=10, output_tokens=5)

    state = get_summary(client)
    assert state["usage"]["monthly_generations"] == 1
    assert state["ratios"]["monthly_generations"] == pytest.approx(1.0)
    assert state["ratios"]["daily_generations"] == pytest.approx(0.2)
    assert state["blocked"] == ["monthly_generations"]
    assert state["alerting"] == ["monthly_generations"]
    assert state["status"] == "blocked"

    with pytest.raises(UsageLimitExceededError) as exc_info:
        reserve(store)
    assert exc_info.value.blocked_metrics == ("monthly_generations",)
    assert "Monthly generation limit reached" in str(exc_info.value)


def test_pending_reservation_counts_and_failed_generation_counts(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    put_limits(
        client,
        daily_generation_limit=1,
        monthly_generation_limit=3,
        monthly_token_limit=1000,
    )

    pending = reserve(store)
    waiting = get_summary(client)
    assert waiting["usage"]["daily_generations"] == 1
    assert waiting["usage"]["monthly_generations"] == 1
    assert waiting["usage"]["monthly_tokens"] == 0
    assert waiting["blocked"] == ["daily_generations"]
    assert waiting["alerting"] == ["daily_generations"]
    assert waiting["status"] == "blocked"

    events = client.get("/api/usage/events", headers=headers()).json()
    assert events["total"] == 1
    assert events["items"][0]["status"] == "pending"

    with pytest.raises(UsageLimitExceededError):
        reserve(store)

    finished = finish(
        store,
        pending.id,
        status="error",
        input_tokens=10,
        output_tokens=0,
        latency_ms=75,
        estimated=True,
    )
    assert finished.status == "error"
    assert finished.total_tokens == 10

    after = get_summary(client)
    assert after["usage"]["daily_generations"] == 1
    assert after["usage"]["monthly_generations"] == 1
    assert after["usage"]["monthly_tokens"] == 10
    assert after["blocked"] == ["daily_generations"]
    assert after["alerts"][0]["metric"] == "daily_generations"

    event = client.get("/api/usage/events", headers=headers()).json()["items"][0]
    assert event["status"] == "error"
    assert event["estimated"] is True
    assert event["input_tokens"] == 10
    assert event["output_tokens"] == 0
    assert event["total_tokens"] == 10
    assert event["latency_ms"] == 75


def test_finish_is_single_use_scoped_to_owner_and_clamps_negative_values(
    store: FakeUsageStore,
) -> None:
    first = reserve(store)
    finish(store, first.id, input_tokens=5, output_tokens=2)
    with pytest.raises(UsageReservationError, match="already finalized"):
        finish(store, first.id)
    with pytest.raises(UsageReservationError, match="not found"):
        finish(store, uuid4())

    pending = reserve(store)
    with pytest.raises(UsageReservationError, match="not found"):
        finish(store, pending.id, user_id="user-2")
    # A rejected wrong-user finish must not finalize the owner's reservation.
    clamped = finish(
        store,
        pending.id,
        input_tokens=-5,
        output_tokens=-3,
        latency_ms=-1,
    )
    assert clamped.total_tokens == 0
    assert clamped.input_tokens == 0
    assert clamped.output_tokens == 0
    assert clamped.latency_ms == 0


def test_events_pagination_ordering_and_isolation(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    connection_id = uuid4()
    oldest = seed_usage_event(
        store,
        "user-1",
        input_tokens=10,
        output_tokens=5,
        created_at=datetime(2026, 1, 1, 10, 0, tzinfo=UTC),
        provider="openai",
        model="gpt-5.4-mini",
    )
    middle = seed_usage_event(
        store,
        "user-1",
        input_tokens=20,
        output_tokens=10,
        created_at=datetime(2026, 1, 1, 11, 0, tzinfo=UTC),
        status="pending",
        estimated=True,
        connection_id=connection_id,
        provider="gemini",
        model="gemini-3.8-flash",
        latency_ms=42,
    )
    newest = seed_usage_event(
        store,
        "user-1",
        input_tokens=30,
        output_tokens=15,
        created_at=datetime(2026, 1, 1, 12, 0, tzinfo=UTC),
        status="error",
        provider="anthropic",
        model="claude-sonnet-4-6",
    )
    theirs = seed_usage_event(store, "user-2", created_at=datetime(2026, 1, 1, 13, 0, tzinfo=UTC))

    first_page = client.get(
        "/api/usage/events?limit=2&offset=0",
        headers=headers(),
    ).json()
    assert first_page["total"] == 3
    assert first_page["limit"] == 2
    assert first_page["offset"] == 0
    assert [item["id"] for item in first_page["items"]] == [str(newest.id), str(middle.id)]
    assert first_page["items"][1]["connection_id"] == str(connection_id)
    assert first_page["items"][1]["status"] == "pending"
    assert first_page["items"][1]["estimated"] is True
    assert first_page["items"][1]["provider"] == "gemini"
    assert first_page["items"][1]["model"] == "gemini-3.8-flash"
    assert first_page["items"][1]["total_tokens"] == 30
    assert first_page["items"][1]["latency_ms"] == 42

    second_page = client.get(
        "/api/usage/events?limit=2&offset=2",
        headers=headers(),
    ).json()
    assert second_page["total"] == 3
    assert [item["id"] for item in second_page["items"]] == [str(oldest.id)]

    theirs_page = client.get("/api/usage/events", headers=headers("user-2")).json()
    assert theirs_page["total"] == 1
    assert [item["id"] for item in theirs_page["items"]] == [str(theirs.id)]

    empty = client.get("/api/usage/events", headers=headers("user-3")).json()
    assert empty == {"items": [], "total": 0, "limit": 20, "offset": 0}

    for query in ["limit=0", "limit=101", "offset=-1", "limit=abc"]:
        response = client.get(f"/api/usage/events?{query}", headers=headers())
        assert response.status_code == 422, query


def test_alerts_lowering_threshold_acknowledge_and_isolation(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    seed_usage_event(store, "user-1", input_tokens=300, output_tokens=300)

    unlimited = get_summary(client)
    assert unlimited["status"] == "ok"
    assert unlimited["ratios"] == {
        "monthly_tokens": None,
        "daily_generations": None,
        "monthly_generations": None,
    }
    assert client.get("/api/usage/alerts", headers=headers()).json() == []

    put_limits(client, monthly_token_limit=1000, alert_threshold=0.8)
    below = get_summary(client)
    assert below["status"] == "ok"
    assert below["alerting"] == []
    assert below["alerts"] == []
    assert below["ratios"]["monthly_tokens"] == pytest.approx(0.6)
    assert client.get("/api/usage/alerts", headers=headers()).json() == []

    # Lowering the threshold below current usage creates the alert on limit update.
    put_limits(client, monthly_token_limit=1000, alert_threshold=0.5)
    alerted = get_summary(client)
    assert alerted["status"] == "alert"
    assert alerted["alerting"] == ["monthly_tokens"]
    assert alerted["blocked"] == []
    assert len(alerted["alerts"]) == 1
    alert = alerted["alerts"][0]
    assert alert["metric"] == "monthly_tokens"
    assert alert["threshold"] == 0.5
    assert alert["period"] == period_window().month_key
    assert alert["acknowledged_at"] is None

    listed = client.get("/api/usage/alerts", headers=headers())
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [alert["id"]]
    assert client.get("/api/usage/alerts", headers=headers("user-2")).json() == []
    assert (
        client.post(
            f"/api/usage/alerts/{alert['id']}/acknowledge",
            headers=headers("user-2"),
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/usage/alerts/{uuid4()}/acknowledge",
            headers=headers(),
        ).status_code
        == 404
    )

    acknowledged = client.post(
        f"/api/usage/alerts/{alert['id']}/acknowledge",
        headers=headers(),
    )
    assert acknowledged.status_code == 200
    acknowledged_at = acknowledged.json()["acknowledged_at"]
    assert acknowledged_at is not None
    again = client.post(
        f"/api/usage/alerts/{alert['id']}/acknowledge",
        headers=headers(),
    )
    assert again.status_code == 200
    assert again.json()["acknowledged_at"] == acknowledged_at

    assert client.get("/api/usage/alerts?unacknowledged_only=true", headers=headers()).json() == []
    assert len(client.get("/api/usage/alerts", headers=headers()).json()) == 1
    after_ack = get_summary(client)
    assert after_ack["status"] == "alert"
    assert after_ack["alerts"][0]["acknowledged_at"] == acknowledged_at

    # Raising the limit clears the live alert state but keeps history.
    put_limits(client, monthly_token_limit=10000, alert_threshold=0.5)
    cleared = get_summary(client)
    assert cleared["status"] == "ok"
    assert cleared["alerting"] == []
    assert cleared["blocked"] == []
    assert cleared["alerts"] == []
    history = client.get("/api/usage/alerts", headers=headers()).json()
    assert len(history) == 1
    assert history[0]["acknowledged_at"] == acknowledged_at

    # Lowering the threshold again reuses the one alert row for this period (no duplicates).
    put_limits(client, monthly_token_limit=1000, alert_threshold=0.5)
    re_alerted = get_summary(client)
    assert re_alerted["status"] == "alert"
    assert len(re_alerted["alerts"]) == 1
    assert re_alerted["alerts"][0]["id"] == alert["id"]
    assert re_alerted["alerts"][0]["threshold"] == 0.5
    assert len(client.get("/api/usage/alerts", headers=headers()).json()) == 1


def test_summary_excludes_previous_month_but_events_keep_history(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    put_limits(client, monthly_token_limit=1000)
    window = period_window()
    old_time = window.month_start - timedelta(days=1)
    old = seed_usage_event(
        store,
        "user-1",
        input_tokens=900,
        output_tokens=100,
        created_at=old_time,
        provider="gemini",
        model="gemini-3.8-flash",
    )
    current = seed_usage_event(store, "user-1", input_tokens=50, output_tokens=50)

    state = get_summary(client)
    assert state["usage"]["monthly_tokens"] == 100
    assert state["usage"]["monthly_generations"] == 1
    assert state["usage"]["daily_generations"] == 1
    assert state["ratios"]["monthly_tokens"] == pytest.approx(0.1)
    assert state["status"] == "ok"

    events = client.get("/api/usage/events", headers=headers()).json()
    assert events["total"] == 2
    assert {item["id"] for item in events["items"]} == {str(old.id), str(current.id)}


def test_alerts_default_limit_and_pagination_query_validation(
    client: TestClient,
    store: FakeUsageStore,
) -> None:
    seed_usage_event(store, "user-1", input_tokens=900)

    put_limits(client, monthly_token_limit=1000)
    for query in ["limit=0", "limit=101"]:
        response = client.get(f"/api/usage/alerts?{query}", headers=headers())
        assert response.status_code == 422, query
    assert len(client.get("/api/usage/alerts?limit=1", headers=headers()).json()) == 1
