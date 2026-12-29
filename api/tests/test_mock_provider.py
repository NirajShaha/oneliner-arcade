import pytest

from app.game_simulator import simulate_playability
from app.game_spec import TEMPLATES, GameTemplate, parse_game_spec_json
from app.prompt_builder import build_game_prompt
from app.providers.base import ProviderRequest
from app.providers.mock import MockProvider


@pytest.mark.asyncio
@pytest.mark.parametrize("template", TEMPLATES)
async def test_mock_provider_generates_playable_spec_for_each_template(
    template: GameTemplate,
) -> None:
    provider = MockProvider()
    request = ProviderRequest(
        prompt=build_game_prompt("A chaotic birthday cake adventure", template_hint=template)
    )

    result = await provider.generate(request)

    assert result.provider == "mock"
    assert result.model == MockProvider.model
    assert result.input_tokens > 0
    assert result.output_tokens > 0
    spec = parse_game_spec_json(result.text)
    assert spec.template == template
    assert simulate_playability(spec).playable is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("idea", "expected_template"),
    [
        ("Memory pairs of planets", "match"),
        ("Whack the moles before they hide", "whack"),
        ("Auto-rickshaw dodges traffic at rush hour", "runner"),
        ("Catch falling samosas in a basket", "catcher"),
    ],
)
async def test_mock_provider_chooses_template_from_keywords(
    idea: str,
    expected_template: GameTemplate,
) -> None:
    result = await MockProvider().generate(ProviderRequest(prompt=build_game_prompt(idea)))

    spec = parse_game_spec_json(result.text)
    assert spec.template == expected_template
    assert simulate_playability(spec).playable is True


@pytest.mark.asyncio
async def test_mock_provider_is_deterministic() -> None:
    provider = MockProvider()
    request = ProviderRequest(prompt=build_game_prompt("Purple elephant surfing a cloud"))

    first = await provider.generate(request)
    second = await provider.generate(request)

    assert first.text == second.text
    assert simulate_playability(parse_game_spec_json(first.text)).playable is True
