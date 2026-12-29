from typing import Protocol
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Connection


class ConnectionLabelConflict(Exception):
    """Raised when a user already has a connection with the same provider and label."""


class ConnectionStore(Protocol):
    async def list_for_user(self, user_id: str) -> list[Connection]: ...

    async def get_for_user(self, user_id: str, connection_id: UUID) -> Connection | None: ...

    async def add(self, connection: Connection) -> Connection: ...

    async def save(self, connection: Connection) -> Connection: ...

    async def delete(self, connection: Connection) -> None: ...


class SqlConnectionStore:
    """PostgreSQL-backed connection store (Alembic owns the `connections` table)."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_for_user(self, user_id: str) -> list[Connection]:
        result = await self._session.execute(
            select(Connection)
            .where(Connection.user_id == user_id)
            .order_by(Connection.created_at.desc(), Connection.id)
        )
        return list(result.scalars().all())

    async def get_for_user(self, user_id: str, connection_id: UUID) -> Connection | None:
        result = await self._session.execute(
            select(Connection).where(
                Connection.id == connection_id,
                Connection.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def add(self, connection: Connection) -> Connection:
        self._session.add(connection)
        try:
            await self._session.flush()
            await self._session.refresh(connection)
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise ConnectionLabelConflict from None
        return connection

    async def save(self, connection: Connection) -> Connection:
        try:
            await self._session.flush()
            await self._session.refresh(connection)
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            raise ConnectionLabelConflict from None
        return connection

    async def delete(self, connection: Connection) -> None:
        await self._session.delete(connection)
        await self._session.flush()
        await self._session.commit()
