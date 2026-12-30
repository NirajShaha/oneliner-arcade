import base64
from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Local-dev default only (base64 of 32 bytes). Rejected when APP_ENV=production.
LOCAL_DEV_FALLBACK = base64.b64encode(b"oneliner-arcade-local-dev-key!!!").decode("ascii")


def normalize_async_database_url(value: str) -> str:
    """Turn a hosted Postgres URL (e.g. Neon) into an asyncpg SQLAlchemy URL.

    Neon hands out `postgresql://...?sslmode=require&channel_binding=require`.
    SQLAlchemy's asyncpg dialect needs `postgresql+asyncpg://` and the libpq-only
    parameters `sslmode`/`channel_binding` replaced with asyncpg's `ssl`.
    Local URLs are returned unchanged.
    """

    if value.startswith("postgres://"):
        value = "postgresql+asyncpg://" + value[len("postgres://") :]
    elif value.startswith("postgresql://"):
        value = "postgresql+asyncpg://" + value[len("postgresql://") :]
    if "?" not in value:
        return value

    parts = urlsplit(value)
    params: list[tuple[str, str]] = []
    for key, raw in parse_qsl(parts.query, keep_blank_values=True):
        if key == "channel_binding":
            continue
        if key == "sslmode":
            key = "ssl"
        params.append((key, raw))
    return urlunsplit(parts._replace(query=urlencode(params)))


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
    # Optional internal base URL for fetching JWKS (e.g. http://web:3000 inside
    # Docker Compose while BETTER_AUTH_URL stays the public issuer/audience).
    better_auth_jwks_url: str | None = None
    better_auth_jwks_cache_seconds: float = 300.0
    better_auth_jwks_timeout_seconds: float = 5.0
    # Local-dev default only: base64 of 32 bytes. Set a real random key in production.
    connections_encryption_key: str = LOCAL_DEV_FALLBACK

    @field_validator("database_url")
    @classmethod
    def _normalize_database_url(cls, value: str) -> str:
        return normalize_async_database_url(value)

    @model_validator(mode="after")
    def _reject_dev_key_in_production(self) -> "Settings":
        if (
            self.app_env.strip().lower() == "production"
            and self.connections_encryption_key == LOCAL_DEV_FALLBACK
        ):
            raise ValueError(
                "CONNECTIONS_ENCRYPTION_KEY must be set to a real key when APP_ENV=production"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
