import asyncio
import os
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app.auth import get_current_user
from app.config import Settings
from app.crypto import ConnectionCipher, EncryptedSecret, connection_aad
from app.db import create_engine, create_session_factory
from app.main import create_app
from app.models import Connection
from tests.test_connections import (
    RecordingFactory,
    _current_user_from_header,
    headers,
    payload,
)

pytestmark = pytest.mark.skipif(
    os.getenv("RUN_DB_TESTS") != "1",
    reason="set RUN_DB_TESTS=1 and start PostgreSQL to run database tests",
)

PG_KEY = "unit-test-" + "postgres-abcd"
ROTATED_KEY = "unit-test-" + "postgres-wxyz"


async def _read_row(
    settings: Settings,
    connection_id: UUID,
) -> tuple[bytes, bytes, str, str, str] | None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            result = await session.execute(select(Connection).where(Connection.id == connection_id))
            row = result.scalar_one_or_none()
            if row is None:
                return None
            return (
                bytes(row.encrypted_key),
                bytes(row.key_nonce),
                row.key_last4,
                row.provider,
                row.user_id,
            )
    finally:
        await engine.dispose()


async def _delete_user_rows(settings: Settings, user_ids: list[str]) -> None:
    engine = create_engine(settings.database_url)
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            await session.execute(delete(Connection).where(Connection.user_id.in_(user_ids)))
            await session.commit()
    finally:
        await engine.dispose()


def test_connections_encryption_and_crud_against_real_postgres() -> None:
    settings = Settings(_env_file=None)
    cipher = ConnectionCipher.from_encoded(settings.connections_encryption_key)
    owner = f"pg-owner-{uuid4()}"
    other_user = f"pg-other-{uuid4()}"
    factory = RecordingFactory()
    app = create_app(
        settings,
        connection_cipher=cipher,
        provider_factory=factory,
    )
    app.dependency_overrides[get_current_user] = _current_user_from_header

    try:
        with TestClient(app) as client:
            created = client.post(
                "/api/connections",
                json=payload(api_key=PG_KEY),
                headers=headers(owner),
            )
            assert created.status_code == 201, created.text
            data = created.json()
            connection_id = UUID(data["id"])
            assert data["api_key_masked"] == "••••abcd"
            assert data["status"] == "untested"
            assert PG_KEY not in created.text

            row = asyncio.run(_read_row(settings, connection_id))
            assert row is not None
            ciphertext, nonce, last4, provider, stored_user = row
            assert PG_KEY.encode() not in ciphertext
            assert last4 == "abcd"
            assert provider == "openai"
            assert stored_user == owner
            aad = connection_aad(
                user_id=owner,
                connection_id=str(connection_id),
                provider="openai",
            )
            assert (
                cipher.decrypt(
                    EncryptedSecret(ciphertext=ciphertext, nonce=nonce),
                    aad=aad,
                )
                == PG_KEY
            )

            listed = client.get("/api/connections", headers=headers(owner))
            assert [item["id"] for item in listed.json()] == [str(connection_id)]
            assert PG_KEY not in listed.text
            assert client.get("/api/connections", headers=headers(other_user)).json() == []
            assert (
                client.get(
                    f"/api/connections/{connection_id}",
                    headers=headers(other_user),
                ).status_code
                == 404
            )

            duplicate = client.post(
                "/api/connections",
                json=payload(api_key=PG_KEY),
                headers=headers(owner),
            )
            assert duplicate.status_code == 409

            rotated = client.patch(
                f"/api/connections/{connection_id}",
                json={"api_key": ROTATED_KEY, "label": "Rotated"},
                headers=headers(owner),
            )
            assert rotated.status_code == 200
            assert rotated.json()["api_key_masked"] == "••••wxyz"
            assert ROTATED_KEY not in rotated.text
            rotated_row = asyncio.run(_read_row(settings, connection_id))
            assert rotated_row is not None
            new_ciphertext, new_nonce, new_last4, _, _ = rotated_row
            assert new_ciphertext != ciphertext
            assert new_nonce != nonce
            assert new_last4 == "wxyz"
            assert (
                cipher.decrypt(
                    EncryptedSecret(ciphertext=new_ciphertext, nonce=new_nonce),
                    aad=aad,
                )
                == ROTATED_KEY
            )

            tested = client.post(
                f"/api/connections/{connection_id}/test",
                headers=headers(owner),
            )
            assert tested.status_code == 200
            assert tested.json()["ok"] is True
            assert tested.json()["model"] == "gpt-5.4-mini"
            assert len(factory.calls) == 1
            assert factory.calls[0].api_key == ROTATED_KEY
            assert factory.calls[0].session_id == str(connection_id)
            assert ROTATED_KEY not in tested.text
            state = client.get(
                f"/api/connections/{connection_id}",
                headers=headers(owner),
            ).json()
            assert state["status"] == "ok"
            assert state["label"] == "Rotated"
            assert state["last_tested_at"] is not None

            deleted = client.delete(
                f"/api/connections/{connection_id}",
                headers=headers(owner),
            )
            assert deleted.status_code == 204
            assert asyncio.run(_read_row(settings, connection_id)) is None
            assert (
                client.delete(
                    f"/api/connections/{connection_id}",
                    headers=headers(owner),
                ).status_code
                == 404
            )
    finally:
        asyncio.run(_delete_user_rows(settings, [owner, other_user]))
