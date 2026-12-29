from typing import Literal

import httpx

from app.providers.base import (
    ProviderError,
    ProviderRequest,
    ProviderResult,
    effective_max_tokens,
)
from app.providers.common import as_token_count, post_json


class AnthropicMessagesProvider:
    """Adapter for Anthropic Messages API (native Claude and Command Code /messages)."""

    def __init__(
        self,
        *,
        name: str = "anthropic",
        base_url: str = "https://api.anthropic.com/v1",
        api_key: str,
        default_model: str | None = None,
        display_name: str = "Anthropic",
        auth_mode: Literal["x-api-key", "bearer"] = "x-api-key",
        anthropic_version: str = "2023-06-01",
        extra_headers: dict[str, str] | None = None,
        timeout: float = 45.0,
        temperature: float = 0.7,
        max_tokens: int = 2500,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.name = name
        self._base_url = base_url.strip().rstrip("/")
        if self._base_url.endswith("/messages"):
            self._base_url = self._base_url[: -len("/messages")].rstrip("/")
        self._api_key = api_key
        self._default_model = default_model
        self._display_name = display_name
        self._auth_mode = auth_mode
        self._anthropic_version = anthropic_version
        self._extra_headers = dict(extra_headers or {})
        self._timeout = timeout
        self._temperature = temperature
        self._max_tokens = max_tokens
        self._transport = transport

    def __repr__(self) -> str:
        return f"AnthropicMessagesProvider(name={self.name!r}, base_url={self._base_url!r})"

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        model = request.model or self._default_model
        if not model:
            raise ProviderError("No model selected for this provider.", code="config_error")
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "anthropic-version": self._anthropic_version,
            **self._extra_headers,
        }
        if self._auth_mode == "bearer":
            headers["Authorization"] = f"Bearer {self._api_key}"
        else:
            headers["x-api-key"] = self._api_key
        payload: dict[str, object] = {
            "model": model,
            "max_tokens": effective_max_tokens(self._max_tokens, request.max_tokens),
            "temperature": self._temperature,
            "system": request.prompt.system,
            "messages": [{"role": "user", "content": request.prompt.user}],
        }
        data = await post_json(
            provider=self._display_name,
            url=f"{self._base_url}/messages",
            headers=headers,
            payload=payload,
            timeout_seconds=self._timeout,
            transport=self._transport,
        )

        blocks = data.get("content")
        text = ""
        if isinstance(blocks, list):
            text = "".join(
                block["text"]
                for block in blocks
                if isinstance(block, dict)
                and block.get("type") == "text"
                and isinstance(block.get("text"), str)
            )
        if not text.strip():
            raise ProviderError(
                f"{self._display_name} returned an empty answer.",
                code="invalid_response",
            )

        usage = data.get("usage")
        usage_dict = usage if isinstance(usage, dict) else {}
        response_model = data.get("model")
        returned_model = (
            response_model if isinstance(response_model, str) and response_model else model
        )
        return ProviderResult(
            text=text,
            provider=self.name,
            model=returned_model,
            input_tokens=as_token_count(usage_dict.get("input_tokens")),
            output_tokens=as_token_count(usage_dict.get("output_tokens")),
        )
