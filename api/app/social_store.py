"""Social loop persistence: daily themes, submissions, votes and likes."""

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal, Protocol
from uuid import UUID, uuid4

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.daily_logic import theme_for_date
from app.game_store import PUBLIC_GAME_STATUSES
from app.models import DailyTheme, Game, GameLike, GameSubmission, Vote

GallerySort = Literal["newest", "top", "plays"]


class DailySubmissionConflict(Exception):
    """Raised when the user (or game) already has a submission for that daily theme."""


@dataclass(frozen=True)
class DailyEntryRecord:
    game: Game
    votes: int
    submitted_at: datetime


class SocialStore(Protocol):
    async def ensure_daily_theme(self, day: date) -> DailyTheme: ...

    async def get_daily_theme(self, day: date) -> DailyTheme | None: ...

    async def submit_daily_game(
        self,
        *,
        theme_date: date,
        game_id: UUID,
        user_id: str,
        now: datetime,
    ) -> GameSubmission: ...

    async def get_daily_submission(
        self,
        theme_date: date,
        game_id: UUID,
    ) -> tuple[GameSubmission, Game] | None: ...

    async def get_daily_submission_by_slug(
        self,
        theme_date: date,
        slug: str,
    ) -> tuple[GameSubmission, Game] | None: ...

    async def list_daily_entries(
        self,
        theme_date: date,
        *,
        limit: int,
        offset: int,
    ) -> tuple[list[DailyEntryRecord], int]: ...

    async def toggle_vote(
        self,
        *,
        theme_date: date,
        game_id: UUID,
        user_id: str,
        now: datetime,
    ) -> tuple[bool, int]: ...

    async def toggle_like(
        self,
        *,
        user_id: str,
        slug: str,
        now: datetime,
    ) -> tuple[bool, int] | None: ...

    async def list_gallery(
        self,
        *,
        template: str | None,
        q: str | None,
        sort: GallerySort,
        limit: int,
        offset: int,
    ) -> tuple[list[Game], int]: ...

    async def list_top_games(self, *, limit: int, offset: int) -> tuple[list[Game], int]: ...


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _gallery_order(sort: GallerySort) -> tuple[Any, ...]:
    if sort == "top":
        return (
            Game.likes.desc(),
            Game.plays.desc(),
            Game.published_at.desc().nullslast(),
            Game.id.desc(),
        )
    if sort == "plays":
        return (
            Game.plays.desc(),
            Game.published_at.desc().nullslast(),
            Game.id.desc(),
        )
    return (Game.published_at.desc().nullslast(), Game.id.desc())


class SqlSocialStore:
    """PostgreSQL social store; Alembic owns the tables from ``0005_daily_gallery``."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_daily_theme(self, day: date) -> DailyTheme | None:
        result = await self._session.execute(select(DailyTheme).where(DailyTheme.date == day))
        return result.scalar_one_or_none()

    async def ensure_daily_theme(self, day: date) -> DailyTheme:
        existing = await self.get_daily_theme(day)
        if existing is not None:
            return existing
        seed = theme_for_date(day)
        try:
            await self._session.execute(
                pg_insert(DailyTheme)
                .values(
                    date=day,
                    theme=seed.theme,
                    description=seed.description,
                    active=True,
                )
                .on_conflict_do_nothing(index_elements=["date"])
            )
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        created = await self.get_daily_theme(day)
        if created is None:
            raise RuntimeError("Daily theme could not be created.")
        return created

    async def submit_daily_game(
        self,
        *,
        theme_date: date,
        game_id: UUID,
        user_id: str,
        now: datetime,
    ) -> GameSubmission:
        submission = GameSubmission(
            id=uuid4(),
            theme_date=theme_date,
            game_id=game_id,
            user_id=user_id,
            created_at=now,
        )
        self._session.add(submission)
        try:
            await self._session.flush()
            await self._session.refresh(submission)
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise DailySubmissionConflict from None
        return submission

    async def get_daily_submission(
        self,
        theme_date: date,
        game_id: UUID,
    ) -> tuple[GameSubmission, Game] | None:
        result = await self._session.execute(
            select(GameSubmission, Game)
            .join(Game, Game.id == GameSubmission.game_id)
            .where(
                GameSubmission.theme_date == theme_date,
                GameSubmission.game_id == game_id,
            )
        )
        row = result.first()
        if row is None:
            return None
        return row[0], row[1]

    async def get_daily_submission_by_slug(
        self,
        theme_date: date,
        slug: str,
    ) -> tuple[GameSubmission, Game] | None:
        result = await self._session.execute(
            select(GameSubmission, Game)
            .join(Game, Game.id == GameSubmission.game_id)
            .where(
                GameSubmission.theme_date == theme_date,
                Game.slug == slug,
            )
        )
        row = result.first()
        if row is None:
            return None
        return row[0], row[1]

    async def list_daily_entries(
        self,
        theme_date: date,
        *,
        limit: int,
        offset: int,
    ) -> tuple[list[DailyEntryRecord], int]:
        vote_count = (
            select(func.count())
            .select_from(Vote)
            .where(
                Vote.theme_date == theme_date,
                Vote.game_id == GameSubmission.game_id,
            )
            .correlate(GameSubmission)
            .scalar_subquery()
        )
        conditions = [
            GameSubmission.theme_date == theme_date,
            Game.status == "published",
        ]
        total = int(
            (
                await self._session.execute(
                    select(func.count())
                    .select_from(GameSubmission)
                    .join(Game, Game.id == GameSubmission.game_id)
                    .where(*conditions)
                )
            ).scalar_one()
        )
        result = await self._session.execute(
            select(Game, vote_count.label("votes"), GameSubmission.created_at)
            .join(GameSubmission, GameSubmission.game_id == Game.id)
            .where(*conditions)
            .order_by(
                vote_count.desc(),
                GameSubmission.created_at.asc(),
                GameSubmission.id.asc(),
            )
            .limit(limit)
            .offset(offset)
        )
        entries = [
            DailyEntryRecord(
                game=row[0],
                votes=int(row[1]),
                submitted_at=row[2],
            )
            for row in result.all()
        ]
        return entries, total

    async def toggle_vote(
        self,
        *,
        theme_date: date,
        game_id: UUID,
        user_id: str,
        now: datetime,
    ) -> tuple[bool, int]:
        try:
            inserted = await self._session.execute(
                pg_insert(Vote)
                .values(
                    id=uuid4(),
                    theme_date=theme_date,
                    game_id=game_id,
                    user_id=user_id,
                    created_at=now,
                )
                .on_conflict_do_nothing(index_elements=["theme_date", "game_id", "user_id"])
                .returning(Vote.id)
            )
            inserted_id = inserted.scalar_one_or_none()
            if inserted_id is not None:
                voted = True
            else:
                await self._session.execute(
                    delete(Vote).where(
                        Vote.theme_date == theme_date,
                        Vote.game_id == game_id,
                        Vote.user_id == user_id,
                    )
                )
                voted = False
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        votes = int(
            (
                await self._session.execute(
                    select(func.count())
                    .select_from(Vote)
                    .where(Vote.theme_date == theme_date, Vote.game_id == game_id)
                )
            ).scalar_one()
        )
        return voted, votes

    async def toggle_like(
        self,
        *,
        user_id: str,
        slug: str,
        now: datetime,
    ) -> tuple[bool, int] | None:
        result = await self._session.execute(
            select(Game).where(
                Game.slug == slug,
                Game.status.in_(PUBLIC_GAME_STATUSES),
            )
        )
        game = result.scalar_one_or_none()
        if game is None:
            return None
        try:
            inserted = await self._session.execute(
                pg_insert(GameLike)
                .values(
                    id=uuid4(),
                    game_id=game.id,
                    user_id=user_id,
                    created_at=now,
                )
                .on_conflict_do_nothing(index_elements=["game_id", "user_id"])
                .returning(GameLike.id)
            )
            inserted_id = inserted.scalar_one_or_none()
            if inserted_id is not None:
                await self._session.execute(
                    update(Game).where(Game.id == game.id).values(likes=Game.likes + 1)
                )
                liked = True
            else:
                await self._session.execute(
                    delete(GameLike).where(
                        GameLike.game_id == game.id,
                        GameLike.user_id == user_id,
                    )
                )
                await self._session.execute(
                    update(Game)
                    .where(Game.id == game.id, Game.likes > 0)
                    .values(likes=Game.likes - 1)
                )
                liked = False
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        likes = int(
            (await self._session.execute(select(Game.likes).where(Game.id == game.id))).scalar_one()
        )
        return liked, likes

    async def list_gallery(
        self,
        *,
        template: str | None,
        q: str | None,
        sort: GallerySort,
        limit: int,
        offset: int,
    ) -> tuple[list[Game], int]:
        conditions: list[Any] = [Game.status == "published"]
        if template is not None:
            conditions.append(Game.template == template)
        if q is not None:
            pattern = f"%{_escape_like(q)}%"
            tagline = func.jsonb_extract_path_text(Game.spec, "tagline")
            conditions.append(
                or_(
                    Game.title.ilike(pattern, escape="\\"),
                    Game.creator_name.ilike(pattern, escape="\\"),
                    tagline.ilike(pattern, escape="\\"),
                )
            )
        total = int(
            (
                await self._session.execute(
                    select(func.count()).select_from(Game).where(*conditions)
                )
            ).scalar_one()
        )
        result = await self._session.execute(
            select(Game)
            .where(*conditions)
            .order_by(*_gallery_order(sort))
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars().all()), total

    async def list_top_games(self, *, limit: int, offset: int) -> tuple[list[Game], int]:
        conditions = [Game.status == "published"]
        total = int(
            (
                await self._session.execute(
                    select(func.count()).select_from(Game).where(*conditions)
                )
            ).scalar_one()
        )
        result = await self._session.execute(
            select(Game)
            .where(*conditions)
            .order_by(*_gallery_order("top"))
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars().all()), total
