from collections.abc import AsyncIterator
from typing import Annotated, Protocol

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.connection_store import ConnectionStore, SqlConnectionStore
from app.crypto import ConnectionCipher
from app.game_store import GameStore, SqlGameStore
from app.providers.base import Provider
from app.social_store import SocialStore, SqlSocialStore
from app.usage_store import SqlUsageStore, UsageStore


class ProviderFactory(Protocol):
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
    ) -> Provider: ...


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


def get_connection_store(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ConnectionStore:
    return SqlConnectionStore(session)


def get_connection_cipher(request: Request) -> ConnectionCipher:
    cipher: ConnectionCipher = request.app.state.connection_cipher
    return cipher


def get_provider_factory(request: Request) -> ProviderFactory:
    factory: ProviderFactory = request.app.state.provider_factory
    return factory


def get_usage_store(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> UsageStore:
    return SqlUsageStore(session)


def get_game_store(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> GameStore:
    return SqlGameStore(session)


def get_social_store(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SocialStore:
    return SqlSocialStore(session)
