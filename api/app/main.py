from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

from app.config import Settings, get_settings


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str
    version: str


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the FastAPI application.

    Accepting settings makes it easy to test different environments without
    touching process-wide environment variables.
    """

    resolved = settings or get_settings()
    application = FastAPI(
        title=resolved.app_name,
        version=resolved.app_version,
        docs_url="/docs",
        redoc_url="/redoc",
    )
    application.state.settings = resolved

    @application.get("/healthz", response_model=HealthResponse, tags=["ops"])
    def healthz() -> HealthResponse:
        return HealthResponse(service="oneliner-arcade-api", version=resolved.git_sha)

    return application


app = create_app()
