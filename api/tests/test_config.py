from pytest import MonkeyPatch

from app.config import Settings


def test_settings_defaults_are_development_safe() -> None:
    settings = Settings(_env_file=None)

    assert settings.app_name == "OneLine Arcade API"
    assert settings.app_env == "development"
    assert settings.git_sha == "dev"
    assert settings.database_url == "postgresql+asyncpg://arcade:arcade@localhost:5432/arcade"
    assert settings.db_connect_timeout_seconds == 3.0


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
