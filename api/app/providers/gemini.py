from urllib.parse import quote

import httpx

from app.providers.base import (
    ProviderError,
    ProviderRequest,
    ProviderResult,
    effective_max_tokens,
)
from app.providers.common import as_token_count, post_json


class GeminiProvider:
    """Native Google Gemini generateContent adapter."""

    def __init__(
        self,
        *,
        api_key: str,
        default_model: str | None = None,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        display_name: str = "Gemini",
        timeout: float = 45.0,
        temperature: float = 0.7,
        max_output_tokens: int = 2500,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.name = "gemini"
        self._api_key = api_key
        self._default_model = default_model
        self._base_url = base_url.rstrip("/")
        self._display_name = display_name
        self._timeout = timeout
        self._temperature = temperature
        self._max_output_tokens = max_output_tokens
        self._transport = transport

    def __repr__(self) -> str:
        return f"GeminiProvider(base_url={self._base_url!r})"

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        model = request.model or self._default_model
        if not model:
            raise ProviderError("No model selected for Gemini.", code="config_error")
        url = f"{self._base_url}/models/{quote(model, safe='')}:generateContent"
        payload: dict[str, object] = {
            "systemInstruction": {"parts": [{"text": request.prompt.system}]},
            "contents": [{"role": "user", "parts": [{"text": request.prompt.user}]}],
            "generationConfig": {
                "temperature": self._temperature,
                "maxOutputTokens": effective_max_tokens(
                    self._max_output_tokens, request.max_tokens
                ),
                "responseMimeType": "application/json",
            },
        }
        data = await post_json(
            provider=self._display_name,
            url=url,
            headers={
                "x-goog-api-key": self._api_key,
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            payload=payload,
            timeout_seconds=self._timeout,
            transport=self._transport,
        )

        candidates = data.get("candidates")
        first = candidates[0] if isinstance(candidates, list) and candidates else None
        content = first.get("content") if isinstance(first, dict) else None
        parts = content.get("parts") if isinstance(content, dict) else None
        text = ""
        if isinstance(parts, list):
            text = "".join(
                part["text"]
                for part in parts
                if isinstance(part, dict) and isinstance(part.get("text"), str)
            )
        if not text.strip():
            raise ProviderError(
                f"{self._display_name} returned an empty answer.",
                code="invalid_response",
            )

        usage = data.get("usageMetadata")
        usage_dict = usage if isinstance(usage, dict) else {}
        return ProviderResult(
            text=text,
            provider=self.name,
            model=model,
            input_tokens=as_token_count(usage_dict.get("promptTokenCount")),
            output_tokens=as_token_count(usage_dict.get("candidatesTokenCount")),
        )
