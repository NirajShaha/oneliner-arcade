from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncEngine

from app import connections, daily, db, games, usage
from app.auth import CurrentUser, JWKSource, JWKSProvider, get_current_user
from app.config import Settings, get_settings
from app.crypto import ConnectionCipher
from app.deps import ProviderFactory
from app.logging import configure_logging
from app.middleware import RequestContextMiddleware
from app.providers.registry import build_provider


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str
    version: str


class ReadyResponse(BaseModel):
    status: Literal["ready"] = "ready"
    database: Literal["ok"] = "ok"
    version: str


class NotReadyResponse(BaseModel):
    status: Literal["not_ready"] = "not_ready"
    database: Literal["unavailable"] = "unavailable"
    version: str


def get_engine(request: Request) -> AsyncEngine:
    engine: AsyncEngine = request.app.state.engine
    return engine


def _sanitize_validation_errors(errors: Sequence[Any]) -> list[dict[str, Any]]:
    """Never echo submitted API keys back in 422 responses."""
    sanitized: list[dict[str, Any]] = []
    for raw in errors:
        item: dict[str, Any] = dict(raw)
        location = item.get("loc", ())
        if isinstance(location, (list, tuple)) and any(str(part) == "api_key" for part in location):
            item.pop("input", None)
            item.pop("ctx", None)
            item["msg"] = "Invalid API key."
        sanitized.append(item)
    return sanitized


def create_app(
    settings: Settings | None = None,
    *,
    engine: AsyncEngine | None = None,
    jwks_source: JWKSource | None = None,
    connection_cipher: ConnectionCipher | None = None,
    provider_factory: ProviderFactory | None = None,
) -> FastAPI:
    """Build the FastAPI application.

    Accepting settings/engine/jwks_source/cipher/factory makes it easy to test
    different environments without touching process-wide state.
    """

    resolved = settings or get_settings()
    configure_logging(resolved.log_level)

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        yield
        await application.state.engine.dispose()

    application = FastAPI(
        title=resolved.app_name,
        version=resolved.app_version,
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )
    application.state.settings = resolved
    application.state.engine = engine or db.create_engine(
        resolved.database_url,
        resolved.db_connect_timeout_seconds,
    )
    application.state.session_factory = db.create_session_factory(application.state.engine)
    application.state.connection_cipher = connection_cipher or ConnectionCipher.from_encoded(
        resolved.connections_encryption_key
    )
    application.state.provider_factory = provider_factory or build_provider
    jwks_base = (resolved.better_auth_jwks_url or resolved.better_auth_url).rstrip("/")
    application.state.jwks_source = jwks_source or JWKSProvider(
        f"{jwks_base}/api/auth/jwks",
        cache_ttl_seconds=resolved.better_auth_jwks_cache_seconds,
        timeout_seconds=resolved.better_auth_jwks_timeout_seconds,
    )
    application.add_middleware(RequestContextMiddleware)

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        detail = _sanitize_validation_errors(exc.errors())
        return JSONResponse(
            status_code=422,
            content=jsonable_encoder({"detail": detail}),
        )

    @application.get("/healthz", response_model=HealthResponse, tags=["ops"])
    async def healthz() -> HealthResponse:
        return HealthResponse(service="oneliner-arcade-api", version=resolved.git_sha)

    @application.get(
        "/readyz",
        response_model=ReadyResponse,
        responses={503: {"model": NotReadyResponse}},
        tags=["ops"],
    )
    async def readyz(
        db_engine: Annotated[AsyncEngine, Depends(get_engine)],
    ) -> ReadyResponse | JSONResponse:
        if await db.check_database(db_engine):
            return ReadyResponse(version=resolved.git_sha)
        return JSONResponse(
            status_code=503,
            content=NotReadyResponse(version=resolved.git_sha).model_dump(),
        )

    @application.get("/api/me", response_model=CurrentUser, tags=["auth"])
    @application.get("/me", response_model=CurrentUser, include_in_schema=False)
    async def me(current_user: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
        return current_user

    application.include_router(connections.router)
    application.include_router(connections.providers_router)
    application.include_router(usage.router)
    application.include_router(games.router)
    application.include_router(games.share_router)
    application.include_router(daily.daily_router)
    application.include_router(daily.gallery_router)
    application.include_router(daily.leaderboard_router)
    application.include_router(daily.share_actions_router)

    return application


app = create_app()
