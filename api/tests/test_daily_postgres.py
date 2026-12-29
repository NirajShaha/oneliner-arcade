import asyncio
import os
from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update

from app.auth import get_current_user
from app.config import Settings
from app.daily_logic import theme_for_date, utc_today
from app.db import create_engine, create_session_factory
from app.main import create_app
from app.models import Connection, Game, UsageAlert, UsageEvent, UsageLimit
from tests.game_test_helpers import GameProviderFactory, ScriptedGameProvider, spec_result
from tests.test_games import _game_user, h

pytestmark = pytest.mark.skipif(
    os.getenv("RUN_DB_TESTS") != "1",
    reason="set RUN_DB_TESTS=1 and start PostgreSQL to run database tests",
)

API_KEY = "unit-test-" + "daily-abcd"


async def _cleanup(settings: Settings, user_ids: list[str]) -> None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            await session.execute(
                update(Game).where(Game.user_id.in_(user_ids)).values(parent_game_id=None)
            )
            # Submissions, votes and likes cascade from games.
            await session.execute(delete(Game).where(Game.user_id.in_(user_ids)))
            await session.execute(delete(UsageAlert).where(UsageAlert.user_id.in_(user_ids)))
            await session.execute(delete(UsageEvent).where(UsageEvent.user_id.in_(user_ids)))
            await session.execute(delete(UsageLimit).where(UsageLimit.user_id.in_(user_ids)))
            await session.execute(delete(Connection).where(Connection.user_id.in_(user_ids)))
            await session.commit()
    finally:
        await engine.dispose()


def _connect(client: TestClient, user_id: str, name: str) -> str:
    response = client.post(
        "/api/connections",
        json={
            "provider": "openai",
            "label": "Main",
            "model": "gpt-5.4-mini",
            "api_key": API_KEY,
        },
        headers=h(user_id, name),
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()
    return str(data["id"])


def _generate(
    client: TestClient,
    user_id: str,
    name: str,
    connection_id: str,
    prompt: str,
    template_hint: str,
) -> dict[str, Any]:
    response = client.post(
        "/api/games/generate",
        json={
            "connection_id": connection_id,
            "prompt": prompt,
            "template_hint": template_hint,
        },
        headers=h(user_id, name),
    )
    assert response.status_code == 201, response.text
    assert API_KEY not in response.text
    data: dict[str, Any] = response.json()
    return data


def test_daily_gallery_votes_leaderboard_likes_against_real_postgres() -> None:
    settings = Settings(_env_file=None)
    owner = f"pg-daily-owner-{uuid4()}"
    other = f"pg-daily-other-{uuid4()}"
    factory = GameProviderFactory(
        ScriptedGameProvider(
            [
                spec_result(
                    "catcher",
                    title="Samosas Catcher",
                    input_tokens=100,
                    output_tokens=50,
                ),
                spec_result("whack", title="Whack the Chai", input_tokens=20, output_tokens=10),
                spec_result("runner", title="Chai Runner", input_tokens=60, output_tokens=40),
            ]
        )
    )
    app = create_app(settings, provider_factory=factory)
    app.dependency_overrides[get_current_user] = _game_user
    today = utc_today()
    yesterday = today - timedelta(days=1)

    try:
        with TestClient(app) as client:
            owner_connection = _connect(client, owner, "Ada Lovelace")
            other_connection = _connect(client, other, "Grace Hopper")

            g1 = _generate(
                client,
                owner,
                "Ada Lovelace",
                owner_connection,
                "A cat catches falling samosas",
                "catcher",
            )
            draft_submit = client.post(
                f"/api/daily/{today}/submit",
                json={"game_id": g1["id"]},
                headers=h(owner, "Ada Lovelace"),
            )
            assert draft_submit.status_code == 409
            assert draft_submit.json()["detail"] == (
                "Publish the game before submitting it to the daily theme."
            )
            published_one = client.post(f"/api/games/{g1['id']}/publish", headers=h(owner))
            assert published_one.status_code == 200
            first_submit = client.post(
                f"/api/daily/{today}/submit",
                json={"game_id": g1["id"]},
                headers=h(owner, "Ada Lovelace"),
            )
            assert first_submit.status_code == 201, first_submit.text
            assert first_submit.json()["theme"] == theme_for_date(today).theme

            g2 = _generate(
                client,
                owner,
                "Ada Lovelace",
                owner_connection,
                "Whack the chai cups",
                "whack",
            )
            assert (
                client.post(f"/api/games/{g2['id']}/publish", headers=h(owner)).status_code == 200
            )
            duplicate = client.post(
                f"/api/daily/{today}/submit",
                json={"game_id": g2["id"]},
                headers=h(owner, "Ada Lovelace"),
            )
            assert duplicate.status_code == 409
            assert duplicate.json()["detail"] == (
                "You already submitted a game for this daily theme."
            )

            g3 = _generate(
                client,
                other,
                "Grace Hopper",
                other_connection,
                "Chai runs down the street",
                "runner",
            )
            assert (
                client.post(f"/api/games/{g3['id']}/publish", headers=h(other)).status_code == 200
            )
            second_submit = client.post(
                f"/api/daily/{today}/submit",
                json={"game_id": g3["id"]},
                headers=h(other, "Grace Hopper"),
            )
            assert second_submit.status_code == 201

            self_vote = client.post(
                f"/api/daily/{today}/games/{g3['id']}/vote",
                headers=h(other),
            )
            assert self_vote.status_code == 400
            assert self_vote.json()["detail"] == "You cannot vote for your own game."

            toggles = [
                client.post(
                    f"/api/daily/{today}/games/{g1['id']}/vote",
                    headers=h(other),
                ).json()
                for _ in range(3)
            ]
            assert [(item["voted"], item["votes"]) for item in toggles] == [
                (True, 1),
                (False, 0),
                (True, 1),
            ]
            owner_vote = client.post(
                f"/api/daily/{today}/games/{g3['id']}/vote",
                headers=h(owner),
            )
            assert owner_vote.status_code == 200
            assert owner_vote.json()["votes"] == 1

            board = client.get("/api/daily").json()
            assert board["date"] == today.isoformat()
            assert board["theme"] == theme_for_date(today).theme
            assert board["voting_open"] is True
            assert board["total"] == 2
            assert [entry["rank"] for entry in board["entries"]] == [1, 2]
            assert {entry["game"]["slug"] for entry in board["entries"]} == {
                g1["slug"],
                g3["slug"],
            }
            assert all(entry["votes"] == 1 for entry in board["entries"])
            assert all(
                "prompt" not in entry["game"] and "id" not in entry["game"]
                for entry in board["entries"]
            )
            daily_page = client.get("/api/daily?limit=1&offset=1").json()
            assert daily_page["total"] == 2
            assert len(daily_page["entries"]) == 1
            assert daily_page["entries"][0]["rank"] == 2
            assert daily_page["entries"][0]["votes"] == 1

            closed_vote = client.post(
                f"/api/daily/{yesterday}/games/{g1['id']}/vote",
                headers=h(other),
            )
            assert closed_vote.status_code == 409
            assert closed_vote.json()["detail"] == "Voting is closed for this daily theme."
            past_board = client.get(f"/api/daily/{yesterday}").json()
            assert past_board["voting_open"] is False
            assert past_board["total"] == 0

            newest = client.get("/api/gallery").json()
            assert newest["total"] == 3
            assert newest["pages"] == 1
            assert [item["slug"] for item in newest["items"]] == [
                g3["slug"],
                g2["slug"],
                g1["slug"],
            ]
            gallery_page = client.get("/api/gallery?page=1&page_size=2").json()
            assert gallery_page["pages"] == 2
            assert len(gallery_page["items"]) == 2
            gallery_page_two = client.get("/api/gallery?page=2&page_size=2").json()
            assert len(gallery_page_two["items"]) == 1
            assert [
                item["slug"] for item in client.get("/api/gallery?template=catcher").json()["items"]
            ] == [g1["slug"]]
            assert [
                item["slug"] for item in client.get("/api/gallery?template=whack").json()["items"]
            ] == [g2["slug"]]
            assert [
                item["slug"] for item in client.get("/api/gallery?template=runner").json()["items"]
            ] == [g3["slug"]]
            chai_search = client.get("/api/gallery?q=chai").json()
            assert chai_search["q"] == "chai"
            assert [item["slug"] for item in chai_search["items"]] == [
                g3["slug"],
                g2["slug"],
            ]
            assert client.get("/api/gallery?q=tiny").json()["total"] == 3
            assert [
                item["slug"] for item in client.get("/api/gallery?q=samosas").json()["items"]
            ] == [g1["slug"]]
            assert client.get("/api/gallery?q=%25").json()["total"] == 0
            assert client.get("/api/gallery?q=_").json()["total"] == 0
            combo = client.get("/api/gallery?template=whack&q=chai").json()
            assert [item["slug"] for item in combo["items"]] == [g2["slug"]]

            last_play: dict[str, Any] | None = None
            for _ in range(2):
                play_response = client.post(f"/api/share/games/{g1['slug']}/play")
                assert play_response.status_code == 200
                last_play = play_response.json()
            assert last_play is not None
            assert last_play["plays"] == 2
            assert client.post(f"/api/share/games/{g3['slug']}/play").json()["plays"] == 1

            like_other = client.post(
                f"/api/share/games/{g1['slug']}/like",
                headers=h(other),
            )
            assert like_other.status_code == 200
            assert like_other.json() == {"slug": g1["slug"], "liked": True, "likes": 1}
            like_owner = client.post(f"/api/share/games/{g1['slug']}/like", headers=h(owner))
            assert like_owner.json()["likes"] == 2
            unlike_owner = client.post(f"/api/share/games/{g1['slug']}/like", headers=h(owner))
            assert unlike_owner.json() == {"slug": g1["slug"], "liked": False, "likes": 1}
            assert (
                client.post(f"/api/share/games/{g3['slug']}/like", headers=h(other)).json()["likes"]
                == 1
            )
            assert (
                client.post(f"/api/share/games/{g3['slug']}/like", headers=h(other)).json()["likes"]
                == 0
            )
            assert (
                client.post(f"/api/share/games/{g3['slug']}/like", headers=h(other)).json()["likes"]
                == 1
            )
            assert (
                client.post("/api/share/games/missing-slug/like", headers=h(other)).status_code
                == 404
            )

            top_gallery = client.get("/api/gallery?sort=top").json()
            assert [item["slug"] for item in top_gallery["items"]] == [
                g1["slug"],
                g3["slug"],
                g2["slug"],
            ]
            assert client.get("/api/gallery?sort=plays").json()["items"][0]["slug"] == g1["slug"]
            shared = client.get(f"/api/share/games/{g1['slug']}").json()
            assert shared["likes"] == 1
            assert shared["plays"] == 2

            leaderboard = client.get("/api/leaderboard").json()
            assert leaderboard["total"] == 3
            assert [item["rank"] for item in leaderboard["items"]] == [1, 2, 3]
            assert [item["game"]["slug"] for item in leaderboard["items"]] == [
                g1["slug"],
                g3["slug"],
                g2["slug"],
            ]
            leaderboard_page = client.get("/api/leaderboard?page=2&page_size=2").json()
            assert leaderboard_page["total"] == 3
            assert leaderboard_page["pages"] == 2
            assert [item["rank"] for item in leaderboard_page["items"]] == [3]
            assert [item["game"]["slug"] for item in leaderboard_page["items"]] == [g2["slug"]]

            slug_off = client.post(
                f"/api/daily/{today}/games/by-slug/{g1['slug']}/vote",
                headers=h(other),
            )
            assert slug_off.status_code == 200
            assert slug_off.json() == {
                "theme_date": today.isoformat(),
                "slug": g1["slug"],
                "voted": False,
                "votes": 0,
            }
            slug_on = client.post(
                f"/api/daily/{today}/games/by-slug/{g1['slug']}/vote",
                headers=h(other),
            )
            assert slug_on.status_code == 200
            assert slug_on.json() == {
                "theme_date": today.isoformat(),
                "slug": g1["slug"],
                "voted": True,
                "votes": 1,
            }
            assert (
                client.post(
                    f"/api/daily/{today}/games/by-slug/{g3['slug']}/vote",
                    headers=h(other),
                ).status_code
                == 400
            )

            assert (
                client.post(f"/api/games/{g1['id']}/unpublish", headers=h(owner)).status_code == 200
            )
            hidden_board = client.get("/api/daily").json()
            assert hidden_board["total"] == 1
            assert [entry["game"]["slug"] for entry in hidden_board["entries"]] == [g3["slug"]]
            hidden_vote = client.post(
                f"/api/daily/{today}/games/{g1['id']}/vote",
                headers=h(other),
            )
            assert hidden_vote.status_code == 404
            assert client.get("/api/gallery").json()["total"] == 2

            assert (
                client.post(f"/api/games/{g1['id']}/publish", headers=h(owner)).status_code == 200
            )
            restored_board = client.get("/api/daily").json()
            assert restored_board["total"] == 2
            restored_votes = {
                entry["game"]["slug"]: entry["votes"] for entry in restored_board["entries"]
            }
            assert restored_votes == {g1["slug"]: 1, g3["slug"]: 1}
            assert client.get("/api/gallery").json()["total"] == 3

            owner_summary = client.get("/api/usage/summary", headers=h(owner)).json()
            assert owner_summary["usage"]["daily_generations"] == 2
            assert owner_summary["usage"]["monthly_tokens"] == 180
            other_summary = client.get("/api/usage/summary", headers=h(other)).json()
            assert other_summary["usage"]["daily_generations"] == 1
            assert other_summary["usage"]["monthly_tokens"] == 100
    finally:
        asyncio.run(_cleanup(settings, [owner, other]))
