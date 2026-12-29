"""Game persistence: protocol + PostgreSQL implementation."""

from typing import Protocol
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Game

PUBLIC_GAME_STATUSES: tuple[str, ...] = ("published", "unlisted")


class GameSlugConflict(Exception):
    """Raised when a generated share slug is already taken (caller retries a new slug)."""


class GameStore(Protocol):
    async def add(self, game: Game) -> Game: ...

    async def get_for_user(self, user_id: str, game_id: UUID) -> Game | None: ...

    async def get_public_by_slug(self, slug: str) -> Game | None: ...

    async def list_for_user(
        self,
        user_id: str,
        *,
        status: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Game], int]: ...

    async def save(self, game: Game) -> Game: ...

    async def increment_plays(self, slug: str) -> int | None: ...


class SqlGameStore:
    """PostgreSQL game store; Alembic owns the ``games`` table."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, game: Game) -> Game:
        self._session.add(game)
        try:
            await self._session.flush()
            await self._session.refresh(game)
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise GameSlugConflict from None
        return game

    async def get_for_user(self, user_id: str, game_id: UUID) -> Game | None:
        result = await self._session.execute(
            select(Game).where(Game.id == game_id, Game.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def get_public_by_slug(self, slug: str) -> Game | None:
        result = await self._session.execute(
            select(Game).where(
                Game.slug == slug,
                Game.status.in_(PUBLIC_GAME_STATUSES),
            )
        )
        return result.scalar_one_or_none()

    async def list_for_user(
        self,
        user_id: str,
        *,
        status: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Game], int]:
        conditions = [Game.user_id == user_id]
        if status is None:
            conditions.append(Game.status != "removed")
        else:
            conditions.append(Game.status == status)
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
            .order_by(Game.created_at.desc(), Game.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars().all()), total

    async def save(self, game: Game) -> Game:
        try:
            await self._session.flush()
            await self._session.refresh(game)
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise GameSlugConflict from None
        return game

    async def increment_plays(self, slug: str) -> int | None:
        try:
            result = await self._session.execute(
                update(Game)
                .where(
                    Game.slug == slug,
                    Game.status.in_(PUBLIC_GAME_STATUSES),
                )
                .values(plays=Game.plays + 1)
                .returning(Game.plays)
            )
            new_plays = result.scalar_one_or_none()
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        return None if new_plays is None else int(new_plays)
