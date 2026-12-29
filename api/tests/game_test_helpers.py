import copy
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from app.game_spec import GameTemplate
from app.game_store import GameSlugConflict
from app.models import Game
from app.providers.base import ProviderError, ProviderRequest, ProviderResult
from tests.game_helpers import base_payload

PUBLIC_STATUSES = ("published", "unlisted")


def clone_game(row: Game) -> Game:
    return Game(
        id=row.id,
        slug=row.slug,
        user_id=row.user_id,
        creator_name=row.creator_name,
        title=row.title,
        prompt=row.prompt,
        template=row.template,
        spec=copy.deepcopy(row.spec),
        status=row.status,
        plays=row.plays,
        likes=row.likes,
        parent_game_id=row.parent_game_id,
        parent_slug=row.parent_slug,
        derivation=row.derivation,
        created_at=row.created_at,
        updated_at=row.updated_at,
        published_at=row.published_at,
    )


class FakeGameStore:
    """In-memory GameStore for route tests; real SQL behavior is tested on Postgres."""

    def __init__(self) -> None:
        self.rows: dict[UUID, Game] = {}

    async def add(self, game: Game) -> Game:
        for row in self.rows.values():
            if row.slug == game.slug:
                raise GameSlugConflict
        stored = clone_game(game)
        self.rows[stored.id] = stored
        return clone_game(stored)

    async def get_for_user(self, user_id: str, game_id: UUID) -> Game | None:
        row = self.rows.get(game_id)
        if row is None or row.user_id != user_id:
            return None
        return clone_game(row)

    async def get_public_by_slug(self, slug: str) -> Game | None:
        for row in self.rows.values():
            if row.slug == slug and row.status in PUBLIC_STATUSES:
                return clone_game(row)
        return None

    async def list_for_user(
        self,
        user_id: str,
        *,
        status: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Game], int]:
        rows = [row for row in self.rows.values() if row.user_id == user_id]
        if status is None:
            rows = [row for row in rows if row.status != "removed"]
        else:
            rows = [row for row in rows if row.status == status]
        rows.sort(key=lambda row: (row.created_at, str(row.id)), reverse=True)
        return [clone_game(row) for row in rows[offset : offset + limit]], len(rows)

    async def save(self, game: Game) -> Game:
        for row in self.rows.values():
            if row.id != game.id and row.slug == game.slug:
                raise GameSlugConflict
        stored = clone_game(game)
        self.rows[stored.id] = stored
        return clone_game(stored)

    async def increment_plays(self, slug: str) -> int | None:
        for row in self.rows.values():
            if row.slug == slug and row.status in PUBLIC_STATUSES:
                row.plays += 1
                return row.plays
        return None


def seed_game(
    store: FakeGameStore,
    user_id: str = "user-1",
    *,
    slug: str = "test-game-00000001",
    template: GameTemplate = "catcher",
    title: str = "Test Game",
    prompt: str = "A cat catches falling samosas",
    status: str = "draft",
    created_at: datetime | None = None,
    creator_name: str = "Ada Lovelace",
    parent: Game | None = None,
    derivation: str | None = None,
    spec_overrides: dict[str, Any] | None = None,
) -> Game:
    spec = base_payload(template)
    spec["title"] = title
    if spec_overrides:
        spec.update(spec_overrides)
    timestamp = created_at or datetime.now(UTC)
    row = Game(
        id=uuid4(),
        slug=slug,
        user_id=user_id,
        creator_name=creator_name,
        title=title,
        prompt=prompt,
        template=template,
        spec=spec,
        status=status,
        plays=0,
        likes=0,
        parent_game_id=parent.id if parent is not None else None,
        parent_slug=parent.slug if parent is not None else None,
        derivation=derivation,
        created_at=timestamp,
        updated_at=timestamp,
        published_at=timestamp if status == "published" else None,
    )
    store.rows[row.id] = clone_game(row)
    return clone_game(row)


def spec_result(
    template: GameTemplate = "catcher",
    *,
    title: str = "Test Game",
    input_tokens: int = 120,
    output_tokens: int = 80,
    provider: str = "openai",
    model: str = "gpt-5.4-mini",
    overrides: dict[str, Any] | None = None,
) -> ProviderResult:
    payload = base_payload(template)
    payload["title"] = title
    if overrides:
        payload.update(overrides)
    return ProviderResult(
        text=json.dumps(payload),
        provider=provider,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
    )


class ScriptedGameProvider:
    name = "scripted"

    def __init__(self, responses: list[ProviderResult | Exception] | None = None) -> None:
        self.responses: list[ProviderResult | Exception] = list(responses or [])
        self.requests: list[ProviderRequest] = []

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        self.requests.append(request)
        if not self.responses:
            raise AssertionError("No scripted provider response left")
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


@dataclass
class GameFactoryCall:
    provider_id: str
    api_key: str
    model: str | None
    account_id: str | None
    base_url: str | None
    session_id: str | None
    timeout: float


class GameProviderFactory:
    def __init__(
        self,
        provider: ScriptedGameProvider | None = None,
        *,
        error: ProviderError | None = None,
    ) -> None:
        self.calls: list[GameFactoryCall] = []
        self.provider = provider or ScriptedGameProvider()
        self.error = error

    def __call__(
        self,
        provider_id: str,
        *,
        api_key: str,
        model: str | None = None,
        account_id: str | None = None,
        base_url: str | None = None,
        session_id: str | None = None,
        timeout: float = 45.0,
    ) -> ScriptedGameProvider:
        self.calls.append(
            GameFactoryCall(
                provider_id=provider_id,
                api_key=api_key,
                model=model,
                account_id=account_id,
                base_url=base_url,
                session_id=session_id,
                timeout=timeout,
            )
        )
        if self.error is not None:
            raise self.error
        return self.provider
