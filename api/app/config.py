from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables or `.env`."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "OneLine Arcade API"
    app_version: str = "0.1.0"
    app_env: str = "development"
    git_sha: str = "dev"
    log_level: str = "INFO"
    database_url: str = "postgresql+asyncpg://arcade:arcade@localhost:5432/arcade"
    db_connect_timeout_seconds: float = 3.0
    better_auth_url: str = "http://localhost:3000"
    better_auth_jwks_cache_seconds: float = 300.0
    better_auth_jwks_timeout_seconds: float = 5.0
    # Local-dev default only: base64 of 32 bytes. Set a real random key in production.
    connections_encryption_key: str = "b25lbGluZXItYXJjYWRlLWxvY2FsLWRldi1rZXkhISE="


@lru_cache
def get_settings() -> Settings:
    return Settings()
