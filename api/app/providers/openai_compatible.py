import httpx

from app.providers.base import (
    ProviderError,
    ProviderRequest,
    ProviderResult,
    effective_max_tokens,
)
from app.providers.common import as_token_count, post_json


def _normalize_base_url(base_url: str) -> str:
    normalized = base_url.strip().rstrip("/")
    if normalized.endswith("/chat/completions"):
        normalized = normalized[: -len("/chat/completions")].rstrip("/")
    return normalized


class OpenAICompatibleProvider:
    """Adapter for OpenAI Chat Completions compatible endpoints."""

    def __init__(
        self,
        *,
        name: str,
        base_url: str,
        api_key: str,
        default_model: str | None = None,
        display_name: str | None = None,
        extra_headers: dict[str, str] | None = None,
        json_mode: bool = True,
        timeout: float = 45.0,
        temperature: float = 0.7,
        # High enough for reasoning models to finish hidden reasoning and still
        # emit the GameSpec JSON (e.g. FreeAI auto/coding:free returned empty
        # content with finish_reason=length at 2500). It is a cap: models only
        # pay for tokens they actually generate.
        max_tokens: int = 8192,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.name = name
        self._display_name = display_name or name
        self._base_url = _normalize_base_url(base_url)
        self._api_key = api_key
        self._default_model = default_model
        self._extra_headers = dict(extra_headers or {})
        self._json_mode = json_mode
        self._timeout = timeout
        self._temperature = temperature
        self._max_tokens = max_tokens
        self._transport = transport

    def __repr__(self) -> str:
        return f"OpenAICompatibleProvider(name={self.name!r}, base_url={self._base_url!r})"

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        model = request.model or self._default_model
        if not model:
            raise ProviderError("No model selected for this provider.", code="config_error")
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            **self._extra_headers,
        }
        payload: dict[str, object] = {
            "model": model,
            "messages": [
                {"role": "system", "content": request.prompt.system},
                {"role": "user", "content": request.prompt.user},
            ],
            "temperature": self._temperature,
            "max_tokens": effective_max_tokens(self._max_tokens, request.max_tokens),
        }
        if self._json_mode:
            payload["response_format"] = {"type": "json_object"}

        data = await post_json(
            provider=self._display_name,
            url=f"{self._base_url}/chat/completions",
            headers=headers,
            payload=payload,
            timeout_seconds=self._timeout,
            transport=self._transport,
        )

        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise ProviderError(
                f"{self._display_name} returned no choices.",
                code="invalid_response",
            )
        first = choices[0]
        message = first.get("message") if isinstance(first, dict) else None
        content = message.get("content") if isinstance(message, dict) else None
        if isinstance(content, list):
            parts = [
                part.get("text")
                for part in content
                if isinstance(part, dict) and part.get("type") == "text"
            ]
            text = "".join(part for part in parts if isinstance(part, str))
        elif isinstance(content, str):
            text = content
        else:
            text = ""
        if not text.strip():
            finish_reason = first.get("finish_reason") if isinstance(first, dict) else None
            suffix = " (output token limit reached)" if finish_reason == "length" else ""
            raise ProviderError(
                f"{self._display_name} returned an empty answer{suffix}.",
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
            input_tokens=as_token_count(usage_dict.get("prompt_tokens")),
            output_tokens=as_token_count(usage_dict.get("completion_tokens")),
        )
