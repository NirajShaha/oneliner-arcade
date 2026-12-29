import asyncio
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app.auth import CurrentUser, get_current_user
from app.crypto import ConnectionCipher
from app.daily_logic import DAILY_THEME_POOL, theme_for_date, utc_today
from app.deps import (
    get_connection_store,
    get_game_store,
    get_social_store,
    get_usage_store,
)
from app.game_spec import GameTemplate
from app.main import create_app
from app.models import Game
from tests.game_test_helpers import (
    FakeGameStore,
    GameProviderFactory,
    ScriptedGameProvider,
    clone_game,
    seed_game,
    spec_result,
)
from tests.social_helpers import FakeSocialStore, seed_submission, seed_votes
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


def _game_user(request: Request) -> CurrentUser:
    return CurrentUser(
        id=request.headers.get("x-test-user", "user-1"),
        email="player@example.com",
        name=request.headers.get("x-test-name", "Ada Lovelace"),
    )


def h(user_id: str = "user-1", name: str = "Ada Lovelace") -> dict[str, str]:
    return {"x-test-user": user_id, "x-test-name": name}


@dataclass
class DailyEnv:
    app: FastAPI
    client: TestClient
    games: FakeGameStore
    social: FakeSocialStore
    connections: FakeConnectionStore
    usage: FakeUsageStore
    factory: GameProviderFactory


@pytest.fixture
def env() -> Iterator[DailyEnv]:
    games = FakeGameStore()
    social = FakeSocialStore(games)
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
    app.dependency_overrides[get_social_store] = lambda: social
    app.dependency_overrides[get_connection_store] = lambda: connections
    app.dependency_overrides[get_usage_store] = lambda: usage
    with TestClient(app) as client:
        yield DailyEnv(
            app=app,
            client=client,
            games=games,
            social=social,
            connections=connections,
            usage=usage,
            factory=factory,
        )


def seed_card(
    env: DailyEnv,
    *,
    user_id: str = "user-1",
    slug: str,
    title: str,
    template: GameTemplate = "catcher",
    status: str = "published",
    creator_name: str = "Ada Lovelace",
    likes: int = 0,
    plays: int = 0,
    at: datetime | None = None,
    tagline: str | None = None,
) -> Game:
    timestamp = at or datetime.now(UTC)
    row = seed_game(
        env.games,
        user_id,
        slug=slug,
        template=template,
        title=title,
        prompt="A tiny test game",
        status=status,
        created_at=timestamp,
        creator_name=creator_name,
        spec_overrides={"tagline": tagline} if tagline is not None else None,
    )
    stored = env.games.rows[row.id]
    stored.likes = likes
    stored.plays = plays
    stored.published_at = timestamp if status == "published" else None
    return clone_game(stored)


def submit(
    env: DailyEnv,
    game_id: UUID | str,
    user_id: str = "user-1",
    theme_date: date | None = None,
) -> Any:
    day = theme_date or utc_today()
    return env.client.post(
        f"/api/daily/{day}/submit",
        json={"game_id": str(game_id)},
        headers=h(user_id),
    )


def vote(
    env: DailyEnv,
    game_id: UUID | str,
    user_id: str,
    theme_date: date | None = None,
) -> Any:
    day = theme_date or utc_today()
    return env.client.post(
        f"/api/daily/{day}/games/{game_id}/vote",
        headers=h(user_id),
    )


def vote_by_slug(
    env: DailyEnv,
    slug: str,
    user_id: str,
    theme_date: date | None = None,
) -> Any:
    day = theme_date or utc_today()
    return env.client.post(
        f"/api/daily/{day}/games/by-slug/{slug}/vote",
        headers=h(user_id),
    )


def like(env: DailyEnv, slug: str, user_id: str = "user-1") -> Any:
    return env.client.post(f"/api/share/games/{slug}/like", headers=h(user_id))


def daily(env: DailyEnv, query: str = "") -> dict[str, Any]:
    response = env.client.get(f"/api/daily{query}")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def daily_at(env: DailyEnv, day: date, query: str = "") -> dict[str, Any]:
    response = env.client.get(f"/api/daily/{day}{query}")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def gallery(env: DailyEnv, query: str = "") -> dict[str, Any]:
    response = env.client.get(f"/api/gallery{query}")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def leaderboard(env: DailyEnv, query: str = "") -> dict[str, Any]:
    response = env.client.get(f"/api/leaderboard{query}")
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def test_daily_theme_pool_and_utc_today_rules() -> None:
    assert len(DAILY_THEME_POOL) == 10
    for seed in DAILY_THEME_POOL:
        assert 3 <= len(seed.theme) <= 80
        assert 3 <= len(seed.description) <= 240

    day = date(2026, 12, 29)
    assert theme_for_date(day) == DAILY_THEME_POOL[day.toordinal() % len(DAILY_THEME_POOL)]
    assert theme_for_date(day) == theme_for_date(day)
    consecutive = {
        theme_for_date(day + timedelta(days=offset)) for offset in range(len(DAILY_THEME_POOL))
    }
    assert len(consecutive) == len(DAILY_THEME_POOL)

    assert utc_today(datetime(2026, 12, 29, 23, 59, tzinfo=UTC)) == date(2026, 12, 29)
    assert utc_today(datetime(2026, 12, 30, 0, 0, tzinfo=UTC)) == date(2026, 12, 30)
    india = timezone(timedelta(hours=5, minutes=30))
    # 03:00 IST on 30 Dec is still 21:30 UTC on 29 Dec.
    assert utc_today(datetime(2026, 12, 30, 3, 0, tzinfo=india)) == date(2026, 12, 29)
    assert utc_today(datetime(2026, 12, 30, 5, 30)) == date(2026, 12, 30)
    assert utc_today() == datetime.now(UTC).date()


def test_public_reads_need_no_auth_but_actions_do() -> None:
    games = FakeGameStore()
    social = FakeSocialStore(games)
    app = create_app(
        TEST_SETTINGS,
        connection_cipher=ConnectionCipher(CIPHER_KEY),
        provider_factory=GameProviderFactory(),
    )
    app.dependency_overrides[get_game_store] = lambda: games
    app.dependency_overrides[get_social_store] = lambda: social
    today = utc_today()
    with TestClient(app) as client:
        assert client.get("/api/daily").status_code == 200
        assert client.get(f"/api/daily/{today}").status_code == 200
        assert client.get("/api/gallery").status_code == 200
        assert client.get("/api/leaderboard").status_code == 200

        requests: list[tuple[str, dict[str, Any] | None]] = [
            (f"/api/daily/{today}/submit", {"game_id": str(uuid4())}),
            (f"/api/daily/{today}/games/{uuid4()}/vote", None),
            (f"/api/daily/{today}/games/by-slug/any-slug/vote", None),
            ("/api/share/games/any-slug/like", None),
        ]
        for path, body in requests:
            response = client.post(path, json=body)
            assert response.status_code == 401, path
            assert response.headers["www-authenticate"] == "Bearer"


def test_daily_theme_resolution_today_past_future_and_invalid(env: DailyEnv) -> None:
    today = utc_today()
    seed = theme_for_date(today)

    response = env.client.get("/api/daily")
    assert response.status_code == 200
    data = response.json()
    assert data["date"] == today.isoformat()
    assert data["theme"] == seed.theme
    assert data["description"] == seed.description
    assert data["active"] is True
    assert data["voting_open"] is True
    assert data["entries"] == []
    assert data["total"] == 0
    assert data["limit"] == 50
    assert data["offset"] == 0

    by_date = env.client.get(f"/api/daily/{today}")
    assert by_date.status_code == 200
    assert by_date.json() == data

    past = today - timedelta(days=1)
    past_data = env.client.get(f"/api/daily/{past}").json()
    assert past_data["date"] == past.isoformat()
    assert past_data["theme"] == theme_for_date(past).theme
    assert past_data["description"] == theme_for_date(past).description
    assert past_data["active"] is True
    assert past_data["voting_open"] is False
    assert past_data["entries"] == []
    assert past_data["total"] == 0
    assert past not in env.social.themes

    future = today + timedelta(days=1)
    future_response = env.client.get(f"/api/daily/{future}")
    assert future_response.status_code == 404
    assert future_response.json()["detail"] == "Daily theme not found."
    assert future not in env.social.themes

    assert env.client.get("/api/daily/not-a-date").status_code == 422
    for query in ["limit=0", "limit=101", "offset=-1", "limit=abc"]:
        assert env.client.get(f"/api/daily?{query}").status_code == 422, query
    limited = env.client.get("/api/daily?limit=10&offset=5").json()
    assert limited["limit"] == 10
    assert limited["offset"] == 5


def test_submit_requires_owned_published_game_and_once_per_day(env: DailyEnv) -> None:
    today = utc_today()
    draft = seed_card(env, slug="draft-game-aaaaaaaa", title="Draft Game", status="draft")
    unlisted = seed_card(
        env, slug="unlisted-game-bbbbbbbb", title="Unlisted Game", status="unlisted"
    )
    removed = seed_card(env, slug="removed-game-cccccccc", title="Removed Game", status="removed")
    foreign = seed_card(env, user_id="user-2", slug="foreign-game-dddddddd", title="Foreign Game")
    mine = seed_card(env, slug="mine-one-eeeeeeee", title="Mine One")
    mine_second = seed_card(env, slug="mine-two-ffffffff", title="Mine Two")
    other = seed_card(env, user_id="user-2", slug="other-one-11111111", title="Other One")

    for blocked in (draft, unlisted, removed):
        response = submit(env, blocked.id)
        assert response.status_code == 409
        assert response.json()["detail"] == (
            "Publish the game before submitting it to the daily theme."
        )

    foreign_response = submit(env, foreign.id)
    assert foreign_response.status_code == 404
    assert foreign_response.json()["detail"] == "Game not found."
    assert submit(env, uuid4()).status_code == 404

    assert env.client.post(f"/api/daily/{today}/submit", json={}, headers=h()).status_code == 422
    assert (
        env.client.post(
            f"/api/daily/{today}/submit",
            json={"game_id": str(mine.id), "extra": 1},
            headers=h(),
        ).status_code
        == 422
    )
    assert (
        env.client.post(
            f"/api/daily/{today}/submit",
            json={"game_id": "not-a-uuid"},
            headers=h(),
        ).status_code
        == 422
    )

    for day in (today - timedelta(days=1), today + timedelta(days=1)):
        closed = submit(env, mine.id, theme_date=day)
        assert closed.status_code == 409
        assert closed.json()["detail"] == "Submissions are closed for this daily theme."

    created = submit(env, mine.id)
    assert created.status_code == 201
    body = created.json()
    assert set(body) == {"theme_date", "theme", "game_id", "created_at"}
    assert body["theme_date"] == today.isoformat()
    assert body["theme"] == theme_for_date(today).theme
    assert body["game_id"] == str(mine.id)
    assert body["created_at"]

    for second_try in (mine, mine_second):
        duplicate = submit(env, second_try.id)
        assert duplicate.status_code == 409
        assert duplicate.json()["detail"] == "You already submitted a game for this daily theme."

    assert submit(env, other.id, user_id="user-2").status_code == 201
    assert submit(env, mine.id, user_id="user-2").status_code == 404
    assert len(env.social.submissions) == 2

    board = daily(env)
    assert board["total"] == 2
    entries = board["entries"]
    assert [entry["rank"] for entry in entries] == [1, 2]
    assert all(entry["votes"] == 0 for entry in entries)
    assert {entry["game"]["slug"] for entry in entries} == {mine.slug, other.slug}
    for entry in entries:
        assert set(entry) == {"rank", "votes", "submitted_at", "game"}
        assert set(entry["game"]) == PUBLIC_GAME_KEYS
        assert "prompt" not in entry["game"]
        assert "id" not in entry["game"]
        assert "user_id" not in entry["game"]
        assert entry["game"]["spec"]["template"] == "catcher"


def test_daily_entry_hidden_when_unpublished_or_removed_then_returns_on_republish(
    env: DailyEnv,
) -> None:
    mine = seed_card(env, user_id="user-1", slug="mine-hidden-aaaaaaaa", title="Mine Hidden")
    theirs = seed_card(env, user_id="user-2", slug="theirs-hidden-bbbbbbbb", title="Theirs Hidden")
    assert submit(env, mine.id, "user-1").status_code == 201
    assert submit(env, theirs.id, "user-2").status_code == 201
    assert vote(env, mine.id, "user-3").json()["votes"] == 1
    assert vote(env, theirs.id, "user-3").json()["votes"] == 1
    assert daily(env)["total"] == 2

    unpublish = env.client.post(f"/api/games/{mine.id}/unpublish", headers=h("user-1"))
    assert unpublish.status_code == 200
    board = daily(env)
    assert board["total"] == 1
    assert [entry["game"]["slug"] for entry in board["entries"]] == [theirs.slug]
    assert board["entries"][0]["votes"] == 1
    hidden_vote = vote(env, mine.id, "user-3")
    assert hidden_vote.status_code == 404
    assert hidden_vote.json()["detail"] == "Submitted game not found for this daily theme."

    republish = env.client.post(f"/api/games/{mine.id}/publish", headers=h("user-1"))
    assert republish.status_code == 200
    board_back = daily(env)
    assert board_back["total"] == 2
    mine_entry = next(
        entry for entry in board_back["entries"] if entry["game"]["slug"] == mine.slug
    )
    assert mine_entry["votes"] == 1

    deleted = env.client.delete(f"/api/games/{mine.id}", headers=h("user-1"))
    assert deleted.status_code == 204
    board_after_delete = daily(env)
    assert board_after_delete["total"] == 1
    assert [entry["game"]["slug"] for entry in board_after_delete["entries"]] == [theirs.slug]
    assert env.client.post(f"/api/games/{mine.id}/publish", headers=h("user-1")).status_code == 409
    assert daily(env)["total"] == 1
    assert len(env.social.submissions) == 2


def test_vote_toggle_rules_and_multiple_voters(env: DailyEnv) -> None:
    today = utc_today()
    game1 = seed_card(env, user_id="user-1", slug="vote-game-one-aaaaaaaa", title="Vote Game One")
    game2 = seed_card(env, user_id="user-2", slug="vote-game-two-bbbbbbbb", title="Vote Game Two")
    extra = seed_card(env, user_id="user-1", slug="vote-game-extra-cccccccc", title="Vote Extra")
    draft = seed_card(
        env,
        user_id="user-1",
        slug="vote-game-draft-dddddddd",
        title="Vote Draft",
        status="draft",
    )
    assert submit(env, game1.id, "user-1").status_code == 201
    assert submit(env, game2.id, "user-2").status_code == 201

    own = vote(env, game1.id, "user-1")
    assert own.status_code == 400
    assert own.json()["detail"] == "You cannot vote for your own game."
    for game_id in (extra.id, draft.id, uuid4()):
        missing = vote(env, game_id, "user-3")
        assert missing.status_code == 404
        assert missing.json()["detail"] == "Submitted game not found for this daily theme."

    first = vote(env, game1.id, "user-3")
    assert first.status_code == 200
    assert first.json() == {
        "theme_date": today.isoformat(),
        "game_id": str(game1.id),
        "voted": True,
        "votes": 1,
    }
    off = vote(env, game1.id, "user-3")
    assert off.status_code == 200
    assert off.json() == {
        "theme_date": today.isoformat(),
        "game_id": str(game1.id),
        "voted": False,
        "votes": 0,
    }
    third = vote(env, game1.id, "user-3")
    assert third.json()["voted"] is True
    assert third.json()["votes"] == 1

    second_voter = vote(env, game1.id, "user-2")
    assert second_voter.json()["voted"] is True
    assert second_voter.json()["votes"] == 2
    assert vote(env, game2.id, "user-1").json()["votes"] == 1
    assert vote(env, game2.id, "user-3").json()["votes"] == 2

    board = daily(env)
    votes_by_slug = {entry["game"]["slug"]: entry["votes"] for entry in board["entries"]}
    assert votes_by_slug == {game1.slug: 2, game2.slug: 2}

    assert vote(env, game1.id, "user-2").json()["votes"] == 1
    board_after = daily(env)
    votes_after = {entry["game"]["slug"]: entry["votes"] for entry in board_after["entries"]}
    assert votes_after == {game1.slug: 1, game2.slug: 2}

    assert (
        env.client.post(
            f"/api/daily/not-a-date/games/{game1.id}/vote",
            headers=h("user-3"),
        ).status_code
        == 422
    )
    assert (
        env.client.post(
            f"/api/daily/{today}/games/not-a-uuid/vote",
            headers=h("user-3"),
        ).status_code
        == 422
    )


def test_vote_by_slug_toggles_and_enforces_the_same_rules(env: DailyEnv) -> None:
    today = utc_today()
    game1 = seed_card(env, user_id="user-1", slug="slug-vote-one-aaaaaaaa", title="Slug Vote One")
    game2 = seed_card(env, user_id="user-2", slug="slug-vote-two-bbbbbbbb", title="Slug Vote Two")
    draft = seed_card(
        env,
        user_id="user-1",
        slug="slug-vote-draft-cccccccc",
        title="Slug Vote Draft",
        status="draft",
    )
    assert submit(env, game1.id, "user-1").status_code == 201
    assert submit(env, game2.id, "user-2").status_code == 201

    own = vote_by_slug(env, game1.slug, "user-1")
    assert own.status_code == 400
    assert own.json()["detail"] == "You cannot vote for your own game."
    for slug in ("missing-slug", draft.slug):
        missing = vote_by_slug(env, slug, "user-3")
        assert missing.status_code == 404
        assert missing.json()["detail"] == "Submitted game not found for this daily theme."

    first = vote_by_slug(env, game1.slug, "user-3")
    assert first.status_code == 200
    assert first.json() == {
        "theme_date": today.isoformat(),
        "slug": game1.slug,
        "voted": True,
        "votes": 1,
    }
    assert "game_id" not in first.json()
    off = vote_by_slug(env, game1.slug, "user-3")
    assert off.status_code == 200
    assert off.json() == {
        "theme_date": today.isoformat(),
        "slug": game1.slug,
        "voted": False,
        "votes": 0,
    }
    third = vote_by_slug(env, game1.slug, "user-3")
    assert third.json()["voted"] is True
    assert third.json()["votes"] == 1
    second_voter = vote_by_slug(env, game1.slug, "user-2")
    assert second_voter.json()["voted"] is True
    assert second_voter.json()["votes"] == 2
    assert vote_by_slug(env, game2.slug, "user-1").json()["votes"] == 1
    assert vote_by_slug(env, game1.slug, "user-2").json()["votes"] == 1

    board = daily(env)
    votes_by_slug = {entry["game"]["slug"]: entry["votes"] for entry in board["entries"]}
    assert votes_by_slug == {game1.slug: 1, game2.slug: 1}

    for day in (today - timedelta(days=1), today + timedelta(days=1)):
        closed = vote_by_slug(env, game1.slug, "user-3", theme_date=day)
        assert closed.status_code == 409
        assert closed.json()["detail"] == "Voting is closed for this daily theme."

    asyncio.run(env.social.ensure_daily_theme(today))
    env.social.themes[today].active = False
    inactive = vote_by_slug(env, game1.slug, "user-3")
    assert inactive.status_code == 409
    assert inactive.json()["detail"] == "Voting is closed for this daily theme."

    invalid = env.client.post(
        f"/api/daily/not-a-date/games/by-slug/{game1.slug}/vote",
        headers=h("user-3"),
    )
    assert invalid.status_code == 422


def test_daily_board_ranking_visibility_and_pagination(env: DailyEnv) -> None:
    today = utc_today()
    asyncio.run(env.social.ensure_daily_theme(today))
    base = datetime.now(UTC) - timedelta(hours=2)
    g1 = seed_card(env, user_id="u1", slug="rank-one-aaaaaaaa", title="Rank One")
    g2 = seed_card(env, user_id="u2", slug="rank-two-bbbbbbbb", title="Rank Two")
    g3 = seed_card(env, user_id="u3", slug="rank-three-cccccccc", title="Rank Three")
    g4 = seed_card(env, user_id="u4", slug="rank-four-dddddddd", title="Rank Four")
    g5 = seed_card(env, user_id="u5", slug="rank-five-eeeeeeee", title="Rank Five")
    times = [base + timedelta(minutes=index) for index in range(1, 6)]
    for game, owner, created in [
        (g1, "u1", times[0]),
        (g2, "u2", times[1]),
        (g3, "u3", times[2]),
        (g4, "u4", times[3]),
        (g5, "u5", times[4]),
    ]:
        seed_submission(
            env.social,
            theme_date=today,
            game=game,
            user_id=owner,
            created_at=created,
        )
    seed_votes(env.social, theme_date=today, game_id=g1.id, voter_ids=["v1"])
    seed_votes(env.social, theme_date=today, game_id=g2.id, voter_ids=["v1", "v2", "v3"])
    seed_votes(env.social, theme_date=today, game_id=g4.id, voter_ids=["v1", "v2"])
    seed_votes(env.social, theme_date=today, game_id=g5.id, voter_ids=["v1"])

    hidden_draft = seed_card(
        env,
        user_id="h1",
        slug="hidden-draft-11111111",
        title="Hidden Draft",
        status="draft",
    )
    hidden_unlisted = seed_card(
        env,
        user_id="h2",
        slug="hidden-unlisted-22222222",
        title="Hidden Unlisted",
        status="unlisted",
    )
    hidden_removed = seed_card(
        env,
        user_id="h3",
        slug="hidden-removed-33333333",
        title="Hidden Removed",
        status="removed",
    )
    for index, game in enumerate([hidden_draft, hidden_unlisted, hidden_removed]):
        seed_submission(
            env.social,
            theme_date=today,
            game=game,
            user_id=f"h{index + 1}",
            created_at=base - timedelta(minutes=index),
        )
        seed_votes(
            env.social,
            theme_date=today,
            game_id=game.id,
            voter_ids=["v1", "v2", "v3", "v4", "v5"],
        )

    default = daily(env)
    assert default["total"] == 5
    assert [entry["game"]["slug"] for entry in default["entries"]] == [
        g2.slug,
        g4.slug,
        g1.slug,
        g5.slug,
        g3.slug,
    ]
    assert [entry["rank"] for entry in default["entries"]] == [1, 2, 3, 4, 5]
    assert [entry["votes"] for entry in default["entries"]] == [3, 2, 1, 1, 0]

    page_one = daily(env, "?limit=2&offset=0")
    assert page_one["total"] == 5
    assert page_one["limit"] == 2
    assert page_one["offset"] == 0
    assert [entry["rank"] for entry in page_one["entries"]] == [1, 2]
    assert [entry["game"]["slug"] for entry in page_one["entries"]] == [g2.slug, g4.slug]

    page_two = daily(env, "?limit=2&offset=2")
    assert [entry["rank"] for entry in page_two["entries"]] == [3, 4]
    assert [entry["game"]["slug"] for entry in page_two["entries"]] == [g1.slug, g5.slug]

    page_three = daily(env, "?limit=2&offset=4")
    assert [entry["rank"] for entry in page_three["entries"]] == [5]
    assert [entry["game"]["slug"] for entry in page_three["entries"]] == [g3.slug]

    beyond = daily(env, "?limit=2&offset=10")
    assert beyond["entries"] == []
    assert beyond["total"] == 5

    dated_page = daily_at(env, today, "?limit=2&offset=2")
    assert dated_page["voting_open"] is True
    assert [entry["rank"] for entry in dated_page["entries"]] == [3, 4]
    assert [entry["game"]["slug"] for entry in dated_page["entries"]] == [g1.slug, g5.slug]

    past = today - timedelta(days=1)
    past_game = seed_card(env, user_id="p1", slug="past-game-22222222", title="Past Game")
    seed_submission(
        env.social,
        theme_date=past,
        game=past_game,
        user_id="p1",
        created_at=base,
    )
    seed_votes(env.social, theme_date=past, game_id=past_game.id, voter_ids=["v1", "v2"])
    past_board = daily_at(env, past)
    assert past_board["voting_open"] is False
    assert past_board["theme"] == theme_for_date(past).theme
    assert past_board["total"] == 1
    assert past_board["entries"][0]["rank"] == 1
    assert past_board["entries"][0]["votes"] == 2
    assert past_board["entries"][0]["game"]["slug"] == past_game.slug

    for query in ["limit=0", "limit=101", "offset=-1"]:
        assert env.client.get(f"/api/daily?{query}").status_code == 422, query


def test_daily_voting_and_submission_closed_cases(env: DailyEnv) -> None:
    today = utc_today()
    game = seed_card(env, user_id="user-1", slug="closed-game-aaaaaaaa", title="Closed Game")
    asyncio.run(env.social.ensure_daily_theme(today))
    seed_submission(env.social, theme_date=today, game=game, user_id="user-1")

    env.social.themes[today].active = False
    closed_submit = submit(env, game.id, "user-1")
    assert closed_submit.status_code == 409
    assert closed_submit.json()["detail"] == "This daily theme is not accepting submissions."
    closed_vote = vote(env, game.id, "user-2")
    assert closed_vote.status_code == 409
    assert closed_vote.json()["detail"] == "Voting is closed for this daily theme."
    inactive_board = daily(env)
    assert inactive_board["active"] is False
    assert inactive_board["voting_open"] is False
    assert inactive_board["total"] == 1
    env.social.themes[today].active = True

    past = today - timedelta(days=1)
    future = today + timedelta(days=1)
    for day in (past, future):
        submit_closed = submit(env, game.id, "user-1", theme_date=day)
        assert submit_closed.status_code == 409
        assert submit_closed.json()["detail"] == "Submissions are closed for this daily theme."
        vote_closed = vote(env, game.id, "user-2", theme_date=day)
        assert vote_closed.status_code == 409
        assert vote_closed.json()["detail"] == "Voting is closed for this daily theme."
    assert daily_at(env, past)["voting_open"] is False
    assert env.client.get(f"/api/daily/{future}").status_code == 404

    fresh_social = FakeSocialStore(FakeGameStore())
    fresh_app = create_app(
        TEST_SETTINGS,
        connection_cipher=ConnectionCipher(CIPHER_KEY),
        provider_factory=GameProviderFactory(),
    )
    fresh_app.dependency_overrides[get_social_store] = lambda: fresh_social
    fresh_app.dependency_overrides[get_current_user] = _game_user
    with TestClient(fresh_app) as fresh_client:
        before_theme = fresh_client.post(
            f"/api/daily/{today}/games/{uuid4()}/vote",
            headers=h("user-2"),
        )
        assert before_theme.status_code == 404
        assert before_theme.json()["detail"] == ("Submitted game not found for this daily theme.")


def test_gallery_filters_sorting_search_and_pagination(env: DailyEnv) -> None:
    base = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)
    g1 = seed_card(
        env,
        slug="gallery-one-aaaaaaaa",
        title="Samosas Catcher",
        tagline="Catch hot samosas",
        creator_name="Ada Lovelace",
        likes=2,
        plays=10,
        at=base + timedelta(hours=1),
    )
    g2 = seed_card(
        env,
        slug="gallery-two-bbbbbbbb",
        title="Auto Rickshaw Rush",
        template="runner",
        tagline="Dodge traffic",
        creator_name="Grace Hopper",
        likes=5,
        plays=10,
        at=base + timedelta(hours=2),
    )
    g3 = seed_card(
        env,
        slug="gallery-three-cccccccc",
        title="Whack the Monday",
        template="whack",
        tagline="Bonk alarms",
        creator_name="Ada Lovelace",
        likes=0,
        plays=50,
        at=base + timedelta(hours=3),
    )
    g4 = seed_card(
        env,
        slug="gallery-four-dddddddd",
        title="Chai Memory",
        template="match",
        tagline="Pair chai cups",
        creator_name="Linus",
        likes=5,
        plays=4,
        at=base + timedelta(hours=4),
    )
    seed_card(
        env,
        slug="gallery-draft-eeeeeeee",
        title="Draft Samosas",
        status="draft",
        creator_name="Ada",
    )
    seed_card(
        env,
        slug="gallery-unlisted-ffffffff",
        title="Unlisted Samosas",
        status="unlisted",
        creator_name="Ada",
    )
    seed_card(
        env,
        slug="gallery-removed-11111111",
        title="Removed Samosas",
        status="removed",
        creator_name="Ada",
    )

    default = gallery(env)
    assert set(default) == {
        "items",
        "total",
        "page",
        "page_size",
        "pages",
        "template",
        "sort",
        "q",
    }
    assert default["total"] == 4
    assert default["page"] == 1
    assert default["page_size"] == 12
    assert default["pages"] == 1
    assert default["template"] is None
    assert default["sort"] == "newest"
    assert default["q"] is None
    assert [item["slug"] for item in default["items"]] == [
        g4.slug,
        g3.slug,
        g2.slug,
        g1.slug,
    ]
    for item in default["items"]:
        assert set(item) == PUBLIC_GAME_KEYS
        assert "prompt" not in item and "id" not in item and "user_id" not in item
    assert default["items"][0]["likes"] == 5
    assert default["items"][0]["plays"] == 4
    assert default["items"][0]["tagline"] == "Pair chai cups"

    page_one = gallery(env, "?page=1&page_size=2")
    assert page_one["total"] == 4
    assert page_one["pages"] == 2
    assert page_one["page_size"] == 2
    assert [item["slug"] for item in page_one["items"]] == [g4.slug, g3.slug]
    page_two = gallery(env, "?page=2&page_size=2")
    assert [item["slug"] for item in page_two["items"]] == [g2.slug, g1.slug]
    page_three = gallery(env, "?page=3&page_size=2")
    assert page_three["items"] == []
    assert page_three["total"] == 4
    assert gallery(env, "?page_size=24")["page_size"] == 24

    top = gallery(env, "?sort=top")
    assert top["sort"] == "top"
    assert [item["slug"] for item in top["items"]] == [g2.slug, g4.slug, g1.slug, g3.slug]
    plays_sorted = gallery(env, "?sort=plays")
    assert [item["slug"] for item in plays_sorted["items"]] == [
        g3.slug,
        g2.slug,
        g1.slug,
        g4.slug,
    ]

    assert [item["slug"] for item in gallery(env, "?template=catcher")["items"]] == [g1.slug]
    assert [item["slug"] for item in gallery(env, "?template=runner")["items"]] == [g2.slug]
    assert [item["slug"] for item in gallery(env, "?template=whack")["items"]] == [g3.slug]
    assert [item["slug"] for item in gallery(env, "?template=match")["items"]] == [g4.slug]
    route = gallery(env, "?template=runner&q=samosas")
    assert route["items"] == []
    assert route["total"] == 0
    assert route["pages"] == 0

    assert [item["slug"] for item in gallery(env, "?q=samosas")["items"]] == [g1.slug]
    assert [item["slug"] for item in gallery(env, "?q=SAMOSAS")["items"]] == [g1.slug]
    assert [item["slug"] for item in gallery(env, "?q=ada")["items"]] == [g3.slug, g1.slug]
    assert [item["slug"] for item in gallery(env, "?q=chai")["items"]] == [g4.slug]
    assert [item["slug"] for item in gallery(env, "?q=traffic")["items"]] == [g2.slug]
    assert [item["slug"] for item in gallery(env, "?q=grace")["items"]] == [g2.slug]
    assert gallery(env, "?q=%25")["total"] == 0
    assert gallery(env, "?q=_")["total"] == 0
    whitespace = gallery(env, "?q=%20%20%20")
    assert whitespace["q"] is None
    assert whitespace["total"] == 4
    trimmed = gallery(env, "?q=%20%20chai%20%20")
    assert trimmed["q"] == "chai"
    assert [item["slug"] for item in trimmed["items"]] == [g4.slug]
    combined = gallery(env, "?template=catcher&q=samosas&sort=top")
    assert combined["template"] == "catcher"
    assert combined["sort"] == "top"
    assert combined["q"] == "samosas"
    assert [item["slug"] for item in combined["items"]] == [g1.slug]

    for query in [
        "template=bogus",
        "sort=hot",
        "page=0",
        "page_size=0",
        "page_size=25",
        "page=abc",
        "q=" + "x" * 61,
    ]:
        assert env.client.get(f"/api/gallery?{query}").status_code == 422, query


def test_leaderboard_ranks_published_games_with_pagination(env: DailyEnv) -> None:
    base = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)
    l1 = seed_card(
        env,
        slug="leader-one-aaaaaaaa",
        title="Leader One",
        likes=2,
        plays=10,
        at=base + timedelta(hours=1),
    )
    l2 = seed_card(
        env,
        slug="leader-two-bbbbbbbb",
        title="Leader Two",
        likes=5,
        plays=10,
        at=base + timedelta(hours=2),
    )
    l3 = seed_card(
        env,
        slug="leader-three-cccccccc",
        title="Leader Three",
        likes=0,
        plays=50,
        at=base + timedelta(hours=3),
    )
    l4 = seed_card(
        env,
        slug="leader-four-dddddddd",
        title="Leader Four",
        likes=5,
        plays=4,
        at=base + timedelta(hours=4),
    )
    seed_card(
        env,
        slug="leader-draft-eeeeeeee",
        title="Leader Draft",
        status="draft",
        likes=999,
        plays=999,
    )
    seed_card(
        env,
        slug="leader-unlisted-ffffffff",
        title="Leader Unlisted",
        status="unlisted",
        likes=500,
        plays=500,
    )
    seed_card(
        env,
        slug="leader-removed-11111111",
        title="Leader Removed",
        status="removed",
        likes=500,
        plays=500,
    )

    default = leaderboard(env)
    assert default["total"] == 4
    assert default["page"] == 1
    assert default["page_size"] == 20
    assert default["pages"] == 1
    assert [item["rank"] for item in default["items"]] == [1, 2, 3, 4]
    assert [item["game"]["slug"] for item in default["items"]] == [
        l2.slug,
        l4.slug,
        l1.slug,
        l3.slug,
    ]
    for item in default["items"]:
        assert set(item) == {"rank", "game"}
        assert set(item["game"]) == PUBLIC_GAME_KEYS
        assert "prompt" not in item["game"] and "id" not in item["game"]

    first_page = leaderboard(env, "?page=1&page_size=2")
    assert first_page["total"] == 4
    assert first_page["pages"] == 2
    assert [item["rank"] for item in first_page["items"]] == [1, 2]
    assert [item["game"]["slug"] for item in first_page["items"]] == [l2.slug, l4.slug]
    second_page = leaderboard(env, "?page=2&page_size=2")
    assert [item["rank"] for item in second_page["items"]] == [3, 4]
    assert [item["game"]["slug"] for item in second_page["items"]] == [l1.slug, l3.slug]
    third_page = leaderboard(env, "?page=3&page_size=2")
    assert third_page["items"] == []
    assert third_page["total"] == 4
    assert third_page["pages"] == 2
    assert leaderboard(env, "?page_size=50")["page_size"] == 50

    for query in ["page=0", "page_size=0", "page_size=51", "page=abc"]:
        assert env.client.get(f"/api/leaderboard?{query}").status_code == 422, query


def test_like_toggle_on_public_games(env: DailyEnv) -> None:
    published = seed_card(env, slug="likeable-one-aaaaaaaa", title="Likeable One")
    unlisted = seed_card(
        env,
        slug="unlisted-like-bbbbbbbb",
        title="Unlisted Like",
        status="unlisted",
    )
    draft = seed_card(env, slug="draft-like-cccccccc", title="Draft Like", status="draft")
    removed = seed_card(
        env,
        slug="removed-like-dddddddd",
        title="Removed Like",
        status="removed",
    )

    first = like(env, published.slug, "user-1")
    assert first.status_code == 200
    assert first.json() == {"slug": published.slug, "liked": True, "likes": 1}
    assert like(env, published.slug, "user-1").json() == {
        "slug": published.slug,
        "liked": False,
        "likes": 0,
    }
    assert like(env, published.slug, "user-1").json() == {
        "slug": published.slug,
        "liked": True,
        "likes": 1,
    }
    assert like(env, published.slug, "user-2").json() == {
        "slug": published.slug,
        "liked": True,
        "likes": 2,
    }
    assert like(env, published.slug, "user-2").json()["likes"] == 1
    assert like(env, published.slug, "user-3").json()["likes"] == 2

    assert env.client.get(f"/api/share/games/{published.slug}").json()["likes"] == 2
    gallery_item = gallery(env)["items"][0]
    assert gallery_item["slug"] == published.slug
    assert gallery_item["likes"] == 2
    leader_item = leaderboard(env)["items"][0]
    assert leader_item["rank"] == 1
    assert leader_item["game"]["slug"] == published.slug
    assert leader_item["game"]["likes"] == 2

    unlisted_like = like(env, unlisted.slug, "user-1")
    assert unlisted_like.status_code == 200
    assert unlisted_like.json() == {"slug": unlisted.slug, "liked": True, "likes": 1}
    assert env.client.get(f"/api/share/games/{unlisted.slug}").json()["likes"] == 1
    assert gallery(env)["total"] == 1
    assert leaderboard(env)["total"] == 1

    for slug in (draft.slug, removed.slug, "does-not-exist"):
        response = like(env, slug, "user-1")
        assert response.status_code == 404
        assert response.json()["detail"] == "Game not found."


def test_full_game_generate_publish_daily_vote_gallery_flow(env: DailyEnv) -> None:
    today = utc_today()
    env.factory.provider = ScriptedGameProvider(
        [
            spec_result(
                "catcher",
                title="Samosas Catcher",
                input_tokens=100,
                output_tokens=50,
                model="gpt-5.4-mini",
            )
        ]
    )
    connection_response = env.client.post(
        "/api/connections",
        json={
            "provider": "openai",
            "label": "Main",
            "model": "gpt-5.4-mini",
            "api_key": RAW_KEY,
        },
        headers=h("user-1"),
    )
    assert connection_response.status_code == 201
    connection_id = connection_response.json()["id"]

    generated = env.client.post(
        "/api/games/generate",
        json={
            "connection_id": connection_id,
            "prompt": "A cat catches falling samosas",
            "template_hint": "catcher",
        },
        headers=h("user-1"),
    )
    assert generated.status_code == 201, generated.text
    game = generated.json()
    game_id = game["id"]
    slug = game["slug"]
    assert RAW_KEY not in generated.text

    unpublished_submit = submit(env, game_id, "user-1")
    assert unpublished_submit.status_code == 409
    assert unpublished_submit.json()["detail"] == (
        "Publish the game before submitting it to the daily theme."
    )

    publish = env.client.post(f"/api/games/{game_id}/publish", headers=h("user-1"))
    assert publish.status_code == 200
    submitted = submit(env, game_id, "user-1")
    assert submitted.status_code == 201
    assert submitted.json()["theme"] == theme_for_date(today).theme
    assert submitted.json()["game_id"] == game_id

    board = daily(env)
    assert board["total"] == 1
    assert board["entries"][0]["rank"] == 1
    assert board["entries"][0]["votes"] == 0
    assert board["entries"][0]["game"]["slug"] == slug
    assert board["entries"][0]["game"]["title"] == "Samosas Catcher"

    voted = vote(env, game_id, "user-2")
    assert voted.status_code == 200
    assert voted.json()["voted"] is True
    assert voted.json()["votes"] == 1
    assert daily(env)["entries"][0]["votes"] == 1

    listed_gallery = gallery(env)
    assert listed_gallery["total"] == 1
    assert listed_gallery["items"][0]["slug"] == slug
    assert gallery(env, "?template=catcher")["total"] == 1
    assert gallery(env, "?template=runner")["total"] == 0
    assert gallery(env, "?q=samosas")["total"] == 1

    board_ranked = leaderboard(env)
    assert board_ranked["total"] == 1
    assert board_ranked["items"][0]["rank"] == 1
    assert board_ranked["items"][0]["game"]["slug"] == slug
    assert board_ranked["items"][0]["game"]["likes"] == 0

    liked = like(env, slug, "user-2")
    assert liked.status_code == 200
    assert liked.json() == {"slug": slug, "liked": True, "likes": 1}
    assert leaderboard(env)["items"][0]["game"]["likes"] == 1
    assert gallery(env)["items"][0]["likes"] == 1

    played = env.client.post(f"/api/share/games/{slug}/play")
    assert played.status_code == 200
    assert played.json()["plays"] == 1
    assert gallery(env)["items"][0]["plays"] == 1
    assert env.client.get(f"/api/share/games/{slug}").json()["plays"] == 1

    summary = env.client.get("/api/usage/summary", headers=h("user-1")).json()
    assert summary["usage"]["daily_generations"] == 1
    assert summary["usage"]["monthly_generations"] == 1
    assert summary["usage"]["monthly_tokens"] == 150

    not_owner = submit(env, game_id, "user-3")
    assert not_owner.status_code == 404
    assert not_owner.json()["detail"] == "Game not found."
