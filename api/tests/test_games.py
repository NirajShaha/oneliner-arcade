import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app import games as games_module
from app.auth import CurrentUser, get_current_user
from app.crypto import ConnectionCipher
from app.deps import get_connection_store, get_game_store, get_usage_store
from app.games import GAME_GENERATION_TIMEOUT_SECONDS
from app.main import create_app
from app.models import UsageEvent
from app.providers.base import ProviderError, ProviderResult
from app.usage_logic import period_window
from tests.game_test_helpers import (
    FakeGameStore,
    GameProviderFactory,
    ScriptedGameProvider,
    seed_game,
    spec_result,
)
from tests.test_connections import (
    CIPHER_KEY,
    RAW_KEY,
    TEST_SETTINGS,
    FakeConnectionStore,
)
from tests.usage_helpers import FakeUsageStore

PUBLIC_GAME_KEYS = {
    "slug",
    "title",
    "tagline",
    "template",
    "spec",
    "creator_name",
    "plays",
    "likes",
    "parent_slug",
    "derivation",
    "published_at",
    "created_at",
}
OWN_GAME_KEYS = {
    "id",
    "slug",
    "status",
    "title",
    "tagline",
    "template",
    "prompt",
    "spec",
    "creator_name",
    "plays",
    "likes",
    "parent_game_id",
    "parent_slug",
    "derivation",
    "share_path",
    "created_at",
    "updated_at",
    "published_at",
}


def _game_user(request: Request) -> CurrentUser:
    return CurrentUser(
        id=request.headers.get("x-test-user", "user-1"),
        email="player@example.com",
        name=request.headers.get("x-test-name", "Ada Lovelace"),
    )


def h(user_id: str = "user-1", name: str = "Ada Lovelace") -> dict[str, str]:
    return {"x-test-user": user_id, "x-test-name": name}


@dataclass
class GameEnv:
    app: FastAPI
    client: TestClient
    games: FakeGameStore
    connections: FakeConnectionStore
    usage: FakeUsageStore
    factory: GameProviderFactory


@pytest.fixture
def env() -> Iterator[GameEnv]:
    games = FakeGameStore()
    connections = FakeConnectionStore()
    usage = FakeUsageStore()
    factory = GameProviderFactory()
    app = create_app(
        TEST_SETTINGS,
        connection_cipher=ConnectionCipher(CIPHER_KEY),
        provider_factory=factory,
    )
    app.dependency_overrides[get_current_user] = _game_user
    app.dependency_overrides[get_game_store] = lambda: games
    app.dependency_overrides[get_connection_store] = lambda: connections
    app.dependency_overrides[get_usage_store] = lambda: usage
    with TestClient(app) as client:
        yield GameEnv(
            app=app,
            client=client,
            games=games,
            connections=connections,
            usage=usage,
            factory=factory,
        )


def make_connection(env: GameEnv, user_id: str = "user-1") -> str:
    response = env.client.post(
        "/api/connections",
        json={
            "provider": "openai",
            "label": "Main",
            "model": "gpt-5.4-mini",
            "api_key": RAW_KEY,
        },
        headers=h(user_id),
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()
    return str(data["id"])


def generate(
    env: GameEnv,
    connection_id: str,
    prompt: str = "A cat catches falling samosas",
    *,
    user_id: str = "user-1",
    name: str = "Ada Lovelace",
    **extra: Any,
) -> Any:
    body: dict[str, Any] = {"connection_id": connection_id, "prompt": prompt}
    body.update(extra)
    return env.client.post("/api/games/generate", json=body, headers=h(user_id, name))


def tweak(
    env: GameEnv,
    game_id: str | UUID,
    connection_id: str,
    tweak_text: str = "Make it rain chai cups too",
    *,
    user_id: str = "user-1",
    **extra: Any,
) -> Any:
    body: dict[str, Any] = {"connection_id": connection_id, "tweak": tweak_text}
    body.update(extra)
    return env.client.post(
        f"/api/games/{game_id}/tweak",
        json=body,
        headers=h(user_id),
    )


def events_in_order(env: GameEnv) -> list[UsageEvent]:
    return list(env.usage.events.values())


def test_private_game_routes_require_auth_but_public_share_does_not() -> None:
    app = create_app(
        TEST_SETTINGS,
        connection_cipher=ConnectionCipher(CIPHER_KEY),
        provider_factory=GameProviderFactory(),
    )
    app.dependency_overrides[get_game_store] = lambda: FakeGameStore()
    app.dependency_overrides[get_connection_store] = lambda: FakeConnectionStore()
    app.dependency_overrides[get_usage_store] = lambda: FakeUsageStore()
    game_id = uuid4()
    with TestClient(app) as client:
        requests: list[tuple[str, str, dict[str, Any] | None]] = [
            ("GET", "/api/games", None),
            (
                "POST",
                "/api/games/generate",
                {"connection_id": str(uuid4()), "prompt": "A cat catches samosas"},
            ),
            ("GET", f"/api/games/{game_id}", None),
            (
                "POST",
                f"/api/games/{game_id}/tweak",
                {"connection_id": str(uuid4()), "tweak": "Add stars"},
            ),
            ("POST", f"/api/games/{game_id}/publish", None),
            ("POST", f"/api/games/{game_id}/unpublish", None),
            ("DELETE", f"/api/games/{game_id}", None),
            ("POST", "/api/share/games/any-slug/remix", None),
        ]
        for method, path, body in requests:
            response = client.request(method, path, json=body)
            assert response.status_code == 401, (method, path)
            assert response.headers["www-authenticate"] == "Bearer"

        assert client.get("/api/share/games/any-slug").status_code == 404
        assert client.post("/api/share/games/any-slug/play").status_code == 404


def test_make_slug_and_creator_name_rules() -> None:
    slug = games_module.make_slug("A Cat Catches 100 Samosas! 🐱")
    assert re.fullmatch(r"a-cat-catches-100-samosas-[0-9a-f]{8}", slug)

    fallback = games_module.make_slug("सुपर गेम")
    assert re.fullmatch(r"game-[0-9a-f]{8}", fallback)

    long_slug = games_module.make_slug("  Very Long Title " * 10)
    assert len(long_slug) <= 49
    assert re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{8}", long_slug)
    assert "--" not in long_slug

    generated = {games_module.make_slug("Same Title") for _ in range(20)}
    assert len(generated) == 20

    assert games_module.clean_creator_name("  Grace   Hopper  ") == "Grace Hopper"
    assert games_module.clean_creator_name(None) == "Arcade player"
    assert games_module.clean_creator_name("   ") == "Arcade player"
    assert len(games_module.clean_creator_name("x" * 200)) == 80


def test_generate_game_success_uses_connection_usage_and_saves_draft(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [
            spec_result(
                "catcher",
                title="Samosas Catcher",
                input_tokens=120,
                output_tokens=80,
                model="gpt-5.4-mini",
            )
        ]
    )
    connection_id = make_connection(env)

    response = generate(
        env,
        connection_id,
        prompt="  A cat catches   falling samosas  ",
        template_hint="catcher",
        model="gpt-5.4-mini",
    )

    assert response.status_code == 201, response.text
    assert RAW_KEY not in response.text
    data = response.json()
    assert set(data) == OWN_GAME_KEYS
    assert re.fullmatch(r"samosas-catcher-[0-9a-f]{8}", data["slug"])
    assert data["status"] == "draft"
    assert data["title"] == "Samosas Catcher"
    assert data["tagline"] == "A tiny test game."
    assert data["template"] == "catcher"
    assert data["prompt"] == "A cat catches falling samosas"
    assert data["spec"]["title"] == "Samosas Catcher"
    assert data["spec"]["template"] == "catcher"
    assert data["creator_name"] == "Ada Lovelace"
    assert data["plays"] == 0
    assert data["likes"] == 0
    assert data["parent_game_id"] is None
    assert data["parent_slug"] is None
    assert data["derivation"] is None
    assert data["share_path"] == f"/g/{data['slug']}"
    assert data["published_at"] is None
    assert data["created_at"] and data["updated_at"]

    assert len(env.factory.calls) == 1
    call = env.factory.calls[0]
    assert call.provider_id == "openai"
    assert call.api_key == RAW_KEY
    assert call.model == "gpt-5.4-mini"
    assert call.account_id is None
    assert call.base_url is None
    assert call.session_id == connection_id
    assert call.timeout == GAME_GENERATION_TIMEOUT_SECONDS

    assert len(env.factory.provider.requests) == 1
    provider_request = env.factory.provider.requests[0]
    assert provider_request.model == "gpt-5.4-mini"
    assert provider_request.prompt.template_hint == "catcher"
    assert "A cat catches falling samosas" in provider_request.prompt.user
    assert "Template hint: catcher" in provider_request.prompt.user
    assert "GameSpec JSON schema" in provider_request.prompt.system

    events = events_in_order(env)
    assert len(events) == 1
    event = events[0]
    assert event.status == "ok"
    assert event.provider == "openai"
    assert event.model == "gpt-5.4-mini"
    assert event.connection_id == UUID(connection_id)
    assert event.input_tokens == 120
    assert event.output_tokens == 80
    assert event.total_tokens == 200
    assert event.estimated is False
    assert event.latency_ms >= 0

    summary = env.client.get("/api/usage/summary", headers=h()).json()
    assert summary["usage"]["daily_generations"] == 1
    assert summary["usage"]["monthly_generations"] == 1
    assert summary["usage"]["monthly_tokens"] == 200

    own = env.client.get(f"/api/games/{data['id']}", headers=h())
    assert own.status_code == 200
    assert own.json() == data
    listed = env.client.get("/api/games", headers=h()).json()
    assert listed["total"] == 1
    assert listed["items"][0]["id"] == data["id"]
    assert env.client.get(f"/api/share/games/{data['slug']}").status_code == 404
    assert len(env.games.rows) == 1


def test_generate_validates_prompt_before_consuming_usage(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider([spec_result()])
    connection_id = make_connection(env)

    too_short = generate(env, connection_id, prompt="   ")
    assert too_short.status_code == 422
    assert too_short.json()["detail"] == "Game idea must be at least 3 characters."

    too_long = generate(env, connection_id, prompt="x" * 1001)
    assert too_long.status_code == 422

    assert env.usage.events == {}
    assert env.factory.calls == []
    assert env.games.rows == {}

    ok = generate(env, connection_id)
    assert ok.status_code == 201
    assert len(env.usage.events) == 1


def test_generate_requires_owned_connection_and_valid_payload(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider([spec_result()])
    connection_id = make_connection(env)

    other_user = generate(env, connection_id, user_id="user-2")
    assert other_user.status_code == 404
    assert other_user.json()["detail"] == "Connection not found."

    missing = generate(env, str(uuid4()))
    assert missing.status_code == 404

    bad_model = generate(env, connection_id, model="bad model")
    assert bad_model.status_code == 422
    bad_hint = generate(env, connection_id, template_hint="racing")
    assert bad_hint.status_code == 422
    bad_extra = generate(env, connection_id, status="published")
    assert bad_extra.status_code == 422
    bad_json = env.client.post(
        "/api/games/generate",
        json={"connection_id": "not-a-uuid", "prompt": "A cat catches samosas"},
        headers=h(),
    )
    assert bad_json.status_code == 422

    assert env.usage.events == {}
    assert env.factory.calls == []
    assert env.games.rows == {}


def test_generate_uses_connection_default_model_and_allows_override(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [
            spec_result(model="gpt-5.4-mini", input_tokens=100, output_tokens=50),
            spec_result(model="gpt-5.4", input_tokens=50, output_tokens=25),
            spec_result(model="gpt-5.4-mini", input_tokens=10, output_tokens=5),
        ]
    )
    connection_id = make_connection(env)

    first = generate(env, connection_id)
    second = generate(env, connection_id, model="  gpt-5.4  ")
    blank_override = generate(env, connection_id, model="   ")

    assert first.status_code == 201
    assert second.status_code == 201
    assert blank_override.status_code == 201
    assert [call.model for call in env.factory.calls] == [
        "gpt-5.4-mini",
        "gpt-5.4",
        "gpt-5.4-mini",
    ]
    assert [request.model for request in env.factory.provider.requests] == [
        "gpt-5.4-mini",
        "gpt-5.4",
        "gpt-5.4-mini",
    ]
    events = events_in_order(env)
    assert [event.model for event in events] == ["gpt-5.4-mini", "gpt-5.4", "gpt-5.4-mini"]
    assert [event.total_tokens for event in events] == [150, 75, 15]


def test_generate_hard_stop_blocks_before_provider_call(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider([spec_result(), spec_result(), spec_result()])
    connection_id = make_connection(env)
    limits = env.client.put(
        "/api/usage/limits",
        json={
            "daily_generation_limit": 1,
            "monthly_generation_limit": 5,
            "monthly_token_limit": 100_000,
            "alert_threshold": 0.8,
        },
        headers=h(),
    )
    assert limits.status_code == 200

    first = generate(env, connection_id)
    assert first.status_code == 201
    assert len(env.usage.events) == 1
    assert len(env.factory.calls) == 1
    first_id = first.json()["id"]

    blocked = generate(env, connection_id)
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == {
        "code": "usage_limit_reached",
        "message": (
            "Daily generation limit reached. Raise your limit or try again after UTC midnight."
        ),
        "blocked": ["daily_generations"],
    }
    assert len(env.factory.calls) == 1
    assert len(env.usage.events) == 1
    assert RAW_KEY not in blocked.text

    blocked_tweak = tweak(env, first_id, connection_id)
    assert blocked_tweak.status_code == 429
    assert blocked_tweak.json()["detail"]["code"] == "usage_limit_reached"
    assert len(env.factory.calls) == 1
    assert len(env.games.rows) == 1

    summary = env.client.get("/api/usage/summary", headers=h()).json()
    assert summary["usage"]["daily_generations"] == 1
    assert summary["status"] == "blocked"
    assert summary["blocked"] == ["daily_generations"]


@pytest.mark.parametrize(
    ("code", "expected_status"),
    [
        ("auth_error", 400),
        ("billing_error", 400),
        ("config_error", 400),
        ("bad_request", 400),
        ("not_found", 400),
        ("rate_limited", 502),
        ("timeout", 502),
        ("upstream_unavailable", 502),
        ("network_error", 502),
        ("invalid_response", 502),
        ("provider_error", 502),
    ],
)
def test_generate_provider_errors_are_mapped_and_finalize_usage(
    env: GameEnv,
    code: str,
    expected_status: int,
) -> None:
    message = f"OpenAI test failure ({code})."
    retryable = code in {"rate_limited", "timeout", "upstream_unavailable", "network_error"}
    env.factory.provider = ScriptedGameProvider(
        [ProviderError(message, code=code, retryable=retryable)]
    )
    connection_id = make_connection(env)

    response = generate(env, connection_id)

    assert response.status_code == expected_status
    assert response.json()["detail"] == {
        "code": code,
        "message": message,
        "retryable": retryable,
    }
    assert RAW_KEY not in response.text
    assert env.games.rows == {}
    events = events_in_order(env)
    assert len(events) == 1
    event = events[0]
    assert event.status == "error"
    assert event.input_tokens == 0
    assert event.output_tokens == 0
    assert event.total_tokens == 0
    assert event.estimated is True
    assert event.latency_ms >= 0
    summary = env.client.get("/api/usage/summary", headers=h()).json()
    assert summary["usage"]["daily_generations"] == 1
    assert summary["usage"]["monthly_tokens"] == 0


def test_generate_provider_factory_error_finalizes_usage(env: GameEnv) -> None:
    env.factory.error = ProviderError(
        "Custom OpenAI-compatible endpoint is not configured.",
        code="config_error",
    )
    connection_id = make_connection(env)

    response = generate(env, connection_id)

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "config_error"
    assert env.factory.provider.requests == []
    events = events_in_order(env)
    assert len(events) == 1
    assert events[0].status == "error"
    assert events[0].estimated is True
    assert env.games.rows == {}


def test_generate_invalid_model_output_finalizes_usage_with_tokens(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [
            ProviderResult(
                text="not json",
                provider="openai",
                model="gpt-5.4-mini",
                input_tokens=11,
                output_tokens=22,
            ),
            ProviderResult(
                text="still not json",
                provider="openai",
                model="gpt-5.4-mini",
                input_tokens=33,
                output_tokens=44,
            ),
        ]
    )
    connection_id = make_connection(env)

    response = generate(env, connection_id)

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "generation_failed"
    assert "could not generate a valid game" in detail["message"]
    assert any("not valid JSON" in error for error in detail["errors"])
    assert RAW_KEY not in response.text
    assert env.games.rows == {}
    assert len(env.factory.provider.requests) == 2
    repair_request = env.factory.provider.requests[1]
    assert "Repair attempt" in repair_request.prompt.system
    assert "not json" in repair_request.prompt.user

    events = events_in_order(env)
    assert len(events) == 1
    event = events[0]
    assert event.status == "error"
    assert event.input_tokens == 44
    assert event.output_tokens == 66
    assert event.total_tokens == 110
    assert event.estimated is False
    summary = env.client.get("/api/usage/summary", headers=h()).json()
    assert summary["usage"]["monthly_tokens"] == 110
    assert summary["usage"]["daily_generations"] == 1


def test_generate_decrypt_failure_finalizes_usage_and_returns_conflict(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider([spec_result()])
    connection_id = make_connection(env)
    env.connections.rows[UUID(connection_id)].encrypted_key = b"tampered-ciphertext"

    response = generate(env, connection_id)

    assert response.status_code == 409
    assert response.json()["detail"] == (
        "Stored API key could not be decrypted. Save the key again."
    )
    assert env.factory.calls == []
    assert env.games.rows == {}
    events = events_in_order(env)
    assert len(events) == 1
    assert events[0].status == "error"
    assert events[0].estimated is True
    assert events[0].total_tokens == 0


def test_generate_unexpected_exception_finalizes_usage(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider([RuntimeError("boom")])
    connection_id = make_connection(env)

    with TestClient(env.app, raise_server_exceptions=False) as raw_client:
        response = raw_client.post(
            "/api/games/generate",
            json={"connection_id": connection_id, "prompt": "A cat catches samosas"},
            headers=h(),
        )

    assert response.status_code == 500
    events = events_in_order(env)
    assert len(events) == 1
    assert events[0].status == "error"
    assert events[0].estimated is True
    assert events[0].total_tokens == 0
    assert env.games.rows == {}


def test_tweak_game_creates_linked_variant_and_spends_usage(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [
            spec_result("catcher", title="Samosas Catcher", input_tokens=120, output_tokens=80),
            spec_result("catcher", title="Chai Catcher", input_tokens=60, output_tokens=40),
            spec_result("whack", title="Whack the Chai", input_tokens=50, output_tokens=30),
        ]
    )
    connection_id = make_connection(env)
    parent_response = generate(env, connection_id)
    assert parent_response.status_code == 201
    parent = parent_response.json()

    response = tweak(
        env,
        parent["id"],
        connection_id,
        "  Make it rain chai cups too ",
    )

    assert response.status_code == 201, response.text
    child = response.json()
    assert child["id"] != parent["id"]
    assert re.fullmatch(r"chai-catcher-[0-9a-f]{8}", child["slug"])
    assert child["title"] == "Chai Catcher"
    assert child["status"] == "draft"
    assert child["template"] == "catcher"
    assert child["prompt"] == (
        "A cat catches falling samosas Change requested: Make it rain chai cups too"
    )
    assert child["creator_name"] == "Ada Lovelace"
    assert child["parent_game_id"] == parent["id"]
    assert child["parent_slug"] == parent["slug"]
    assert child["derivation"] == "tweak"
    assert child["plays"] == 0
    assert child["likes"] == 0
    assert child["published_at"] is None

    assert len(env.factory.provider.requests) == 2
    tweak_request = env.factory.provider.requests[1]
    assert tweak_request.prompt.template_hint == "catcher"
    assert "Change requested: Make it rain chai cups too" in tweak_request.prompt.user

    parent_after = env.client.get(f"/api/games/{parent['id']}", headers=h()).json()
    assert parent_after == parent

    override_response = tweak(
        env,
        parent["id"],
        connection_id,
        "Turn it into a whack game",
        template_hint="whack",
    )
    assert override_response.status_code == 201
    override_child = override_response.json()
    assert override_child["title"] == "Whack the Chai"
    assert override_child["template"] == "whack"
    assert override_child["derivation"] == "tweak"
    assert env.factory.provider.requests[2].prompt.template_hint == "whack"
    assert len(env.games.rows) == 3

    events = events_in_order(env)
    assert [event.status for event in events] == ["ok", "ok", "ok"]
    assert [event.total_tokens for event in events] == [200, 100, 80]
    summary = env.client.get("/api/usage/summary", headers=h()).json()
    assert summary["usage"]["daily_generations"] == 3
    assert summary["usage"]["monthly_tokens"] == 380


def test_tweak_rejects_bad_inputs_without_spending_usage(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider([spec_result()])
    connection_id = make_connection(env)
    parent = seed_game(env.games, "user-1", slug="parent-game-aaaaaaaa")
    long_parent = seed_game(
        env.games,
        "user-1",
        slug="long-game-bbbbbbbb",
        prompt="x" * 470,
        title="Long Game",
    )
    removed_parent = seed_game(
        env.games,
        "user-1",
        slug="removed-game-cccccccc",
        status="removed",
        title="Removed Game",
    )
    other_parent = seed_game(
        env.games,
        "user-2",
        slug="other-game-dddddddd",
        title="Other Game",
    )

    assert tweak(env, str(uuid4()), connection_id).status_code == 404
    assert tweak(env, parent.id, connection_id, user_id="user-2").status_code == 404
    assert tweak(env, other_parent.id, connection_id).status_code == 404

    removed = tweak(env, removed_parent.id, connection_id)
    assert removed.status_code == 409
    assert removed.json()["detail"] == "Removed games cannot be tweaked."

    blank = tweak(env, parent.id, connection_id, "   ")
    assert blank.status_code == 422
    assert blank.json()["detail"] == "Game idea must be at least 3 characters."

    too_long = tweak(env, long_parent.id, connection_id, "Add more stars to the sky now")
    assert too_long.status_code == 422
    assert "longer than 500 characters" in too_long.json()["detail"]

    missing_tweak = env.client.post(
        f"/api/games/{parent.id}/tweak",
        json={"connection_id": connection_id},
        headers=h(),
    )
    assert missing_tweak.status_code == 422
    extra_field = tweak(env, parent.id, connection_id, provider="openai")
    assert extra_field.status_code == 422

    missing_connection = tweak(env, parent.id, str(uuid4()))
    assert missing_connection.status_code == 404
    assert missing_connection.json()["detail"] == "Connection not found."

    assert env.usage.events == {}
    assert env.factory.calls == []
    assert len(env.games.rows) == 4


def test_publish_unpublish_delete_and_public_share_lifecycle(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [spec_result("catcher", title="Samosas Catcher", input_tokens=100, output_tokens=50)]
    )
    connection_id = make_connection(env)
    created = generate(env, connection_id, template_hint="catcher").json()
    game_id = created["id"]
    slug = created["slug"]

    assert env.client.get(f"/api/share/games/{slug}").status_code == 404
    assert env.client.post(f"/api/share/games/{slug}/play").status_code == 404
    assert env.client.post(f"/api/games/{game_id}/publish", headers=h("user-2")).status_code == 404
    assert env.client.get(f"/api/games/{game_id}", headers=h("user-2")).status_code == 404
    assert env.client.delete(f"/api/games/{game_id}", headers=h("user-2")).status_code == 404

    published = env.client.post(f"/api/games/{game_id}/publish", headers=h())
    assert published.status_code == 200
    published_data = published.json()
    assert published_data["status"] == "published"
    assert published_data["published_at"] is not None
    again = env.client.post(f"/api/games/{game_id}/publish", headers=h())
    assert again.status_code == 200
    assert again.json()["published_at"] == published_data["published_at"]

    shared = env.client.get(f"/api/share/games/{slug}")
    assert shared.status_code == 200
    public = shared.json()
    assert set(public) == PUBLIC_GAME_KEYS
    assert "prompt" not in public and "id" not in public and "user_id" not in public
    assert public["slug"] == slug
    assert public["title"] == "Samosas Catcher"
    assert public["tagline"] == "A tiny test game."
    assert public["template"] == "catcher"
    assert public["spec"] == created["spec"]
    assert public["creator_name"] == "Ada Lovelace"
    assert public["plays"] == 0
    assert public["likes"] == 0
    assert public["parent_slug"] is None
    assert public["derivation"] is None
    assert public["published_at"] is not None
    assert public["created_at"] is not None

    play_one = env.client.post(f"/api/share/games/{slug}/play")
    assert play_one.status_code == 200
    assert play_one.json() == {"slug": slug, "plays": 1}
    play_two = env.client.post(f"/api/share/games/{slug}/play")
    assert play_two.json() == {"slug": slug, "plays": 2}
    assert env.client.get(f"/api/share/games/{slug}").json()["plays"] == 2
    assert env.client.get(f"/api/games/{game_id}", headers=h()).json()["plays"] == 2

    unpublished = env.client.post(f"/api/games/{game_id}/unpublish", headers=h())
    assert unpublished.status_code == 200
    assert unpublished.json()["status"] == "unlisted"
    assert unpublished.json()["published_at"] is None
    assert env.client.get(f"/api/share/games/{slug}").status_code == 200
    assert env.client.post(f"/api/share/games/{slug}/play").json()["plays"] == 3

    assert env.client.post(f"/api/games/{game_id}/unpublish", headers=h()).status_code == 409
    republished = env.client.post(f"/api/games/{game_id}/publish", headers=h())
    assert republished.status_code == 200
    assert republished.json()["status"] == "published"
    assert republished.json()["published_at"] is not None

    deleted = env.client.delete(f"/api/games/{game_id}", headers=h())
    assert deleted.status_code == 204
    assert deleted.content == b""
    removed = env.client.get(f"/api/games/{game_id}", headers=h())
    assert removed.status_code == 200
    assert removed.json()["status"] == "removed"
    assert removed.json()["published_at"] is None
    assert env.client.get(f"/api/share/games/{slug}").status_code == 404
    assert env.client.post(f"/api/share/games/{slug}/play").status_code == 404

    publish_removed = env.client.post(f"/api/games/{game_id}/publish", headers=h())
    assert publish_removed.status_code == 409
    assert publish_removed.json()["detail"] == "Removed games cannot be published."
    unpublish_removed = env.client.post(f"/api/games/{game_id}/unpublish", headers=h())
    assert unpublish_removed.status_code == 409
    assert unpublish_removed.json()["detail"] == "Removed games cannot be unpublished."
    assert env.client.delete(f"/api/games/{game_id}", headers=h()).status_code == 204

    default_list = env.client.get("/api/games", headers=h()).json()
    assert default_list["total"] == 0
    assert default_list["items"] == []
    removed_list = env.client.get("/api/games?status=removed", headers=h()).json()
    assert removed_list["total"] == 1
    assert removed_list["items"][0]["id"] == game_id
    assert env.client.get("/api/games?status=published", headers=h()).json()["total"] == 0
    assert len(env.usage.events) == 1


def test_remix_copies_public_game_without_usage_or_provider_call(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [spec_result("catcher", title="Samosas Catcher", input_tokens=100, output_tokens=50)]
    )
    connection_id = make_connection(env)
    source = generate(env, connection_id, template_hint="catcher").json()
    source_id = source["id"]
    source_slug = source["slug"]

    draft_remix = env.client.post(
        f"/api/share/games/{source_slug}/remix",
        headers=h("user-2", "Grace Hopper"),
    )
    assert draft_remix.status_code == 404
    assert (
        env.client.post("/api/share/games/no-such-game/remix", headers=h("user-2")).status_code
        == 404
    )

    assert env.client.post(f"/api/games/{source_id}/publish", headers=h()).status_code == 200
    factory_calls_before = len(env.factory.calls)
    events_before = len(env.usage.events)

    response = env.client.post(
        f"/api/share/games/{source_slug}/remix",
        headers=h("user-2", "Grace Hopper"),
    )

    assert response.status_code == 201, response.text
    remix = response.json()
    assert set(remix) == OWN_GAME_KEYS
    assert remix["id"] != source_id
    assert remix["slug"] != source_slug
    assert re.fullmatch(r"samosas-catcher-[0-9a-f]{8}", remix["slug"])
    assert remix["status"] == "draft"
    assert remix["title"] == source["title"]
    assert remix["tagline"] == source["tagline"]
    assert remix["template"] == source["template"]
    assert remix["spec"] == source["spec"]
    assert remix["prompt"] == f"Remix of {source['title']}"
    assert remix["prompt"] != source["prompt"]
    assert remix["creator_name"] == "Grace Hopper"
    assert remix["plays"] == 0
    assert remix["likes"] == 0
    assert remix["parent_game_id"] == source_id
    assert remix["parent_slug"] == source_slug
    assert remix["derivation"] == "remix"
    assert remix["published_at"] is None

    assert len(env.factory.calls) == factory_calls_before
    assert len(env.usage.events) == events_before
    summary_other = env.client.get("/api/usage/summary", headers=h("user-2")).json()
    assert summary_other["usage"]["daily_generations"] == 0
    assert summary_other["usage"]["monthly_tokens"] == 0

    mine = env.client.get("/api/games", headers=h("user-1")).json()
    assert mine["total"] == 1
    assert mine["items"][0]["id"] == source_id
    theirs = env.client.get("/api/games", headers=h("user-2")).json()
    assert theirs["total"] == 1
    assert theirs["items"][0]["id"] == remix["id"]

    assert env.client.get(f"/api/share/games/{remix['slug']}").status_code == 404
    published = env.client.post(
        f"/api/games/{remix['id']}/publish",
        headers=h("user-2"),
    )
    assert published.status_code == 200
    shared = env.client.get(f"/api/share/games/{remix['slug']}").json()
    assert shared["parent_slug"] == source_slug
    assert shared["derivation"] == "remix"
    assert shared["creator_name"] == "Grace Hopper"

    assert env.client.post(f"/api/games/{source_id}/unpublish", headers=h()).status_code == 200
    unlisted_source = env.client.get(f"/api/share/games/{source_slug}")
    assert unlisted_source.status_code == 200
    unlisted_remix = env.client.post(
        f"/api/share/games/{source_slug}/remix",
        headers=h("user-2", "Grace Hopper"),
    )
    assert unlisted_remix.status_code == 201
    assert unlisted_remix.json()["derivation"] == "remix"
    assert len(env.usage.events) == events_before

    assert env.client.delete(f"/api/games/{source_id}", headers=h()).status_code == 204
    assert (
        env.client.post(
            f"/api/share/games/{source_slug}/remix",
            headers=h("user-2", "Grace Hopper"),
        ).status_code
        == 404
    )
    assert env.client.get(f"/api/share/games/{source_slug}").status_code == 404
    assert len(env.games.rows) == 3


def test_generate_retries_slug_collision_and_reports_exhaustion(
    env: GameEnv,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    env.factory.provider = ScriptedGameProvider(
        [
            spec_result("catcher", title="Samosas Catcher"),
            spec_result("catcher", title="Samosas Catcher"),
            spec_result("catcher", title="Samosas Catcher"),
        ]
    )
    connection_id = make_connection(env)
    suffixes = iter(["deadbeef", "deadbeef", "cafebabe"])
    monkeypatch.setattr(games_module, "_random_suffix", lambda: next(suffixes))

    first = generate(env, connection_id)
    assert first.status_code == 201
    assert first.json()["slug"] == "samosas-catcher-deadbeef"

    second = generate(env, connection_id)
    assert second.status_code == 201
    assert second.json()["slug"] == "samosas-catcher-cafebabe"
    assert len(env.games.rows) == 2
    assert len(env.usage.events) == 2

    seed_game(
        env.games,
        "user-1",
        slug="samosas-catcher-11111111",
        title="Samosas Catcher",
    )
    exhausted_suffixes = iter(["11111111"] * 10)
    monkeypatch.setattr(games_module, "_random_suffix", lambda: next(exhausted_suffixes))
    third = generate(env, connection_id)
    assert third.status_code == 500
    assert third.json()["detail"] == "Could not allocate a unique share link. Try again."
    assert len(env.games.rows) == 3
    assert len(env.usage.events) == 3


def test_creator_name_is_normalized_and_falls_back(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [spec_result(title="One Game"), spec_result(title="Two Game")]
    )
    connection_id = make_connection(env)

    spaced = generate(env, connection_id, name="  Grace   Hopper  ")
    assert spaced.status_code == 201
    assert spaced.json()["creator_name"] == "Grace Hopper"

    blank = generate(env, connection_id, name="")
    assert blank.status_code == 201
    assert blank.json()["creator_name"] == "Arcade player"


def test_list_my_games_pagination_filters_and_isolation(env: GameEnv) -> None:
    base = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)
    removed_game = seed_game(
        env.games,
        "user-1",
        slug="game-four-00000004",
        title="Game Four",
        status="removed",
        created_at=base + timedelta(hours=3),
    )
    game_one = seed_game(
        env.games,
        "user-1",
        slug="game-one-00000001",
        title="Game One",
        created_at=base,
    )
    published_two = seed_game(
        env.games,
        "user-1",
        slug="game-two-00000002",
        title="Game Two",
        status="published",
        created_at=base + timedelta(hours=1),
    )
    unlisted_three = seed_game(
        env.games,
        "user-1",
        slug="game-three-00000003",
        title="Game Three",
        status="unlisted",
        created_at=base + timedelta(hours=2),
    )
    published_five = seed_game(
        env.games,
        "user-1",
        slug="game-five-00000005",
        title="Game Five",
        status="published",
        created_at=base + timedelta(hours=4),
    )
    seed_game(env.games, "user-2", slug="other-one-00000001", created_at=base)
    seed_game(env.games, "user-2", slug="other-two-00000002", created_at=base + timedelta(hours=1))

    default = env.client.get("/api/games", headers=h()).json()
    assert default["total"] == 4
    assert default["page"] == 1
    assert default["page_size"] == 12
    assert default["pages"] == 1
    assert [item["id"] for item in default["items"]] == [
        str(published_five.id),
        str(unlisted_three.id),
        str(published_two.id),
        str(game_one.id),
    ]
    assert set(default["items"][0]) == OWN_GAME_KEYS

    page_one = env.client.get("/api/games?page=1&page_size=2", headers=h()).json()
    assert page_one["total"] == 4
    assert page_one["pages"] == 2
    assert [item["id"] for item in page_one["items"]] == [
        str(published_five.id),
        str(unlisted_three.id),
    ]
    page_two = env.client.get("/api/games?page=2&page_size=2", headers=h()).json()
    assert [item["id"] for item in page_two["items"]] == [
        str(published_two.id),
        str(game_one.id),
    ]
    page_three = env.client.get("/api/games?page=3&page_size=2", headers=h()).json()
    assert page_three["items"] == []
    assert page_three["total"] == 4
    assert page_three["pages"] == 2

    published = env.client.get("/api/games?status=published", headers=h()).json()
    assert [item["id"] for item in published["items"]] == [
        str(published_five.id),
        str(published_two.id),
    ]
    draft = env.client.get("/api/games?status=draft", headers=h()).json()
    assert [item["id"] for item in draft["items"]] == [str(game_one.id)]
    unlisted = env.client.get("/api/games?status=unlisted", headers=h()).json()
    assert [item["id"] for item in unlisted["items"]] == [str(unlisted_three.id)]
    removed = env.client.get("/api/games?status=removed", headers=h()).json()
    assert [item["id"] for item in removed["items"]] == [str(removed_game.id)]

    theirs = env.client.get("/api/games", headers=h("user-2")).json()
    assert theirs["total"] == 2
    assert all(item["creator_name"] == "Ada Lovelace" for item in theirs["items"])
    empty = env.client.get("/api/games", headers=h("user-3")).json()
    assert empty == {"items": [], "total": 0, "page": 1, "page_size": 12, "pages": 0}

    for query in ["page=0", "page_size=0", "page_size=51", "status=bogus", "page=abc"]:
        response = env.client.get(f"/api/games?{query}", headers=h())
        assert response.status_code == 422, query


def test_usage_summary_reflects_generate_events_within_period(env: GameEnv) -> None:
    env.factory.provider = ScriptedGameProvider(
        [spec_result(title="Period Game", input_tokens=40, output_tokens=60)]
    )
    connection_id = make_connection(env)
    created = generate(env, connection_id)
    assert created.status_code == 201

    summary = env.client.get("/api/usage/summary", headers=h()).json()
    window = period_window()
    assert summary["usage"]["daily_generations"] == 1
    assert summary["usage"]["monthly_generations"] == 1
    assert summary["usage"]["monthly_tokens"] == 100
    assert summary["status"] == "ok"
    events = env.client.get("/api/usage/events", headers=h()).json()
    assert events["total"] == 1
    event = events["items"][0]
    assert event["connection_id"] == connection_id
    assert event["provider"] == "openai"
    assert event["model"] == "gpt-5.4-mini"
    assert event["status"] == "ok"
    assert event["total_tokens"] == 100
    assert event["estimated"] is False
    assert window.day_start is not None
