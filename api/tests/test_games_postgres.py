import asyncio
import os
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update

from app.auth import get_current_user
from app.config import Settings
from app.db import create_engine, create_session_factory
from app.game_store import GameSlugConflict, SqlGameStore
from app.main import create_app
from app.models import Connection, Game, UsageAlert, UsageEvent, UsageLimit
from tests.game_helpers import base_payload
from tests.game_test_helpers import GameProviderFactory, ScriptedGameProvider, spec_result
from tests.test_games import _game_user, h

pytestmark = pytest.mark.skipif(
    os.getenv("RUN_DB_TESTS") != "1",
    reason="set RUN_DB_TESTS=1 and start PostgreSQL to run database tests",
)

API_KEY = "unit-test-" + "games-abcd"


async def _cleanup(settings: Settings, user_ids: list[str]) -> None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            await session.execute(
                update(Game).where(Game.user_id.in_(user_ids)).values(parent_game_id=None)
            )
            await session.execute(delete(Game).where(Game.user_id.in_(user_ids)))
            await session.execute(delete(UsageAlert).where(UsageAlert.user_id.in_(user_ids)))
            await session.execute(delete(UsageEvent).where(UsageEvent.user_id.in_(user_ids)))
            await session.execute(delete(UsageLimit).where(UsageLimit.user_id.in_(user_ids)))
            await session.execute(delete(Connection).where(Connection.user_id.in_(user_ids)))
            await session.commit()
    finally:
        await engine.dispose()


async def _read_game(settings: Settings, game_id: UUID) -> Game | None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            result = await session.execute(select(Game).where(Game.id == game_id))
            return result.scalar_one_or_none()
    finally:
        await engine.dispose()


async def _add_game(settings: Settings, game: Game) -> Game:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            return await SqlGameStore(session).add(game)
    finally:
        await engine.dispose()


async def _delete_game_row(settings: Settings, game_id: UUID) -> None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            await session.execute(delete(Game).where(Game.id == game_id))
            await session.commit()
    finally:
        await engine.dispose()


def _new_game(user_id: str, slug: str, *, parent: Game | None = None) -> Game:
    now = datetime.now(UTC)
    return Game(
        id=uuid4(),
        slug=slug,
        user_id=user_id,
        creator_name="Ada Lovelace",
        title="Test Game",
        prompt="A cat catches falling samosas",
        template="catcher",
        spec=base_payload("catcher"),
        status="draft",
        plays=0,
        likes=0,
        parent_game_id=parent.id if parent is not None else None,
        parent_slug=parent.slug if parent is not None else None,
        derivation="remix" if parent is not None else None,
        created_at=now,
        updated_at=now,
        published_at=None,
    )


def test_games_full_flow_against_real_postgres() -> None:
    settings = Settings(_env_file=None)
    owner = f"pg-games-owner-{uuid4()}"
    other = f"pg-games-other-{uuid4()}"
    factory = GameProviderFactory(
        ScriptedGameProvider(
            [
                spec_result(
                    "catcher",
                    title="Samosas Catcher",
                    input_tokens=120,
                    output_tokens=80,
                ),
                spec_result(
                    "catcher",
                    title="Chai Catcher",
                    input_tokens=60,
                    output_tokens=40,
                ),
            ]
        )
    )
    app = create_app(settings, provider_factory=factory)
    app.dependency_overrides[get_current_user] = _game_user

    try:
        with TestClient(app) as client:
            connection_response = client.post(
                "/api/connections",
                json={
                    "provider": "openai",
                    "label": "Main",
                    "model": "gpt-5.4-mini",
                    "api_key": API_KEY,
                },
                headers=h(owner),
            )
            assert connection_response.status_code == 201, connection_response.text
            connection_id = connection_response.json()["id"]
            assert API_KEY not in connection_response.text

            generated = client.post(
                "/api/games/generate",
                json={
                    "connection_id": connection_id,
                    "prompt": "A cat catches falling samosas",
                    "template_hint": "catcher",
                },
                headers=h(owner, "Ada Lovelace"),
            )
            assert generated.status_code == 201, generated.text
            created = generated.json()
            game_id = created["id"]
            slug = created["slug"]
            assert created["status"] == "draft"
            assert created["title"] == "Samosas Catcher"
            assert created["template"] == "catcher"
            assert created["creator_name"] == "Ada Lovelace"
            assert created["spec"]["template"] == "catcher"
            assert created["parent_game_id"] is None
            assert API_KEY not in generated.text

            row = asyncio.run(_read_game(settings, UUID(game_id)))
            assert row is not None
            assert row.slug == slug
            assert row.user_id == owner
            assert row.status == "draft"
            assert row.plays == 0
            assert row.spec["title"] == "Samosas Catcher"
            assert row.spec["template"] == "catcher"
            assert row.prompt == "A cat catches falling samosas"

            assert client.get(f"/api/share/games/{slug}").status_code == 404
            assert client.post(f"/api/share/games/{slug}/play").status_code == 404

            published = client.post(f"/api/games/{game_id}/publish", headers=h(owner))
            assert published.status_code == 200
            assert published.json()["status"] == "published"
            assert published.json()["published_at"] is not None

            shared = client.get(f"/api/share/games/{slug}")
            assert shared.status_code == 200
            public = shared.json()
            assert public["slug"] == slug
            assert public["title"] == "Samosas Catcher"
            assert public["creator_name"] == "Ada Lovelace"
            assert public["spec"] == created["spec"]
            assert public["plays"] == 0
            assert "prompt" not in public and "user_id" not in public

            first_play = client.post(f"/api/share/games/{slug}/play")
            second_play = client.post(f"/api/share/games/{slug}/play")
            assert first_play.status_code == 200
            assert first_play.json()["plays"] == 1
            assert second_play.json()["plays"] == 2
            assert client.get(f"/api/share/games/{slug}").json()["plays"] == 2

            tweaked = client.post(
                f"/api/games/{game_id}/tweak",
                json={
                    "connection_id": connection_id,
                    "tweak": "Make it rain chai cups",
                },
                headers=h(owner, "Ada Lovelace"),
            )
            assert tweaked.status_code == 201, tweaked.text
            child = tweaked.json()
            assert child["id"] != game_id
            assert child["slug"] != slug
            assert child["title"] == "Chai Catcher"
            assert child["parent_game_id"] == game_id
            assert child["parent_slug"] == slug
            assert child["derivation"] == "tweak"
            assert child["status"] == "draft"
            child_row = asyncio.run(_read_game(settings, UUID(child["id"])))
            assert child_row is not None
            assert child_row.parent_game_id == UUID(game_id)
            assert child_row.parent_slug == slug
            assert child_row.derivation == "tweak"
            assert [call.api_key for call in factory.calls] == [API_KEY, API_KEY]

            owner_summary = client.get("/api/usage/summary", headers=h(owner)).json()
            assert owner_summary["usage"]["daily_generations"] == 2
            assert owner_summary["usage"]["monthly_generations"] == 2
            assert owner_summary["usage"]["monthly_input_tokens"] == 180
            assert owner_summary["usage"]["monthly_output_tokens"] == 120
            assert owner_summary["usage"]["monthly_tokens"] == 300

            remixed = client.post(
                f"/api/share/games/{slug}/remix",
                headers=h(other, "Grace Hopper"),
            )
            assert remixed.status_code == 201, remixed.text
            remix = remixed.json()
            assert remix["id"] != game_id
            assert remix["slug"] != slug
            assert remix["status"] == "draft"
            assert remix["creator_name"] == "Grace Hopper"
            assert remix["parent_game_id"] == game_id
            assert remix["parent_slug"] == slug
            assert remix["derivation"] == "remix"
            assert remix["spec"] == created["spec"]
            assert remix["prompt"] == f"Remix of {created['title']}"
            assert remix["prompt"] != created["prompt"]
            assert len(factory.calls) == 2
            other_summary = client.get("/api/usage/summary", headers=h(other)).json()
            assert other_summary["usage"]["daily_generations"] == 0
            assert other_summary["usage"]["monthly_tokens"] == 0

            remix_published = client.post(
                f"/api/games/{remix['id']}/publish",
                headers=h(other, "Grace Hopper"),
            )
            assert remix_published.status_code == 200
            remix_shared = client.get(f"/api/share/games/{remix['slug']}")
            assert remix_shared.status_code == 200
            assert remix_shared.json()["parent_slug"] == slug
            assert remix_shared.json()["derivation"] == "remix"
            assert remix_shared.json()["creator_name"] == "Grace Hopper"

            owner_list = client.get("/api/games", headers=h(owner)).json()
            assert owner_list["total"] == 2
            assert {item["id"] for item in owner_list["items"]} == {game_id, child["id"]}
            other_list = client.get("/api/games", headers=h(other)).json()
            assert other_list["total"] == 1
            assert other_list["items"][0]["id"] == remix["id"]

            owner_events = client.get("/api/usage/events", headers=h(owner)).json()
            assert owner_events["total"] == 2
            assert all(event["status"] == "ok" for event in owner_events["items"])
            assert all(event["connection_id"] == connection_id for event in owner_events["items"])

            removed = client.delete(f"/api/games/{game_id}", headers=h(owner))
            assert removed.status_code == 204
            assert client.get(f"/api/share/games/{slug}").status_code == 404
            remaining = client.get("/api/games", headers=h(owner)).json()
            assert remaining["total"] == 1
            assert remaining["items"][0]["id"] == child["id"]
            removed_only = client.get("/api/games?status=removed", headers=h(owner)).json()
            assert removed_only["total"] == 1
            assert removed_only["items"][0]["id"] == game_id
            assert client.get("/api/games?status=published", headers=h(owner)).json()["total"] == 0
    finally:
        asyncio.run(_cleanup(settings, [owner, other]))


def test_game_slug_unique_and_parent_fk_against_real_postgres() -> None:
    settings = Settings(_env_file=None)
    user_id = f"pg-games-fk-{uuid4()}"
    try:
        parent = asyncio.run(_add_game(settings, _new_game(user_id, "dupe-slug-aaaaaaaa")))
        assert parent.slug == "dupe-slug-aaaaaaaa"

        with pytest.raises(GameSlugConflict):
            asyncio.run(_add_game(settings, _new_game(user_id, "dupe-slug-aaaaaaaa")))

        child = asyncio.run(
            _add_game(
                settings,
                _new_game(user_id, "child-slug-bbbbbbbb", parent=parent),
            )
        )
        child_row = asyncio.run(_read_game(settings, child.id))
        assert child_row is not None
        assert child_row.parent_game_id == parent.id
        assert child_row.parent_slug == parent.slug

        asyncio.run(_delete_game_row(settings, parent.id))
        after_parent_delete = asyncio.run(_read_game(settings, child.id))
        assert after_parent_delete is not None
        assert after_parent_delete.parent_game_id is None
        assert after_parent_delete.parent_slug == "dupe-slug-aaaaaaaa"
    finally:
        asyncio.run(_cleanup(settings, [user_id]))
