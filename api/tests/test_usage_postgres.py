import asyncio
import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

from app.auth import get_current_user
from app.config import Settings
from app.db import create_engine, create_session_factory
from app.main import create_app
from app.models import UsageAlert, UsageEvent, UsageLimit
from app.usage_logic import (
    FinalUsageEventStatus,
    LimitSettings,
    UsageLimitExceededError,
    UsageReservationError,
    period_window,
)
from app.usage_store import SqlUsageStore
from tests.test_connections import _current_user_from_header, headers

pytestmark = pytest.mark.skipif(
    os.getenv("RUN_DB_TESTS") != "1",
    reason="set RUN_DB_TESTS=1 and start PostgreSQL to run database tests",
)


async def _cleanup(settings: Settings, user_ids: list[str]) -> None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            await session.execute(delete(UsageAlert).where(UsageAlert.user_id.in_(user_ids)))
            await session.execute(delete(UsageEvent).where(UsageEvent.user_id.in_(user_ids)))
            await session.execute(delete(UsageLimit).where(UsageLimit.user_id.in_(user_ids)))
            await session.commit()
    finally:
        await engine.dispose()


async def _save_limits(
    settings: Settings,
    user_id: str,
    limits: LimitSettings,
    *,
    now: datetime | None = None,
) -> None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            store = SqlUsageStore(session)
            await store.save_limits(user_id, limits, now=now or datetime.now(UTC))
    finally:
        await engine.dispose()


async def _reserve_and_finish(
    settings: Settings,
    user_id: str,
    *,
    input_tokens: int,
    output_tokens: int,
    status: FinalUsageEventStatus = "ok",
    latency_ms: int = 120,
    estimated: bool = False,
    provider: str = "openai",
    model: str = "gpt-5.4-mini",
) -> UUID:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            store = SqlUsageStore(session)
            now = datetime.now(UTC)
            event = await store.reserve_generation(
                user_id=user_id,
                connection_id=None,
                provider=provider,
                model=model,
                now=now,
            )
            finished = await store.finish_generation(
                reservation_id=event.id,
                user_id=user_id,
                status=status,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
                estimated=estimated,
                now=now,
            )
            return finished.id
    finally:
        await engine.dispose()


async def _finish(
    settings: Settings,
    user_id: str,
    reservation_id: UUID,
    *,
    input_tokens: int,
    output_tokens: int,
    status: FinalUsageEventStatus = "ok",
) -> UUID:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            store = SqlUsageStore(session)
            finished = await store.finish_generation(
                reservation_id=reservation_id,
                user_id=user_id,
                status=status,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=90,
                estimated=False,
                now=datetime.now(UTC),
            )
            return finished.id
    finally:
        await engine.dispose()


async def _insert_event(settings: Settings, event: UsageEvent) -> UUID:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            session.add(event)
            await session.commit()
            return event.id
    finally:
        await engine.dispose()


async def _count_events(settings: Settings, user_id: str) -> int:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            result = await session.execute(
                select(func.count()).select_from(UsageEvent).where(UsageEvent.user_id == user_id)
            )
            return int(result.scalar_one())
    finally:
        await engine.dispose()


async def _reserve_concurrently(
    settings: Settings,
    user_id: str,
    count: int,
    now: datetime,
) -> tuple[list[UUID], list[UsageLimitExceededError]]:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    successes: list[UUID] = []
    blocked: list[UsageLimitExceededError] = []

    async def attempt() -> None:
        async with factory() as session:
            store = SqlUsageStore(session)
            try:
                event = await store.reserve_generation(
                    user_id=user_id,
                    connection_id=None,
                    provider="openai",
                    model="gpt-5.4-mini",
                    now=now,
                )
            except UsageLimitExceededError as exc:
                blocked.append(exc)
            else:
                successes.append(event.id)

    try:
        await asyncio.gather(*(attempt() for _ in range(count)))
    finally:
        await engine.dispose()
    return successes, blocked


def test_usage_limits_summary_events_and_alerts_against_real_postgres() -> None:
    settings = Settings(_env_file=None)
    owner = f"pg-usage-{uuid4()}"
    other = f"pg-other-{uuid4()}"
    app = create_app(settings)
    app.dependency_overrides[get_current_user] = _current_user_from_header

    limits_body = {
        "monthly_token_limit": 1000,
        "daily_generation_limit": 3,
        "monthly_generation_limit": 5,
        "alert_threshold": 0.8,
    }

    try:
        with TestClient(app) as client:
            defaults = client.get("/api/usage/limits", headers=headers(owner))
            assert defaults.status_code == 200
            assert defaults.json()["updated_at"] is None
            assert defaults.json()["monthly_token_limit"] is None
            assert defaults.json()["alert_threshold"] == 0.8

            saved = client.put(
                "/api/usage/limits",
                json=limits_body,
                headers=headers(owner),
            )
            assert saved.status_code == 200, saved.text
            assert saved.json()["monthly_token_limit"] == 1000
            assert saved.json()["daily_generation_limit"] == 3
            assert saved.json()["monthly_generation_limit"] == 5
            assert saved.json()["alert_threshold"] == 0.8
            assert saved.json()["updated_at"] is not None

            initial = client.get("/api/usage/summary", headers=headers(owner)).json()
            assert initial["usage"]["monthly_tokens"] == 0
            assert initial["ratios"] == {
                "monthly_tokens": 0.0,
                "daily_generations": 0.0,
                "monthly_generations": 0.0,
            }
            assert initial["status"] == "ok"
            assert initial["alerts"] == []

            window = period_window()
            old_time = window.month_start - timedelta(days=1)
            old_id = asyncio.run(
                _insert_event(
                    settings,
                    UsageEvent(
                        id=uuid4(),
                        user_id=owner,
                        connection_id=None,
                        provider="gemini",
                        model="gemini-3.8-flash",
                        input_tokens=500,
                        output_tokens=500,
                        total_tokens=1000,
                        estimated=False,
                        latency_ms=55,
                        status="ok",
                        created_at=old_time,
                    ),
                )
            )
            new_id = asyncio.run(
                _reserve_and_finish(
                    settings,
                    owner,
                    input_tokens=300,
                    output_tokens=100,
                    latency_ms=210,
                )
            )

            after_first = client.get("/api/usage/summary", headers=headers(owner)).json()
            assert after_first["usage"]["monthly_tokens"] == 400
            assert after_first["usage"]["daily_generations"] == 1
            assert after_first["usage"]["monthly_generations"] == 1
            assert after_first["ratios"]["monthly_tokens"] == pytest.approx(0.4)
            assert after_first["status"] == "ok"
            assert after_first["alerts"] == []

            page_one = client.get(
                "/api/usage/events?limit=1&offset=0",
                headers=headers(owner),
            ).json()
            assert page_one["total"] == 2
            assert len(page_one["items"]) == 1
            assert page_one["items"][0]["id"] == str(new_id)
            assert page_one["items"][0]["provider"] == "openai"
            assert page_one["items"][0]["model"] == "gpt-5.4-mini"
            assert page_one["items"][0]["input_tokens"] == 300
            assert page_one["items"][0]["output_tokens"] == 100
            assert page_one["items"][0]["total_tokens"] == 400
            assert page_one["items"][0]["status"] == "ok"
            assert page_one["items"][0]["estimated"] is False
            assert page_one["items"][0]["latency_ms"] == 210
            assert page_one["items"][0]["connection_id"] is None

            page_two = client.get(
                "/api/usage/events?limit=1&offset=1",
                headers=headers(owner),
            ).json()
            assert page_two["items"][0]["id"] == str(old_id)
            assert page_two["items"][0]["provider"] == "gemini"
            assert page_two["items"][0]["total_tokens"] == 1000
            assert client.get("/api/usage/events", headers=headers(other)).json()["total"] == 0

            asyncio.run(_reserve_and_finish(settings, owner, input_tokens=300, output_tokens=100))
            after_second = client.get("/api/usage/summary", headers=headers(owner)).json()
            assert after_second["usage"]["monthly_tokens"] == 800
            assert after_second["usage"]["daily_generations"] == 2
            assert after_second["usage"]["monthly_generations"] == 2
            assert after_second["ratios"]["monthly_tokens"] == pytest.approx(0.8)
            assert after_second["ratios"]["daily_generations"] == pytest.approx(2 / 3)
            assert after_second["ratios"]["monthly_generations"] == pytest.approx(0.4)
            assert after_second["alerting"] == ["monthly_tokens"]
            assert after_second["blocked"] == []
            assert after_second["status"] == "alert"
            assert len(after_second["alerts"]) == 1
            alert = after_second["alerts"][0]
            assert alert["metric"] == "monthly_tokens"
            assert alert["period"] == window.month_key
            assert alert["threshold"] == 0.8
            assert alert["acknowledged_at"] is None

            assert client.get("/api/usage/alerts", headers=headers(other)).json() == []
            assert (
                client.post(
                    f"/api/usage/alerts/{alert['id']}/acknowledge",
                    headers=headers(other),
                ).status_code
                == 404
            )
            listed = client.get("/api/usage/alerts", headers=headers(owner)).json()
            assert [item["id"] for item in listed] == [alert["id"]]
            assert (
                len(
                    client.get(
                        "/api/usage/alerts?unacknowledged_only=true",
                        headers=headers(owner),
                    ).json()
                )
                == 1
            )

            resaved = client.put(
                "/api/usage/limits",
                json=limits_body,
                headers=headers(owner),
            )
            assert resaved.status_code == 200
            assert len(client.get("/api/usage/alerts", headers=headers(owner)).json()) == 1

            acknowledged = client.post(
                f"/api/usage/alerts/{alert['id']}/acknowledge",
                headers=headers(owner),
            )
            assert acknowledged.status_code == 200
            acked_at = acknowledged.json()["acknowledged_at"]
            assert acked_at is not None
            acknowledged_again = client.post(
                f"/api/usage/alerts/{alert['id']}/acknowledge",
                headers=headers(owner),
            )
            assert acknowledged_again.status_code == 200
            assert acknowledged_again.json()["acknowledged_at"] == acked_at
            assert (
                client.get(
                    "/api/usage/alerts?unacknowledged_only=true",
                    headers=headers(owner),
                ).json()
                == []
            )
            after_ack = client.get("/api/usage/summary", headers=headers(owner)).json()
            assert after_ack["status"] == "alert"
            assert after_ack["alerts"][0]["acknowledged_at"] == acked_at

            deleted = client.delete("/api/usage/limits", headers=headers(owner))
            assert deleted.status_code == 204
            reset = client.get("/api/usage/summary", headers=headers(owner)).json()
            assert reset["limits"]["monthly_token_limit"] is None
            assert reset["limits"]["alert_threshold"] == 0.8
            assert reset["limits"]["updated_at"] is None
            assert reset["status"] == "ok"
            assert reset["blocked"] == []
            assert reset["alerts"] == []
            assert reset["usage"]["monthly_tokens"] == 800
            assert len(client.get("/api/usage/alerts", headers=headers(owner)).json()) == 1
            assert asyncio.run(_count_events(settings, owner)) == 3
    finally:
        asyncio.run(_cleanup(settings, [owner, other]))


def test_concurrent_reservations_respect_hard_stop_against_real_postgres() -> None:
    settings = Settings(_env_file=None)
    user_id = f"pg-usage-race-{uuid4()}"
    app = create_app(settings)
    app.dependency_overrides[get_current_user] = _current_user_from_header

    try:
        asyncio.run(
            _save_limits(
                settings,
                user_id,
                LimitSettings(
                    daily_generation_limit=1,
                    monthly_generation_limit=10,
                    monthly_token_limit=1_000_000,
                    alert_threshold=0.8,
                ),
            )
        )
        now = datetime.now(UTC)
        successes, blocked = asyncio.run(_reserve_concurrently(settings, user_id, 8, now))

        assert len(successes) == 1
        assert len(blocked) == 7
        assert all(exc.blocked_metrics == ("daily_generations",) for exc in blocked)
        assert asyncio.run(_count_events(settings, user_id)) == 1
        reservation_id = successes[0]

        with TestClient(app) as client:
            pending = client.get("/api/usage/summary", headers=headers(user_id)).json()
            assert pending["usage"]["daily_generations"] == 1
            assert pending["usage"]["monthly_tokens"] == 0
            assert pending["blocked"] == ["daily_generations"]
            assert pending["alerting"] == ["daily_generations"]
            assert pending["status"] == "blocked"
            assert len(pending["alerts"]) == 1

            asyncio.run(
                _finish(
                    settings,
                    user_id,
                    reservation_id,
                    input_tokens=100,
                    output_tokens=50,
                )
            )
            with pytest.raises(UsageReservationError, match="already finalized"):
                asyncio.run(
                    _finish(
                        settings,
                        user_id,
                        reservation_id,
                        input_tokens=999,
                        output_tokens=999,
                    )
                )

            done = client.get("/api/usage/summary", headers=headers(user_id)).json()
            assert done["usage"] == {
                "daily_generations": 1,
                "monthly_generations": 1,
                "monthly_input_tokens": 100,
                "monthly_output_tokens": 50,
                "monthly_tokens": 150,
            }
            assert done["blocked"] == ["daily_generations"]
            assert done["ratios"]["monthly_tokens"] == pytest.approx(150 / 1_000_000)
            assert len(done["alerts"]) == 1
            events = client.get("/api/usage/events", headers=headers(user_id)).json()
            assert events["total"] == 1
            assert events["items"][0]["id"] == str(reservation_id)
            assert events["items"][0]["status"] == "ok"
            assert events["items"][0]["total_tokens"] == 150
            assert events["items"][0]["latency_ms"] == 90
    finally:
        asyncio.run(_cleanup(settings, [user_id]))
