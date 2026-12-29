import json
from dataclasses import dataclass

from pydantic import ValidationError

from app.game_simulator import simulate_playability
from app.game_spec import GameSpec, GameTemplate, parse_game_spec
from app.prompt_builder import GamePrompt, build_game_prompt, build_repair_prompt
from app.providers.base import Provider, ProviderRequest


@dataclass(frozen=True)
class GenerationOutcome:
    spec: GameSpec
    provider: str
    model: str
    attempts: int
    repaired: bool
    input_tokens: int
    output_tokens: int


class GameGenerationError(Exception):
    """Raised when a provider cannot produce a valid, playable GameSpec."""

    def __init__(
        self,
        message: str,
        *,
        errors: list[str] | None = None,
        attempts: int = 0,
        input_tokens: int = 0,
        output_tokens: int = 0,
    ) -> None:
        super().__init__(message)
        self.errors = list(errors or [])
        self.attempts = attempts
        self.input_tokens = input_tokens
        self.output_tokens = output_tokens


def _strip_code_fences(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return cleaned


def parse_and_validate_spec(text: str) -> tuple[GameSpec | None, list[str]]:
    """Parse model text, validate GameSpec and check playability.

    Returns `(spec, [])` on success or `(None, errors)` on failure.
    """
    cleaned = _strip_code_fences(text)
    try:
        data: object = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        return None, [f"response is not valid JSON: {exc.msg}"]
    try:
        spec = parse_game_spec(data)
    except ValidationError as exc:
        errors: list[str] = []
        for error in exc.errors()[:10]:
            location = ".".join(str(part) for part in error["loc"]) or "root"
            errors.append(f"{location}: {error['msg']}")
        return None, errors or ["response did not match GameSpec"]
    report = simulate_playability(spec)
    if not report.playable:
        return None, report.reasons or ["game spec is not playable"]
    return spec, []


async def generate_game(
    provider: Provider,
    idea: str,
    *,
    template_hint: GameTemplate | None = None,
    model: str | None = None,
    max_repairs: int = 1,
) -> GenerationOutcome:
    """Ask a provider for a GameSpec; validate and retry once with error feedback."""
    prompt = build_game_prompt(idea, template_hint=template_hint)
    repairs = max(0, max_repairs)
    total_input_tokens = 0
    total_output_tokens = 0
    last_errors: list[str] = []
    attempts = 0
    current_prompt: GamePrompt = prompt

    for attempt_index in range(repairs + 1):
        attempts += 1
        result = await provider.generate(ProviderRequest(prompt=current_prompt, model=model))
        total_input_tokens += result.input_tokens
        total_output_tokens += result.output_tokens
        spec, errors = parse_and_validate_spec(result.text)
        if spec is not None:
            return GenerationOutcome(
                spec=spec,
                provider=result.provider,
                model=result.model,
                attempts=attempts,
                repaired=attempts > 1,
                input_tokens=total_input_tokens,
                output_tokens=total_output_tokens,
            )
        last_errors = errors
        if attempt_index < repairs:
            current_prompt = build_repair_prompt(prompt, result.text, errors)

    raise GameGenerationError(
        "AI could not generate a valid game after the repair retry.",
        errors=last_errors,
        attempts=attempts,
        input_tokens=total_input_tokens,
        output_tokens=total_output_tokens,
    )
