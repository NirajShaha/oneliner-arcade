"""Daily theme board, gallery, leaderboard and share likes.

Public reads (no auth): daily board, gallery, leaderboard, share likes flow via
``POST /api/share/games/{slug}/like`` requiring auth. Submitting a game to
today's theme and voting require the authenticated user; submissions and votes
are only accepted for the current UTC date while it is active.
"""

import math
import re
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict

from app.auth import CurrentUser, get_current_user
from app.daily_logic import theme_for_date, utc_today
from app.deps import get_game_store, get_social_store
from app.game_spec import GameTemplate
from app.game_store import GameStore
from app.games import PublicGameResponse
from app.models import Game, GameSubmission
from app.social_store import (
    DailyEntryRecord,
    DailySubmissionConflict,
    GallerySort,
    SocialStore,
)

daily_router = APIRouter(prefix="/api/daily", tags=["daily"])
gallery_router = APIRouter(prefix="/api/gallery", tags=["gallery"])
leaderboard_router = APIRouter(prefix="/api/leaderboard", tags=["leaderboard"])
share_actions_router = APIRouter(prefix="/api/share/games", tags=["share"])

_SEARCH_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f\s]+")

CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
SocialStoreDep = Annotated[SocialStore, Depends(get_social_store)]
GameStoreDep = Annotated[GameStore, Depends(get_game_store)]


class DailyEntryResponse(BaseModel):
    rank: int
    votes: int
    submitted_at: datetime
    game: PublicGameResponse


class DailyThemeResponse(BaseModel):
    date: date
    theme: str
    description: str
    active: bool
    voting_open: bool
    entries: list[DailyEntryResponse]
    total: int
    limit: int
    offset: int


class DailySubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    game_id: UUID


class DailySubmissionResponse(BaseModel):
    theme_date: date
    theme: str
    game_id: UUID
    created_at: datetime


class VoteToggleResponse(BaseModel):
    theme_date: date
    game_id: UUID
    voted: bool
    votes: int


class SlugVoteToggleResponse(BaseModel):
    theme_date: date
    slug: str
    voted: bool
    votes: int


class LikeToggleResponse(BaseModel):
    slug: str
    liked: bool
    likes: int


class GalleryResponse(BaseModel):
    items: list[PublicGameResponse]
    total: int
    page: int
    page_size: int
    pages: int
    template: GameTemplate | None
    sort: Literal["newest", "top", "plays"]
    q: str | None


class LeaderboardEntryResponse(BaseModel):
    rank: int
    game: PublicGameResponse


class LeaderboardResponse(BaseModel):
    items: list[LeaderboardEntryResponse]
    total: int
    page: int
    page_size: int
    pages: int


def _daily_response(
    *,
    theme_date: date,
    theme_text: str,
    description: str,
    active: bool,
    voting_open: bool,
    entries: list[DailyEntryRecord],
    total: int,
    limit: int,
    offset: int,
) -> DailyThemeResponse:
    return DailyThemeResponse(
        date=theme_date,
        theme=theme_text,
        description=description,
        active=active,
        voting_open=voting_open,
        entries=[
            DailyEntryResponse(
                rank=offset + index + 1,
                votes=record.votes,
                submitted_at=record.submitted_at,
                game=PublicGameResponse.from_record(record.game),
            )
            for index, record in enumerate(entries)
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


@daily_router.get("", response_model=DailyThemeResponse)
async def get_today_daily(
    social_store: SocialStoreDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DailyThemeResponse:
    today = utc_today()
    theme = await social_store.ensure_daily_theme(today)
    entries, total = await social_store.list_daily_entries(
        today,
        limit=limit,
        offset=offset,
    )
    return _daily_response(
        theme_date=today,
        theme_text=theme.theme,
        description=theme.description,
        active=theme.active,
        voting_open=theme.active,
        entries=entries,
        total=total,
        limit=limit,
        offset=offset,
    )


@daily_router.get("/{theme_date}", response_model=DailyThemeResponse)
async def get_daily_by_date(
    theme_date: date,
    social_store: SocialStoreDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DailyThemeResponse:
    today = utc_today()
    if theme_date > today:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Daily theme not found.",
        )
    row = await social_store.get_daily_theme(theme_date)
    if row is None:
        seed = theme_for_date(theme_date)
        theme_text = seed.theme
        description = seed.description
        active = True
    else:
        theme_text = row.theme
        description = row.description
        active = row.active
    entries, total = await social_store.list_daily_entries(
        theme_date,
        limit=limit,
        offset=offset,
    )
    return _daily_response(
        theme_date=theme_date,
        theme_text=theme_text,
        description=description,
        active=active,
        voting_open=theme_date == today and active,
        entries=entries,
        total=total,
        limit=limit,
        offset=offset,
    )


@daily_router.post(
    "/{theme_date}/submit",
    response_model=DailySubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_daily_game(
    theme_date: date,
    payload: DailySubmitRequest,
    current_user: CurrentUserDep,
    game_store: GameStoreDep,
    social_store: SocialStoreDep,
) -> DailySubmissionResponse:
    if theme_date != utc_today():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Submissions are closed for this daily theme.",
        )
    theme = await social_store.ensure_daily_theme(theme_date)
    if not theme.active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This daily theme is not accepting submissions.",
        )
    game = await game_store.get_for_user(current_user.id, payload.game_id)
    if game is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Game not found.",
        )
    if game.status != "published":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Publish the game before submitting it to the daily theme.",
        )
    try:
        submission = await social_store.submit_daily_game(
            theme_date=theme_date,
            game_id=game.id,
            user_id=current_user.id,
            now=datetime.now(UTC),
        )
    except DailySubmissionConflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already submitted a game for this daily theme.",
        ) from None
    return DailySubmissionResponse(
        theme_date=theme.date,
        theme=theme.theme,
        game_id=submission.game_id,
        created_at=submission.created_at,
    )


async def _require_voting_open(theme_date: date, social_store: SocialStore) -> None:
    if theme_date != utc_today():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Voting is closed for this daily theme.",
        )
    theme = await social_store.get_daily_theme(theme_date)
    if theme is not None and not theme.active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Voting is closed for this daily theme.",
        )


async def _toggle_submitted_vote(
    *,
    theme_date: date,
    pair: tuple[GameSubmission, Game] | None,
    current_user: CurrentUser,
    social_store: SocialStore,
) -> tuple[str, bool, int]:
    if pair is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Submitted game not found for this daily theme.",
        )
    _, game = pair
    if game.status != "published":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Submitted game not found for this daily theme.",
        )
    if game.user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot vote for your own game.",
        )
    voted, votes = await social_store.toggle_vote(
        theme_date=theme_date,
        game_id=game.id,
        user_id=current_user.id,
        now=datetime.now(UTC),
    )
    return game.slug, voted, votes


@daily_router.post("/{theme_date}/games/{game_id}/vote", response_model=VoteToggleResponse)
async def toggle_daily_vote(
    theme_date: date,
    game_id: UUID,
    current_user: CurrentUserDep,
    social_store: SocialStoreDep,
) -> VoteToggleResponse:
    await _require_voting_open(theme_date, social_store)
    pair = await social_store.get_daily_submission(theme_date, game_id)
    _slug, voted, votes = await _toggle_submitted_vote(
        theme_date=theme_date,
        pair=pair,
        current_user=current_user,
        social_store=social_store,
    )
    return VoteToggleResponse(
        theme_date=theme_date,
        game_id=game_id,
        voted=voted,
        votes=votes,
    )


@daily_router.post(
    "/{theme_date}/games/by-slug/{slug}/vote",
    response_model=SlugVoteToggleResponse,
)
async def toggle_daily_vote_by_slug(
    theme_date: date,
    slug: str,
    current_user: CurrentUserDep,
    social_store: SocialStoreDep,
) -> SlugVoteToggleResponse:
    await _require_voting_open(theme_date, social_store)
    pair = await social_store.get_daily_submission_by_slug(theme_date, slug)
    game_slug, voted, votes = await _toggle_submitted_vote(
        theme_date=theme_date,
        pair=pair,
        current_user=current_user,
        social_store=social_store,
    )
    return SlugVoteToggleResponse(
        theme_date=theme_date,
        slug=game_slug,
        voted=voted,
        votes=votes,
    )


@gallery_router.get("", response_model=GalleryResponse)
async def list_gallery(
    social_store: SocialStoreDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=24)] = 12,
    template: GameTemplate | None = None,
    sort: GallerySort = "newest",
    q: Annotated[str | None, Query(max_length=60)] = None,
) -> GalleryResponse:
    cleaned_q = _SEARCH_CONTROL_RE.sub(" ", q).strip() if q is not None else ""
    search_q = cleaned_q or None
    games, total = await social_store.list_gallery(
        template=template,
        q=search_q,
        sort=sort,
        limit=page_size,
        offset=(page - 1) * page_size,
    )
    pages = math.ceil(total / page_size) if total else 0
    return GalleryResponse(
        items=[PublicGameResponse.from_record(game) for game in games],
        total=total,
        page=page,
        page_size=page_size,
        pages=pages,
        template=template,
        sort=sort,
        q=search_q,
    )


@leaderboard_router.get("", response_model=LeaderboardResponse)
async def get_leaderboard(
    social_store: SocialStoreDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> LeaderboardResponse:
    offset = (page - 1) * page_size
    games, total = await social_store.list_top_games(limit=page_size, offset=offset)
    pages = math.ceil(total / page_size) if total else 0
    return LeaderboardResponse(
        items=[
            LeaderboardEntryResponse(
                rank=offset + index + 1,
                game=PublicGameResponse.from_record(game),
            )
            for index, game in enumerate(games)
        ],
        total=total,
        page=page,
        page_size=page_size,
        pages=pages,
    )


@share_actions_router.post("/{slug}/like", response_model=LikeToggleResponse)
async def toggle_game_like(
    slug: str,
    current_user: CurrentUserDep,
    social_store: SocialStoreDep,
) -> LikeToggleResponse:
    outcome = await social_store.toggle_like(
        user_id=current_user.id,
        slug=slug,
        now=datetime.now(UTC),
    )
    if outcome is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Game not found.",
        )
    liked, likes = outcome
    return LikeToggleResponse(slug=slug, liked=liked, likes=likes)
