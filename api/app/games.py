"""Game generation, publishing, sharing, tweaking and remixing APIs.

Generation is the only path that calls an AI provider: it reserves usage first
(atomic hard stop), decrypts the user's connection key only in memory, runs
``generate_game`` (schema validation + playability + one repair retry) and
finalizes usage exactly once. Remixing copies an already validated spec and
does not call a provider or consume generation limits.
"""

import math
import re
import secrets
import time
from datetime import UTC, datetime
from typing import Annotated, Any, Literal, cast
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.auth import CurrentUser, get_current_user
from app.connection_store import ConnectionStore
from app.crypto import ConnectionCipher, DecryptionError, EncryptedSecret, connection_aad
from app.deps import (
    ProviderFactory,
    get_connection_cipher,
    get_connection_store,
    get_game_store,
    get_provider_factory,
    get_usage_store,
)
from app.game_spec import (
    GAME_SPEC_ADAPTER,
    GameSpec,
    GameTemplate,
)
from app.game_store import GameSlugConflict, GameStore
from app.generation import GameGenerationError, generate_game
from app.models import Game
from app.prompt_builder import PromptValidationError, normalize_idea
from app.providers.base import ProviderError
from app.usage_logic import UsageLimitExceededError
from app.usage_store import UsageStore

router = APIRouter(prefix="/api/games", tags=["games"])
share_router = APIRouter(prefix="/api/share/games", tags=["share"])

GameStatus = Literal["draft", "unlisted", "published", "removed"]
Derivation = Literal["tweak", "remix"]

GAME_GENERATION_TIMEOUT_SECONDS = 60.0
MAX_SLUG_ATTEMPTS = 5
MAX_TWEAK_LENGTH = 300
MAX_PROMPT_LENGTH = 500
DEFAULT_CREATOR_NAME = "Arcade player"

_SLUG_INVALID_RE = re.compile(r"[^a-z0-9]+")
_SLUG_BASE_MAX = 40
_CONTROL_AND_SPACE_RE = re.compile(r"[\x00-\x1f\x7f\s]+")
_WHITESPACE_OR_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f\s]")
_CLIENT_PROVIDER_ERROR_CODES = frozenset(
    {"auth_error", "bad_request", "billing_error", "config_error", "not_found"}
)


def _random_suffix() -> str:
    return secrets.token_hex(4)


def make_slug(title: str) -> str:
    """Build a URL-safe share slug: slugified title + random 8-hex suffix."""
    base = _SLUG_INVALID_RE.sub("-", title.lower()).strip("-")
    base = base[:_SLUG_BASE_MAX].strip("-")
    if not base:
        base = "game"
    return f"{base}-{_random_suffix()}"


def clean_creator_name(name: str | None) -> str:
    cleaned = _CONTROL_AND_SPACE_RE.sub(" ", name or "").strip()
    if not cleaned:
        return DEFAULT_CREATOR_NAME
    return cleaned[:80]


def _clean_model_override(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 128 or _WHITESPACE_OR_CONTROL_RE.search(cleaned):
        raise ValueError("Model must be 1-128 characters without spaces.")
    return cleaned


class GenerateGameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connection_id: UUID
    prompt: str = Field(min_length=1, max_length=1000)
    template_hint: GameTemplate | None = None
    model: str | None = Field(default=None, max_length=256)

    @field_validator("model")
    @classmethod
    def _model(cls, value: str | None) -> str | None:
        return _clean_model_override(value)


class TweakGameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connection_id: UUID
    tweak: str = Field(min_length=1, max_length=MAX_TWEAK_LENGTH)
    template_hint: GameTemplate | None = None
    model: str | None = Field(default=None, max_length=256)

    @field_validator("model")
    @classmethod
    def _model(cls, value: str | None) -> str | None:
        return _clean_model_override(value)


class GameResponse(BaseModel):
    id: UUID
    slug: str
    status: GameStatus
    title: str
    tagline: str
    template: GameTemplate
    prompt: str
    spec: dict[str, Any]
    creator_name: str
    plays: int
    likes: int
    parent_game_id: UUID | None
    parent_slug: str | None
    derivation: Derivation | None
    share_path: str
    created_at: datetime
    updated_at: datetime
    published_at: datetime | None

    @classmethod
    def from_record(cls, record: Game) -> "GameResponse":
        tagline = record.spec.get("tagline")
        return cls(
            id=record.id,
            slug=record.slug,
            status=_game_status(record.status),
            title=record.title,
            tagline=tagline if isinstance(tagline, str) else "",
            template=_game_template(record.template),
            prompt=record.prompt,
            spec=dict(record.spec),
            creator_name=record.creator_name,
            plays=record.plays,
            likes=record.likes,
            parent_game_id=record.parent_game_id,
            parent_slug=record.parent_slug,
            derivation=_derivation(record.derivation),
            share_path=f"/g/{record.slug}",
            created_at=record.created_at,
            updated_at=record.updated_at,
            published_at=record.published_at,
        )


class PublicGameResponse(BaseModel):
    slug: str
    title: str
    tagline: str
    template: GameTemplate
    spec: dict[str, Any]
    creator_name: str
    plays: int
    likes: int
    parent_slug: str | None
    derivation: Derivation | None
    published_at: datetime | None
    created_at: datetime

    @classmethod
    def from_record(cls, record: Game) -> "PublicGameResponse":
        tagline = record.spec.get("tagline")
        return cls(
            slug=record.slug,
            title=record.title,
            tagline=tagline if isinstance(tagline, str) else "",
            template=_game_template(record.template),
            spec=dict(record.spec),
            creator_name=record.creator_name,
            plays=record.plays,
            likes=record.likes,
            parent_slug=record.parent_slug,
            derivation=_derivation(record.derivation),
            published_at=record.published_at,
            created_at=record.created_at,
        )


class GameListResponse(BaseModel):
    items: list[GameResponse]
    total: int
    page: int
    page_size: int
    pages: int


class PlayCountResponse(BaseModel):
    slug: str
    plays: int


def _game_status(value: str) -> GameStatus:
    if value in ("draft", "unlisted", "published", "removed"):
        return cast(GameStatus, value)
    return "removed"


def _game_template(value: str) -> GameTemplate:
    if value in ("catcher", "runner", "whack", "match"):
        return cast(GameTemplate, value)
    return "catcher"


def _derivation(value: str | None) -> Derivation | None:
    if value in ("tweak", "remix"):
        return cast(Derivation, value)
    return None


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
GameStoreDep = Annotated[GameStore, Depends(get_game_store)]
ConnectionStoreDep = Annotated[ConnectionStore, Depends(get_connection_store)]
CipherDep = Annotated[ConnectionCipher, Depends(get_connection_cipher)]
FactoryDep = Annotated[ProviderFactory, Depends(get_provider_factory)]
UsageStoreDep = Annotated[UsageStore, Depends(get_usage_store)]


def _elapsed_ms(started: float) -> int:
    return max(0, int((time.perf_counter() - started) * 1000))


def _provider_http_error(exc: ProviderError) -> HTTPException:
    code = (
        status.HTTP_400_BAD_REQUEST
        if exc.code in _CLIENT_PROVIDER_ERROR_CODES
        else status.HTTP_502_BAD_GATEWAY
    )
    return HTTPException(
        status_code=code,
        detail={
            "code": exc.code,
            "message": str(exc),
            "retryable": exc.retryable,
        },
    )


async def _finish_usage(
    usage_store: UsageStore,
    *,
    reservation_id: UUID,
    user_id: str,
    status_value: Literal["ok", "error"],
    input_tokens: int,
    output_tokens: int,
    latency_ms: int,
    estimated: bool,
) -> None:
    await usage_store.finish_generation(
        reservation_id=reservation_id,
        user_id=user_id,
        status=status_value,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        latency_ms=latency_ms,
        estimated=estimated,
        now=datetime.now(UTC),
    )


async def _run_generation(
    *,
    current_user: CurrentUser,
    connection_id: UUID,
    idea: str,
    template_hint: GameTemplate | None,
    model: str | None,
    connection_store: ConnectionStore,
    usage_store: UsageStore,
    cipher: ConnectionCipher,
    factory: ProviderFactory,
) -> tuple[str, GameTemplate, GameSpec]:
    """Validate -> hard-stop reserve -> decrypt -> generate -> finalize usage once."""
    try:
        normalized = normalize_idea(idea)
    except PromptValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from None

    connection = await connection_store.get_for_user(current_user.id, connection_id)
    if connection is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Connection not found.",
        )

    selected_model = model or connection.model
    try:
        reservation = await usage_store.reserve_generation(
            user_id=current_user.id,
            connection_id=connection.id,
            provider=connection.provider,
            model=selected_model,
            now=datetime.now(UTC),
        )
    except UsageLimitExceededError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "usage_limit_reached",
                "message": exc.message,
                "blocked": list(exc.blocked_metrics),
            },
        ) from None

    started = time.perf_counter()
    try:
        api_key = cipher.decrypt(
            EncryptedSecret(
                ciphertext=connection.encrypted_key,
                nonce=connection.key_nonce,
            ),
            aad=connection_aad(
                user_id=connection.user_id,
                connection_id=str(connection.id),
                provider=connection.provider,
                version=connection.encryption_version,
            ),
        )
    except DecryptionError:
        await _finish_usage(
            usage_store,
            reservation_id=reservation.id,
            user_id=current_user.id,
            status_value="error",
            input_tokens=0,
            output_tokens=0,
            latency_ms=_elapsed_ms(started),
            estimated=True,
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Stored API key could not be decrypted. Save the key again.",
        ) from None

    try:
        provider = factory(
            connection.provider,
            api_key=api_key,
            model=selected_model,
            account_id=connection.account_id,
            base_url=connection.base_url,
            session_id=str(connection.id),
            timeout=GAME_GENERATION_TIMEOUT_SECONDS,
        )
        outcome = await generate_game(
            provider,
            normalized,
            template_hint=template_hint,
            model=selected_model,
        )
    except ProviderError as exc:
        await _finish_usage(
            usage_store,
            reservation_id=reservation.id,
            user_id=current_user.id,
            status_value="error",
            input_tokens=0,
            output_tokens=0,
            latency_ms=_elapsed_ms(started),
            estimated=True,
        )
        raise _provider_http_error(exc) from None
    except GameGenerationError as exc:
        await _finish_usage(
            usage_store,
            reservation_id=reservation.id,
            user_id=current_user.id,
            status_value="error",
            input_tokens=exc.input_tokens,
            output_tokens=exc.output_tokens,
            latency_ms=_elapsed_ms(started),
            estimated=(exc.input_tokens + exc.output_tokens == 0),
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "generation_failed",
                "message": str(exc),
                "errors": exc.errors[:12],
            },
        ) from None
    except Exception:
        await _finish_usage(
            usage_store,
            reservation_id=reservation.id,
            user_id=current_user.id,
            status_value="error",
            input_tokens=0,
            output_tokens=0,
            latency_ms=_elapsed_ms(started),
            estimated=True,
        )
        raise

    await _finish_usage(
        usage_store,
        reservation_id=reservation.id,
        user_id=current_user.id,
        status_value="ok",
        input_tokens=outcome.input_tokens,
        output_tokens=outcome.output_tokens,
        latency_ms=_elapsed_ms(started),
        estimated=False,
    )
    return normalized, outcome.spec.template, outcome.spec


async def _create_game(
    *,
    store: GameStore,
    user: CurrentUser,
    prompt: str,
    spec: GameSpec,
    template: GameTemplate,
    parent: Game | None = None,
    derivation: Derivation | None = None,
) -> Game:
    now = datetime.now(UTC)
    creator_name = clean_creator_name(user.name)
    for _ in range(MAX_SLUG_ATTEMPTS):
        record = Game(
            id=uuid4(),
            slug=make_slug(spec.title),
            user_id=user.id,
            creator_name=creator_name,
            title=spec.title,
            prompt=prompt,
            template=template,
            spec=spec.model_dump(mode="json"),
            status="draft",
            plays=0,
            likes=0,
            parent_game_id=parent.id if parent is not None else None,
            parent_slug=parent.slug if parent is not None else None,
            derivation=derivation,
            created_at=now,
            updated_at=now,
            published_at=None,
        )
        try:
            return await store.add(record)
        except GameSlugConflict:
            continue
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Could not allocate a unique share link. Try again.",
    )


async def _owned_game(store: GameStore, user_id: str, game_id: UUID) -> Game:
    record = await store.get_for_user(user_id, game_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Game not found.",
        )
    return record


@router.post("/generate", response_model=GameResponse, status_code=status.HTTP_201_CREATED)
async def generate_new_game(
    payload: GenerateGameRequest,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
    connection_store: ConnectionStoreDep,
    usage_store: UsageStoreDep,
    cipher: CipherDep,
    factory: FactoryDep,
) -> GameResponse:
    normalized, template, spec = await _run_generation(
        current_user=current_user,
        connection_id=payload.connection_id,
        idea=payload.prompt,
        template_hint=payload.template_hint,
        model=payload.model,
        connection_store=connection_store,
        usage_store=usage_store,
        cipher=cipher,
        factory=factory,
    )
    saved = await _create_game(
        store=game_store,
        user=current_user,
        prompt=normalized,
        spec=spec,
        template=template,
    )
    return GameResponse.from_record(saved)


@router.get("", response_model=GameListResponse)
async def list_my_games(
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 12,
    game_status: Annotated[GameStatus | None, Query(alias="status")] = None,
) -> GameListResponse:
    offset = (page - 1) * page_size
    games, total = await game_store.list_for_user(
        current_user.id,
        status=game_status,
        limit=page_size,
        offset=offset,
    )
    pages = math.ceil(total / page_size) if total else 0
    return GameListResponse(
        items=[GameResponse.from_record(game) for game in games],
        total=total,
        page=page,
        page_size=page_size,
        pages=pages,
    )


@router.get("/{game_id}", response_model=GameResponse)
async def get_my_game(
    game_id: UUID,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
) -> GameResponse:
    record = await _owned_game(game_store, current_user.id, game_id)
    return GameResponse.from_record(record)


@router.post("/{game_id}/tweak", response_model=GameResponse, status_code=status.HTTP_201_CREATED)
async def tweak_game(
    game_id: UUID,
    payload: TweakGameRequest,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
    connection_store: ConnectionStoreDep,
    usage_store: UsageStoreDep,
    cipher: CipherDep,
    factory: FactoryDep,
) -> GameResponse:
    parent = await _owned_game(game_store, current_user.id, game_id)
    if parent.status == "removed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Removed games cannot be tweaked.",
        )
    try:
        tweak = normalize_idea(payload.tweak)
    except PromptValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from None
    combined = f"{parent.prompt}\nChange requested: {tweak}"
    if len(combined) > MAX_PROMPT_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"The original prompt plus your tweak is longer than {MAX_PROMPT_LENGTH} "
                "characters. Use a shorter tweak."
            ),
        )
    template_hint: GameTemplate = (
        payload.template_hint
        if payload.template_hint is not None
        else cast(GameTemplate, parent.template)
    )
    normalized, template, spec = await _run_generation(
        current_user=current_user,
        connection_id=payload.connection_id,
        idea=combined,
        template_hint=template_hint,
        model=payload.model,
        connection_store=connection_store,
        usage_store=usage_store,
        cipher=cipher,
        factory=factory,
    )
    saved = await _create_game(
        store=game_store,
        user=current_user,
        prompt=normalized,
        spec=spec,
        template=template,
        parent=parent,
        derivation="tweak",
    )
    return GameResponse.from_record(saved)


@router.post("/{game_id}/publish", response_model=GameResponse)
async def publish_game(
    game_id: UUID,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
) -> GameResponse:
    record = await _owned_game(game_store, current_user.id, game_id)
    if record.status == "removed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Removed games cannot be published.",
        )
    if record.status != "published":
        now = datetime.now(UTC)
        record.status = "published"
        record.published_at = now
        record.updated_at = now
        record = await game_store.save(record)
    return GameResponse.from_record(record)


@router.post("/{game_id}/unpublish", response_model=GameResponse)
async def unpublish_game(
    game_id: UUID,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
) -> GameResponse:
    record = await _owned_game(game_store, current_user.id, game_id)
    if record.status == "removed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Removed games cannot be unpublished.",
        )
    if record.status != "published":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only published games can be unpublished.",
        )
    now = datetime.now(UTC)
    record.status = "unlisted"
    record.published_at = None
    record.updated_at = now
    record = await game_store.save(record)
    return GameResponse.from_record(record)


@router.delete("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_game(
    game_id: UUID,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
) -> Response:
    record = await _owned_game(game_store, current_user.id, game_id)
    if record.status != "removed":
        now = datetime.now(UTC)
        record.status = "removed"
        record.published_at = None
        record.updated_at = now
        await game_store.save(record)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@share_router.get("/{slug}", response_model=PublicGameResponse)
async def get_shared_game(slug: str, game_store: GameStoreDep) -> PublicGameResponse:
    record = await game_store.get_public_by_slug(slug)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Game not found.",
        )
    return PublicGameResponse.from_record(record)


@share_router.post("/{slug}/play", response_model=PlayCountResponse)
async def record_play(slug: str, game_store: GameStoreDep) -> PlayCountResponse:
    plays = await game_store.increment_plays(slug)
    if plays is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Game not found.",
        )
    return PlayCountResponse(slug=slug, plays=plays)


@share_router.post(
    "/{slug}/remix", response_model=GameResponse, status_code=status.HTTP_201_CREATED
)
async def remix_shared_game(
    slug: str,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
) -> GameResponse:
    source = await game_store.get_public_by_slug(slug)
    if source is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Game not found.",
        )
    source_spec = GAME_SPEC_ADAPTER.validate_python(source.spec)
    # Never copy the original owner's private prompt into a remixer's draft.
    remix_prompt = f"Remix of {source.title}"[:MAX_PROMPT_LENGTH]
    saved = await _create_game(
        store=game_store,
        user=current_user,
        prompt=remix_prompt,
        spec=source_spec,
        template=cast(GameTemplate, source.template),
        parent=source,
        derivation="remix",
    )
    return GameResponse.from_record(saved)
