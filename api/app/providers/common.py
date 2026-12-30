from typing import Any, cast

import httpx

from app.providers.base import ProviderError


def as_token_count(value: object) -> int:
    if isinstance(value, bool):
        return 0
    if isinstance(value, int) and value >= 0:
        return value
    return 0


def parse_json_object(response: httpx.Response, provider: str) -> dict[str, Any]:
    try:
        raw: object = response.json()
    except ValueError:
        raise ProviderError(
            f"{provider} returned an unreadable response.",
            code="invalid_response",
        ) from None
    if not isinstance(raw, dict):
        raise ProviderError(
            f"{provider} returned an unexpected response shape.",
            code="invalid_response",
        ) from None
    return cast(dict[str, Any], raw)


def map_http_error(provider: str, status_code: int) -> ProviderError:
    """Turn provider HTTP failures into safe, actionable errors without echoing bodies or keys."""
    if status_code in (401, 403):
        return ProviderError(
            f"{provider} rejected the API key or permissions.",
            code="auth_error",
            retryable=False,
        )
    if status_code == 402:
        return ProviderError(
            f"{provider} needs account credits or an active billing plan (HTTP 402).",
            code="billing_error",
            retryable=False,
        )
    if status_code == 429:
        return ProviderError(
            f"{provider} rate limit reached. Try again shortly.",
            code="rate_limited",
            retryable=True,
        )
    if status_code == 400:
        return ProviderError(
            f"{provider} rejected the request format.",
            code="bad_request",
            retryable=False,
        )
    if status_code == 404:
        return ProviderError(
            f"{provider} endpoint or model was not found.",
            code="not_found",
            retryable=False,
        )
    if status_code in (408, 504):
        return ProviderError(
            f"{provider} timed out. Try again.",
            code="timeout",
            retryable=True,
        )
    if status_code >= 500:
        return ProviderError(
            f"{provider} is temporarily unavailable. Try again.",
            code="upstream_unavailable",
            retryable=True,
        )
    return ProviderError(
        f"{provider} request failed (HTTP {status_code}).",
        code="provider_error",
        retryable=False,
    )


async def post_json(
    *,
    provider: str,
    url: str,
    headers: dict[str, str],
    payload: dict[str, object],
    timeout_seconds: float,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds, transport=transport) as client:
            response = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException:
        raise ProviderError(
            f"{provider} timed out. Try again.",
            code="timeout",
            retryable=True,
        ) from None
    except httpx.HTTPError:
        raise ProviderError(
            f"Could not reach {provider}. Check your connection and try again.",
            code="network_error",
            retryable=True,
        ) from None

    if response.status_code >= 400:
        raise map_http_error(provider, response.status_code)
    return parse_json_object(response, provider)
