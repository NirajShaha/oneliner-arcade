from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_healthz_returns_service_and_version() -> None:
    client = TestClient(create_app(Settings(git_sha="abc1234")))

    response = client.get("/healthz")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "oneliner-arcade-api",
        "version": "abc1234",
    }


def test_openapi_schema_is_available() -> None:
    client = TestClient(create_app(Settings()))

    response = client.get("/openapi.json")

    assert response.status_code == 200
    payload = response.json()
    assert payload["info"]["title"] == "OneLine Arcade API"
    assert "/healthz" in payload["paths"]
