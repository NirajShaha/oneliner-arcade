from dataclasses import dataclass
from typing import Protocol

from app.prompt_builder import GamePrompt

MAX_TOKENS_LIMIT = 8192


@dataclass(frozen=True)
class ProviderRequest:
    prompt: GamePrompt
    model: str | None = None
    max_tokens: int | None = None


def effective_max_tokens(default: int, requested: int | None) -> int:
    """Clamp a per-request output cap so callers cannot ask for unbounded output."""
    if requested is None:
        return default
    return max(1, min(requested, MAX_TOKENS_LIMIT))


@dataclass(frozen=True)
class ProviderResult:
    text: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    latency_ms: int = 0


class ProviderError(Exception):
    """Normalized provider failure that never includes secret material."""

    def __init__(
        self, message: str, *, code: str = "provider_error", retryable: bool = False
    ) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable


class Provider(Protocol):
    name: str

    async def generate(self, request: ProviderRequest) -> ProviderResult: ...
