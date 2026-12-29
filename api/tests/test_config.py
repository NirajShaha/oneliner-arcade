from pytest import MonkeyPatch

from app.config import Settings


def test_settings_defaults_are_development_safe() -> None:
    settings = Settings(_env_file=None)

    assert settings.app_name == "OneLine Arcade API"
    assert settings.app_env == "development"
    assert settings.git_sha == "dev"


def test_settings_read_environment_overrides(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.setenv("GIT_SHA", "feed123")
    monkeypatch.setenv("APP_ENV", "test")

    settings = Settings(_env_file=None)

    assert settings.git_sha == "feed123"
    assert settings.app_env == "test"
