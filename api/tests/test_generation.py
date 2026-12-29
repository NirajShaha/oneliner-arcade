import json

import pytest

from app.game_simulator import simulate_playability
from app.game_spec import CatcherGameSpec, GameTemplate, RunnerGameSpec
from app.generation import GameGenerationError, generate_game, parse_and_validate_spec
from app.prompt_builder import PromptValidationError, build_game_prompt, build_repair_prompt
from app.providers.base import ProviderError, ProviderRequest, ProviderResult
from app.providers.mock import MockProvider
from tests.game_helpers import base_payload


def spec_json(template: GameTemplate) -> str:
    return json.dumps(base_payload(template))


def make_result(
    text: str,
    *,
    input_tokens: int = 10,
    output_tokens: int = 20,
) -> ProviderResult:
    return ProviderResult(
        text=text,
        provider="fake",
        model="fake-model-1",
        input_tokens=input_tokens,
        output_tokens=output_tokens,
    )


class ScriptedProvider:
    name = "fake"

    def __init__(self, results: list[ProviderResult | Exception]) -> None:
        self._results = list(results)
        self.requests: list[ProviderRequest] = []

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        self.requests.append(request)
        item = self._results.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


@pytest.mark.asyncio
async def test_generate_returns_valid_spec_on_first_attempt() -> None:
    provider = ScriptedProvider([make_result(spec_json("catcher"))])

    outcome = await generate_game(
        provider,
        "A cat catches falling samosas",
        template_hint="catcher",
        model="model-override",
    )

    assert isinstance(outcome.spec, CatcherGameSpec)
    assert outcome.provider == "fake"
    assert outcome.model == "fake-model-1"
    assert outcome.attempts == 1
    assert outcome.repaired is False
    assert outcome.input_tokens == 10
    assert outcome.output_tokens == 20
    assert len(provider.requests) == 1
    assert provider.requests[0].model == "model-override"
    assert provider.requests[0].prompt.template_hint == "catcher"


@pytest.mark.asyncio
async def test_generate_accepts_markdown_fenced_json() -> None:
    fenced = "```json\n" + spec_json("whack") + "\n```"
    provider = ScriptedProvider([make_result(fenced)])

    outcome = await generate_game(provider, "Whack the moles")

    assert outcome.spec.template == "whack"
    assert outcome.attempts == 1
    assert outcome.repaired is False


@pytest.mark.asyncio
async def test_generate_repairs_invalid_json_once() -> None:
    provider = ScriptedProvider(
        [
            make_result("sorry, I cannot draw game JSON"),
            make_result(spec_json("runner"), input_tokens=15, output_tokens=25),
        ]
    )

    outcome = await generate_game(provider, "Auto-rickshaw dodges traffic")

    assert isinstance(outcome.spec, RunnerGameSpec)
    assert outcome.attempts == 2
    assert outcome.repaired is True
    assert outcome.input_tokens == 25
    assert outcome.output_tokens == 45
    assert len(provider.requests) == 2
    repair_prompt = provider.requests[1].prompt
    assert "Repair attempt" in repair_prompt.system
    assert "Previous invalid answer" in repair_prompt.user
    assert "sorry, I cannot draw game JSON" in repair_prompt.user
    assert "response is not valid JSON" in repair_prompt.user
    assert repair_prompt.idea == provider.requests[0].prompt.idea


@pytest.mark.asyncio
async def test_generate_repairs_schema_errors_with_validation_feedback() -> None:
    invalid_schema = json.dumps({"title": "x", "template": "catcher"})
    provider = ScriptedProvider(
        [
            make_result(invalid_schema),
            make_result(spec_json("catcher")),
        ]
    )

    outcome = await generate_game(provider, "A cat catches falling samosas")

    assert outcome.attempts == 2
    assert outcome.repaired is True
    repair_prompt = provider.requests[1].prompt
    assert "Validation errors:" in repair_prompt.user
    assert "<invalid_output>" in repair_prompt.user
    assert "title" in repair_prompt.user or "tagline" in repair_prompt.user


@pytest.mark.asyncio
async def test_generate_repairs_simulator_playability_errors() -> None:
    unfair = base_payload("runner")
    unfair["base_speed"] = 10
    unfair["obstacle_interval_ms"] = 400
    provider = ScriptedProvider(
        [
            make_result(json.dumps(unfair)),
            make_result(spec_json("runner")),
        ]
    )

    outcome = await generate_game(provider, "Runner dodges traffic", template_hint="runner")

    assert outcome.attempts == 2
    assert outcome.repaired is True
    assert isinstance(outcome.spec, RunnerGameSpec)
    repair_prompt = provider.requests[1].prompt
    assert "obstacle_interval_ms" in repair_prompt.user or "too fast" in repair_prompt.user


@pytest.mark.asyncio
async def test_generate_raises_after_failed_repair_and_reports_attempts() -> None:
    provider = ScriptedProvider(
        [
            make_result("not json once"),
            make_result("not json twice"),
        ]
    )

    with pytest.raises(GameGenerationError) as exc_info:
        await generate_game(provider, "A cat catches samosas")

    error = exc_info.value
    assert error.attempts == 2
    assert len(error.errors) == 1
    assert "not valid JSON" in error.errors[0]
    assert error.input_tokens == 20
    assert error.output_tokens == 40
    assert len(provider.requests) == 2


@pytest.mark.asyncio
async def test_generate_can_disable_repair_retry() -> None:
    provider = ScriptedProvider([make_result("not json")])

    with pytest.raises(GameGenerationError) as exc_info:
        await generate_game(provider, "A cat catches samosas", max_repairs=0)

    assert exc_info.value.attempts == 1
    assert exc_info.value.input_tokens == 10
    assert exc_info.value.output_tokens == 20
    assert len(provider.requests) == 1


@pytest.mark.asyncio
async def test_generate_validates_prompt_before_calling_provider() -> None:
    provider = ScriptedProvider([])

    with pytest.raises(PromptValidationError):
        await generate_game(provider, "  ")

    assert provider.requests == []


@pytest.mark.asyncio
async def test_generate_propagates_provider_error_without_retry() -> None:
    provider = ScriptedProvider([ProviderError("auth rejected", code="auth_error")])

    with pytest.raises(ProviderError) as exc_info:
        await generate_game(provider, "A cat catches samosas")

    assert exc_info.value.code == "auth_error"
    assert len(provider.requests) == 1


def test_parse_and_validate_spec_reports_schema_and_playability_errors() -> None:
    spec, errors = parse_and_validate_spec(json.dumps(base_payload("catcher")))
    assert spec is not None
    assert errors == []

    spec, errors = parse_and_validate_spec("[]")
    assert spec is None
    assert errors

    unfair = base_payload("runner")
    unfair["base_speed"] = 10
    unfair["obstacle_interval_ms"] = 400
    spec, errors = parse_and_validate_spec(json.dumps(unfair))
    assert spec is None
    assert any("obstacle_interval_ms" in message for message in errors)


@pytest.mark.asyncio
async def test_generate_with_mock_provider_end_to_end() -> None:
    outcome = await generate_game(MockProvider(), "Auto-rickshaw dodges traffic at rush hour")

    assert outcome.provider == "mock"
    assert outcome.spec.template == "runner"
    assert outcome.attempts == 1
    assert outcome.repaired is False
    assert simulate_playability(outcome.spec).playable is True


def test_build_repair_prompt_truncates_long_invalid_output() -> None:
    original = build_game_prompt("A cat catches samosas", template_hint="catcher")
    long_output = "x" * 5000

    repair = build_repair_prompt(original, long_output, ["title: too short"])

    assert repair.idea == original.idea
    assert repair.template_hint == "catcher"
    assert "Repair attempt" in repair.system
    assert "[truncated]" in repair.user
    assert "title: too short" in repair.user
    assert len(repair.user) < 5000
