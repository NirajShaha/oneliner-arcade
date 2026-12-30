import base64

import pytest
from pydantic import ValidationError
from pytest import MonkeyPatch

from app.config import Settings, normalize_async_database_url


def test_settings_defaults_are_development_safe() -> None:
    settings = Settings(_env_file=None)

    assert settings.app_name == "OneLine Arcade API"
    assert settings.app_env == "development"
    assert settings.git_sha == "dev"
    assert settings.database_url == "postgresql+asyncpg://arcade:arcade@localhost:5432/arcade"
    assert settings.db_connect_timeout_seconds == 3.0
    assert settings.better_auth_jwks_url is None


def test_settings_read_environment_overrides(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.setenv("GIT_SHA", "feed123")
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("DATABASE_URL", "postgresql+asyncpg://user:pass@db:5432/testdb")
    monkeypatch.setenv("DB_CONNECT_TIMEOUT_SECONDS", "1.5")

    settings = Settings(_env_file=None)

    assert settings.git_sha == "feed123"
    assert settings.app_env == "test"
    assert settings.database_url == "postgresql+asyncpg://user:pass@db:5432/testdb"
    assert settings.db_connect_timeout_seconds == 1.5


def test_database_url_normalizes_hosted_postgres_url() -> None:
    assert (
        normalize_async_database_url(
            "postgresql://user:pass@ep-demo.neon.tech/neondb?sslmode=require&channel_binding=require"
        )
        == "postgresql+asyncpg://user:pass@ep-demo.neon.tech/neondb?ssl=require"
    )
    assert (
        normalize_async_database_url("postgres://user:pass@host/db")
        == "postgresql+asyncpg://user:pass@host/db"
    )
    assert (
        normalize_async_database_url("postgresql+asyncpg://arcade:arcade@localhost:5432/arcade")
        == "postgresql+asyncpg://arcade:arcade@localhost:5432/arcade"
    )


def test_settings_normalize_database_url_from_environment(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://user:pass@ep-demo.neon.tech/neondb?sslmode=require&channel_binding=require",
    )

    settings = Settings(_env_file=None)

    assert (
        settings.database_url
        == "postgresql+asyncpg://user:pass@ep-demo.neon.tech/neondb?ssl=require"
    )


def test_production_requires_real_encryption_key() -> None:
    with pytest.raises(ValidationError, match="CONNECTIONS_ENCRYPTION_KEY"):
        Settings(_env_file=None, app_env="production")

    test_key = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode("ascii")
    settings = Settings(
        _env_file=None,
        app_env="production",
        connections_encryption_key=test_key,
    )
    assert settings.app_env == "production"
