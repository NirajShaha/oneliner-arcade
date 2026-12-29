import uuid
from dataclasses import dataclass, field
from typing import Literal
from urllib.parse import quote, urlparse

import httpx

from app.providers.anthropic import AnthropicMessagesProvider
from app.providers.base import Provider, ProviderError
from app.providers.gemini import GeminiProvider
from app.providers.openai_compatible import OpenAICompatibleProvider

ProviderFamily = Literal["openai_compat", "gemini", "anthropic", "command_code"]


@dataclass(frozen=True)
class ProviderPreset:
    id: str
    label: str
    family: ProviderFamily
    base_url: str | None = None
    requires_account_id: bool = False
    requires_base_url: bool = False
    json_mode: bool = True
    auth_mode: Literal["bearer", "x-api-key"] = "bearer"
    extra_headers: dict[str, str] = field(default_factory=dict)
    # Suggested model ids shown in the UI. Users can still type any model their
    # provider supports; these are hints, not an allow-list.
    models: tuple[str, ...] = ()


PRESETS: dict[str, ProviderPreset] = {
    "openai": ProviderPreset(
        id="openai",
        label="OpenAI",
        family="openai_compat",
        base_url="https://api.openai.com/v1",
        json_mode=True,
        models=("gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano"),
    ),
    "gemini": ProviderPreset(
        id="gemini",
        label="Google Gemini",
        family="gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        json_mode=False,
        models=("gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"),
    ),
    "anthropic": ProviderPreset(
        id="anthropic",
        label="Anthropic Claude",
        family="anthropic",
        base_url="https://api.anthropic.com/v1",
        json_mode=False,
        auth_mode="x-api-key",
        models=("claude-sonnet-4-6", "claude-haiku-4-5", "claude-opus-4-6"),
    ),
    "openrouter": ProviderPreset(
        id="openrouter",
        label="OpenRouter",
        family="openai_compat",
        base_url="https://openrouter.ai/api/v1",
        json_mode=True,
        models=("openai/gpt-oss-120b:free", "qwen/qwen3.8-27b:free"),
    ),
    "opencode": ProviderPreset(
        id="opencode",
        label="OpenCode",
        family="openai_compat",
        base_url="https://opencode.ai/inference/openai/v1",
        json_mode=True,
    ),
    "command_code": ProviderPreset(
        id="command_code",
        label="Command Code",
        family="command_code",
        base_url="https://api.commandcode.ai/provider/v1",
        json_mode=False,
        models=("deepseek/deepseek-v4-flash", "claude-sonnet-4-6"),
    ),
    "cloudflare": ProviderPreset(
        id="cloudflare",
        label="Cloudflare Workers AI",
        family="openai_compat",
        requires_account_id=True,
        json_mode=False,
        models=("@cf/meta/llama-3.3-70b-instruct-fp8-fast",),
    ),
    "nvidia": ProviderPreset(
        id="nvidia",
        label="NVIDIA NIM",
        family="openai_compat",
        base_url="https://integrate.api.nvidia.com/v1",
        json_mode=True,
        models=("meta/llama-3.3-70b-instruct",),
    ),
    "custom": ProviderPreset(
        id="custom",
        label="Custom OpenAI-compatible",
        family="openai_compat",
        requires_base_url=True,
        json_mode=False,
    ),
}


def list_provider_presets() -> tuple[ProviderPreset, ...]:
    return tuple(PRESETS.values())


def _resolve_base_url(
    preset: ProviderPreset,
    *,
    base_url: str | None,
    account_id: str | None,
) -> str:
    if preset.id == "cloudflare":
        if not account_id or not account_id.strip():
            raise ProviderError("Cloudflare requires an Account ID.", code="config_error")
        safe_account = quote(account_id.strip(), safe="")
        return f"https://api.cloudflare.com/client/v4/accounts/{safe_account}/ai/v1"
    if preset.requires_base_url:
        if not base_url or not base_url.strip():
            raise ProviderError("A base URL is required for this provider.", code="config_error")
        candidate = base_url.strip()
        parsed = urlparse(candidate)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ProviderError("Base URL must be a valid http(s) URL.", code="config_error")
        return candidate
    if not preset.base_url:
        raise ProviderError("Provider base URL is not configured.", code="config_error")
    return preset.base_url


def validate_provider_config(
    provider_id: str,
    *,
    model: str | None = None,
    account_id: str | None = None,
    base_url: str | None = None,
) -> ProviderPreset:
    """Validate provider id plus provider-specific config without making network calls."""
    provider_key = provider_id.strip().lower()
    preset = PRESETS.get(provider_key)
    if preset is None:
        raise ProviderError("Unknown AI provider.", code="config_error")
    if model is not None and not model.strip():
        raise ProviderError("A model is required for this provider.", code="config_error")
    _resolve_base_url(preset, base_url=base_url, account_id=account_id)
    return preset


def _command_code_session_id(session_id: str | None) -> str:
    if (
        session_id
        and session_id.strip()
        and len(session_id) <= 256
        and all(32 <= ord(char) < 127 for char in session_id)
    ):
        return session_id
    return str(uuid.uuid4())


def build_provider(
    provider_id: str,
    *,
    api_key: str,
    model: str | None = None,
    account_id: str | None = None,
    base_url: str | None = None,
    session_id: str | None = None,
    timeout: float = 45.0,
    transport: httpx.AsyncBaseTransport | None = None,
    json_mode: bool | None = None,
) -> Provider:
    """Build the right adapter for a provider id without storing or logging credentials."""
    selected_model = model.strip() if isinstance(model, str) and model.strip() else None
    preset = validate_provider_config(
        provider_id,
        model=model,
        account_id=account_id,
        base_url=base_url,
    )
    if not api_key or not api_key.strip():
        raise ProviderError(f"Missing API key for {preset.label}.", code="config_error")
    key = api_key.strip()
    use_json_mode = preset.json_mode if json_mode is None else json_mode

    if preset.family == "openai_compat":
        resolved_base = _resolve_base_url(preset, base_url=base_url, account_id=account_id)
        return OpenAICompatibleProvider(
            name=preset.id,
            display_name=preset.label,
            base_url=resolved_base,
            api_key=key,
            default_model=selected_model,
            extra_headers=preset.extra_headers,
            json_mode=use_json_mode,
            timeout=timeout,
            transport=transport,
        )

    if preset.family == "gemini":
        return GeminiProvider(
            api_key=key,
            default_model=selected_model,
            base_url=preset.base_url or "https://generativelanguage.googleapis.com/v1beta",
            display_name=preset.label,
            timeout=timeout,
            transport=transport,
        )

    if preset.family == "anthropic":
        return AnthropicMessagesProvider(
            name="anthropic",
            display_name=preset.label,
            base_url=preset.base_url or "https://api.anthropic.com/v1",
            api_key=key,
            default_model=selected_model,
            auth_mode="x-api-key",
            timeout=timeout,
            transport=transport,
        )

    command_code_base = preset.base_url or "https://api.commandcode.ai/provider/v1"
    command_code_headers = {"CommandCode-Session-Id": _command_code_session_id(session_id)}
    if selected_model and "claude" in selected_model.lower():
        return AnthropicMessagesProvider(
            name="command_code",
            display_name=preset.label,
            base_url=command_code_base,
            api_key=key,
            default_model=selected_model,
            auth_mode="bearer",
            extra_headers=command_code_headers,
            timeout=timeout,
            transport=transport,
        )
    return OpenAICompatibleProvider(
        name="command_code",
        display_name=preset.label,
        base_url=command_code_base,
        api_key=key,
        default_model=selected_model,
        extra_headers=command_code_headers,
        json_mode=use_json_mode,
        timeout=timeout,
        transport=transport,
    )
