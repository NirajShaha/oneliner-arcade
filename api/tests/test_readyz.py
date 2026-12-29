from fastapi.testclient import TestClient
from pytest import MonkeyPatch
from sqlalchemy.ext.asyncio import AsyncEngine

from app import db
from app.config import Settings
from app.main import create_app


def test_readyz_returns_200_when_database_is_available(monkeypatch: MonkeyPatch) -> None:
    async def fake_check_database(engine: AsyncEngine) -> bool:
        return True

    monkeypatch.setattr(db, "check_database", fake_check_database)
    client = TestClient(create_app(Settings(git_sha="abc1234")))

    response = client.get("/readyz")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ready",
        "database": "ok",
        "version": "abc1234",
    }


def test_readyz_returns_503_when_database_is_unavailable(monkeypatch: MonkeyPatch) -> None:
    async def fake_check_database(engine: AsyncEngine) -> bool:
        return False

    monkeypatch.setattr(db, "check_database", fake_check_database)
    client = TestClient(create_app(Settings(git_sha="abc1234")))

    response = client.get("/readyz")

    assert response.status_code == 503
    assert response.json() == {
        "status": "not_ready",
        "database": "unavailable",
        "version": "abc1234",
    }


def test_healthz_does_not_touch_the_database(monkeypatch: MonkeyPatch) -> None:
    async def fail_if_called(engine: AsyncEngine) -> bool:
        raise AssertionError("healthz must not call check_database")

    monkeypatch.setattr(db, "check_database", fail_if_called)
    client = TestClient(create_app(Settings()))

    response = client.get("/healthz")

    assert response.status_code == 200
