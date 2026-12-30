import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from app.prompt_builder import build_game_prompt
from app.providers.anthropic import AnthropicMessagesProvider
from app.providers.base import ProviderError, ProviderRequest
from app.providers.gemini import GeminiProvider
from app.providers.openai_compatible import OpenAICompatibleProvider
from app.providers.registry import PRESETS, build_provider, list_provider_presets
from tests.game_helpers import base_payload


def sample_prompt() -> Any:
    return build_game_prompt("A cat catches falling samosas")


def valid_spec_text() -> str:
    return json.dumps(base_payload("catcher"))


def request_json(request: httpx.Request) -> dict[str, Any]:
    payload: Any = json.loads(request.content.decode("utf-8"))
    assert isinstance(payload, dict)
    return payload


Handler = Callable[[httpx.Request], httpx.Response]


@pytest.mark.asyncio
async def test_openai_compatible_contract_and_redaction() -> None:
    captured: list[httpx.Request] = []
    spec_text = valid_spec_text()

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "model": "gpt-test",
                "choices": [{"message": {"role": "assistant", "content": spec_text}}],
                "usage": {"prompt_tokens": 12, "completion_tokens": 34},
            },
        )

    provider = OpenAICompatibleProvider(
        name="openai",
        base_url="https://api.openai.com/v1/",
        api_key="sk-test-secret-key",
        default_model="gpt-test",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert result.text == spec_text
    assert result.provider == "openai"
    assert result.model == "gpt-test"
    assert result.input_tokens == 12
    assert result.output_tokens == 34
    assert len(captured) == 1
    request = captured[0]
    assert request.method == "POST"
    assert str(request.url) == "https://api.openai.com/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer sk-test-secret-key"
    assert request.headers["content-type"] == "application/json"
    assert "sk-test-secret-key" not in request.content.decode()
    body = request_json(request)
    assert body["model"] == "gpt-test"
    assert body["response_format"] == {"type": "json_object"}
    assert body["temperature"] == 0.7
    assert body["max_tokens"] == 8192
    messages = body["messages"]
    assert isinstance(messages, list)
    assert messages[0]["role"] == "system"
    assert "GameSpec JSON schema" in messages[0]["content"]
    assert messages[1]["role"] == "user"
    assert "cat catches falling samosas" in messages[1]["content"].lower()
    assert "sk-test-secret-key" not in repr(provider)


@pytest.mark.asyncio
async def test_openai_compatible_accepts_content_parts_and_request_model() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = request_json(request)
        assert body["model"] == "override-model"
        assert body["response_format"] == {"type": "json_object"}
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": [{"type": "text", "text": valid_spec_text()}]}}]
            },
        )

    provider = OpenAICompatibleProvider(
        name="custom",
        base_url="http://localhost:9000/v1/chat/completions",
        api_key="my-secret",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(
        ProviderRequest(prompt=sample_prompt(), model="override-model")
    )

    assert result.model == "override-model"
    assert result.input_tokens == 0
    assert result.output_tokens == 0


@pytest.mark.asyncio
async def test_per_request_max_tokens_overrides_default_and_clamps() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "OK"}}]},
        )

    provider = OpenAICompatibleProvider(
        name="openai",
        base_url="https://api.openai.com/v1",
        api_key="sk-test-secret-key",
        default_model="gpt-test",
        transport=httpx.MockTransport(handler),
    )

    await provider.generate(ProviderRequest(prompt=sample_prompt(), max_tokens=16))
    assert request_json(captured[-1])["max_tokens"] == 16

    await provider.generate(ProviderRequest(prompt=sample_prompt(), max_tokens=999_999))
    assert request_json(captured[-1])["max_tokens"] == 8192


@pytest.mark.asyncio
async def test_provider_requires_model() -> None:
    provider = OpenAICompatibleProvider(
        name="openai",
        base_url="https://api.openai.com/v1",
        api_key="sk-test",
        transport=httpx.MockTransport(lambda request: httpx.Response(500)),
    )

    with pytest.raises(ProviderError) as exc_info:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert exc_info.value.code == "config_error"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("provider_id", "expected_url"),
    [
        ("openrouter", "https://openrouter.ai/api/v1/chat/completions"),
        ("opencode", "https://opencode.ai/inference/openai/v1/chat/completions"),
        ("nvidia", "https://integrate.api.nvidia.com/v1/chat/completions"),
    ],
)
async def test_openai_compatible_presets(provider_id: str, expected_url: str) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": valid_spec_text()}}]},
        )

    provider = build_provider(
        provider_id,
        api_key="test-key-123",
        model="model-x",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert str(seen[0].url) == expected_url
    assert result.provider == provider_id
    assert request_json(seen[0])["response_format"] == {"type": "json_object"}


@pytest.mark.asyncio
async def test_cloudflare_requires_account_id_and_omits_json_mode() -> None:
    with pytest.raises(ProviderError) as missing:
        build_provider("cloudflare", api_key="cf-token", model="@cf/meta/model")
    assert missing.value.code == "config_error"

    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": valid_spec_text()}}]},
        )

    provider = build_provider(
        "cloudflare",
        api_key="cf-token",
        model="@cf/meta/model",
        account_id="acct-123",
        transport=httpx.MockTransport(handler),
    )
    await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert (
        str(seen[0].url)
        == "https://api.cloudflare.com/client/v4/accounts/acct-123/ai/v1/chat/completions"
    )
    assert seen[0].headers["authorization"] == "Bearer cf-token"
    assert "response_format" not in request_json(seen[0])


@pytest.mark.asyncio
async def test_custom_provider_base_url_validation_and_normalization() -> None:
    with pytest.raises(ProviderError) as missing:
        build_provider("custom", api_key="key", model="m")
    assert missing.value.code == "config_error"

    with pytest.raises(ProviderError) as invalid:
        build_provider("custom", api_key="key", model="m", base_url="ftp://example.com/v1")
    assert invalid.value.code == "config_error"

    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": valid_spec_text()}}]},
        )

    provider = build_provider(
        "custom",
        api_key="key",
        model="local-model",
        base_url="http://localhost:9000/v1/chat/completions",
        transport=httpx.MockTransport(handler),
    )
    await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert str(seen[0].url) == "http://localhost:9000/v1/chat/completions"
    assert "response_format" not in request_json(seen[0])


def test_unknown_provider_and_blank_key_errors_do_not_include_key() -> None:
    with pytest.raises(ProviderError) as unknown:
        build_provider("does-not-exist", api_key="secret-key-value")
    assert unknown.value.code == "config_error"
    assert "secret-key-value" not in str(unknown.value)

    with pytest.raises(ProviderError) as blank:
        build_provider("openai", api_key="   ")
    assert blank.value.code == "config_error"


def test_registry_lists_expected_presets() -> None:
    presets = {preset.id: preset for preset in list_provider_presets()}

    assert set(presets) == {
        "openai",
        "gemini",
        "anthropic",
        "openrouter",
        "opencode",
        "command_code",
        "cloudflare",
        "nvidia",
        "custom",
    }
    assert presets == PRESETS


@pytest.mark.asyncio
async def test_gemini_native_contract() -> None:
    captured: list[httpx.Request] = []
    spec_text = valid_spec_text()

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": spec_text}]}}],
                "usageMetadata": {"promptTokenCount": 11, "candidatesTokenCount": 22},
            },
        )

    provider = GeminiProvider(
        api_key="gem-secret-key",
        default_model="gemini-test",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert result.provider == "gemini"
    assert result.model == "gemini-test"
    assert result.text == spec_text
    assert result.input_tokens == 11
    assert result.output_tokens == 22
    request = captured[0]
    assert (
        str(request.url)
        == "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent"
    )
    assert request.headers["x-goog-api-key"] == "gem-secret-key"
    assert "gem-secret-key" not in str(request.url)
    assert "gem-secret-key" not in request.content.decode()
    body = request_json(request)
    assert body["generationConfig"]["responseMimeType"] == "application/json"
    assert body["systemInstruction"]["parts"][0]["text"] == sample_prompt().system
    assert body["contents"][0]["parts"][0]["text"] == sample_prompt().user
    assert "gem-secret-key" not in repr(provider)


@pytest.mark.asyncio
async def test_gemini_empty_answer_is_invalid_response() -> None:
    provider = GeminiProvider(
        api_key="gem-secret",
        default_model="gemini-test",
        transport=httpx.MockTransport(lambda request: httpx.Response(200, json={"candidates": []})),
    )

    with pytest.raises(ProviderError) as exc_info:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))
    assert exc_info.value.code == "invalid_response"


@pytest.mark.asyncio
async def test_anthropic_messages_contract() -> None:
    captured: list[httpx.Request] = []
    spec_text = valid_spec_text()

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "model": "claude-test",
                "content": [
                    {"type": "text", "text": spec_text},
                    {"type": "tool_use", "id": "ignored"},
                ],
                "usage": {"input_tokens": 7, "output_tokens": 9},
            },
        )

    provider = AnthropicMessagesProvider(
        api_key="ant-secret-key",
        default_model="claude-test",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert result.provider == "anthropic"
    assert result.model == "claude-test"
    assert result.text == spec_text
    assert result.input_tokens == 7
    assert result.output_tokens == 9
    request = captured[0]
    assert str(request.url) == "https://api.anthropic.com/v1/messages"
    assert request.headers["x-api-key"] == "ant-secret-key"
    assert request.headers["anthropic-version"]
    assert "authorization" not in request.headers
    body = request_json(request)
    assert body["model"] == "claude-test"
    assert body["system"] == sample_prompt().system
    assert body["messages"] == [{"role": "user", "content": sample_prompt().user}]
    assert body["max_tokens"] == 2500
    assert "ant-secret-key" not in request.content.decode()
    assert "ant-secret-key" not in repr(provider)


@pytest.mark.asyncio
async def test_anthropic_empty_answer_is_invalid_response() -> None:
    provider = AnthropicMessagesProvider(
        api_key="ant-secret",
        default_model="claude-test",
        transport=httpx.MockTransport(lambda request: httpx.Response(200, json={"content": []})),
    )

    with pytest.raises(ProviderError) as exc_info:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))
    assert exc_info.value.code == "invalid_response"


@pytest.mark.asyncio
async def test_command_code_routes_open_models_to_chat_completions() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": valid_spec_text()}}],
                "usage": {"prompt_tokens": 3, "completion_tokens": 4},
            },
        )

    provider = build_provider(
        "command_code",
        api_key="cmd-secret-key",
        model="deepseek/deepseek-v4-flash",
        session_id="session-123",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert result.provider == "command_code"
    request = captured[0]
    assert str(request.url) == "https://api.commandcode.ai/provider/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer cmd-secret-key"
    assert request.headers["commandcode-session-id"] == "session-123"
    assert "x-api-key" not in request.headers
    assert "response_format" not in request_json(request)
    assert "cmd-secret-key" not in request.content.decode()


@pytest.mark.asyncio
async def test_command_code_routes_claude_models_to_messages() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            200,
            json={
                "model": "claude-sonnet-4-6",
                "content": [{"type": "text", "text": valid_spec_text()}],
                "usage": {"input_tokens": 5, "output_tokens": 6},
            },
        )

    provider = build_provider(
        "command_code",
        api_key="cmd-secret-key",
        model="claude-sonnet-4-6",
        session_id="session-claude",
        transport=httpx.MockTransport(handler),
    )
    result = await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert result.provider == "command_code"
    assert result.model == "claude-sonnet-4-6"
    request = captured[0]
    assert str(request.url) == "https://api.commandcode.ai/provider/v1/messages"
    assert request.headers["authorization"] == "Bearer cmd-secret-key"
    assert request.headers["commandcode-session-id"] == "session-claude"
    body = request_json(request)
    assert body["system"] == sample_prompt().system
    assert body["messages"][0]["role"] == "user"


@pytest.mark.asyncio
async def test_command_code_generated_session_id_is_stable_across_calls() -> None:
    seen_headers: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.append(request.headers["commandcode-session-id"])
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": valid_spec_text()}}]},
        )

    provider = build_provider(
        "command_code",
        api_key="cmd-key",
        model="deepseek/deepseek-v4-flash",
        transport=httpx.MockTransport(handler),
    )
    await provider.generate(ProviderRequest(prompt=sample_prompt()))
    await provider.generate(ProviderRequest(prompt=sample_prompt()))

    assert len(seen_headers) == 2
    assert seen_headers[0] == seen_headers[1]
    assert len(seen_headers[0]) == 36


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status_code", "expected_code", "retryable"),
    [
        (401, "auth_error", False),
        (402, "billing_error", False),
        (403, "auth_error", False),
        (429, "rate_limited", True),
        (400, "bad_request", False),
        (404, "not_found", False),
        (408, "timeout", True),
        (500, "upstream_unavailable", True),
        (503, "upstream_unavailable", True),
        (418, "provider_error", False),
    ],
)
async def test_http_error_mapping_is_safe_and_actionable(
    status_code: int,
    expected_code: str,
    retryable: bool,
) -> None:
    secret = "sk-super-secret-key-123"

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            status_code,
            json={"error": {"message": f"raw upstream error containing {secret} and details"}},
        )

    provider = OpenAICompatibleProvider(
        name="openai",
        display_name="OpenAI",
        base_url="https://api.openai.com/v1",
        api_key=secret,
        default_model="gpt-test",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ProviderError) as exc_info:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))

    error = exc_info.value
    assert error.code == expected_code
    assert error.retryable is retryable
    assert secret not in str(error)
    assert secret not in repr(error)
    assert "raw upstream error" not in str(error)
    assert error.__cause__ is None


@pytest.mark.asyncio
async def test_timeout_and_network_errors_are_retryable_and_redacted() -> None:
    secret = "sk-timeout-secret"

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("secret timeout detail", request=request)

    provider = OpenAICompatibleProvider(
        name="openai",
        base_url="https://api.openai.com/v1",
        api_key=secret,
        default_model="gpt-test",
        transport=httpx.MockTransport(timeout_handler),
    )
    with pytest.raises(ProviderError) as timeout_error:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))
    assert timeout_error.value.code == "timeout"
    assert timeout_error.value.retryable is True
    assert secret not in str(timeout_error.value)

    def network_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("secret connect detail", request=request)

    provider = OpenAICompatibleProvider(
        name="openai",
        base_url="https://api.openai.com/v1",
        api_key=secret,
        default_model="gpt-test",
        transport=httpx.MockTransport(network_handler),
    )
    with pytest.raises(ProviderError) as network_error:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))
    assert network_error.value.code == "network_error"
    assert network_error.value.retryable is True
    assert secret not in str(network_error.value)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text="not json"),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={"choices": []}),
        httpx.Response(200, json={"choices": [{"message": {"content": ""}}]}),
    ],
)
async def test_invalid_success_responses_become_invalid_response_error(
    response: httpx.Response,
) -> None:
    provider = OpenAICompatibleProvider(
        name="openai",
        base_url="https://api.openai.com/v1",
        api_key="sk-secret",
        default_model="gpt-test",
        transport=httpx.MockTransport(lambda request: response),
    )

    with pytest.raises(ProviderError) as exc_info:
        await provider.generate(ProviderRequest(prompt=sample_prompt()))
    assert exc_info.value.code == "invalid_response"
    assert exc_info.value.retryable is False
