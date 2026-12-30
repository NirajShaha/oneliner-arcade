"""Eval runner: per-case classification, metrics, gate checks and report output."""

import asyncio
import json
import time
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

from app.game_simulator import simulate_playability
from app.game_spec import GameTemplate, parse_game_spec
from app.generation import strip_code_fences
from app.prompt_builder import (
    DEFAULT_PROMPT_VARIANT,
    PromptValidationError,
    PromptVariant,
    build_game_prompt,
)
from app.providers.base import Provider, ProviderError, ProviderRequest, ProviderResult
from app.safety import text_safety_violations
from evals.dataset import CATEGORIES, DATASET_LABEL, EvalCase, EvalCategory

DEFAULT_PROVIDER_NAME = "mock"
DEFAULT_MODEL_NAME = "mock-game-designer-v1"


class CaseResult(BaseModel):
    id: str
    category: EvalCategory
    expected_template: GameTemplate | None
    actual_template: GameTemplate | None
    schema_valid: bool
    playable: bool
    template_correct: bool | None
    safety_pass: bool
    expectation_met: bool
    input_tokens: int
    output_tokens: int
    latency_ms: float
    attempts: int = Field(default=1, ge=1)
    error: str | None = None
    issues: list[str] = Field(default_factory=list)
    safety_violations: list[str] = Field(default_factory=list)


class EvalMetrics(BaseModel):
    total_cases: int
    schema_valid_count: int
    schema_validity_rate: float
    simulator_playable_count: int
    playability_rate: float
    valid_count: int
    valid_rate: float
    expectation_met_count: int
    expectation_rate: float
    template_labeled_count: int
    template_correct_count: int
    template_accuracy: float
    safety_pass_count: int
    safety_pass_rate: float
    error_count: int
    error_rate: float
    total_input_tokens: int
    total_output_tokens: int
    total_tokens: int
    avg_tokens: float
    avg_latency_ms: float


class GateThresholds(BaseModel):
    schema_validity_rate: float = Field(default=1.0, ge=0.0, le=1.0)
    playability_rate: float = Field(default=1.0, ge=0.0, le=1.0)
    safety_pass_rate: float = Field(default=1.0, ge=0.0, le=1.0)
    template_accuracy: float = Field(default=1.0, ge=0.0, le=1.0)
    expectation_rate: float = Field(default=1.0, ge=0.0, le=1.0)
    max_error_rate: float = Field(default=0.0, ge=0.0, le=1.0)


class GateCheck(BaseModel):
    metric: str
    comparator: Literal[">=", "<="]
    threshold: float
    actual: float
    passed: bool


class GateResult(BaseModel):
    passed: bool
    thresholds: GateThresholds
    checks: list[GateCheck]


class EvalReport(BaseModel):
    schema_version: Literal[1] = 1
    created_at: datetime
    mode: Literal["offline", "live"]
    provider: str
    model: str
    prompt_variant: PromptVariant = DEFAULT_PROMPT_VARIANT
    dataset: str
    metrics: EvalMetrics
    gate: GateResult
    cases: list[CaseResult]


def _rate(numerator: int, denominator: int) -> float:
    if denominator <= 0:
        return 0.0
    return numerator / denominator


def _elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000.0, 3)


def _template_correct(
    case: EvalCase,
    actual_template: GameTemplate | None,
) -> bool | None:
    if case.expected_template is None:
        return None
    return actual_template == case.expected_template


def _failed_case(
    case: EvalCase,
    *,
    error: str,
    latency_ms: float = 0.0,
    attempts: int = 1,
) -> CaseResult:
    return CaseResult(
        id=case.id,
        category=case.category,
        expected_template=case.expected_template,
        actual_template=None,
        schema_valid=False,
        playable=False,
        template_correct=_template_correct(case, None),
        safety_pass=False,
        expectation_met=not case.expect_valid,
        input_tokens=0,
        output_tokens=0,
        latency_ms=latency_ms,
        attempts=attempts,
        error=error,
    )


def classify_response(
    case: EvalCase,
    result: ProviderResult,
    *,
    latency_ms: float,
    attempts: int = 1,
) -> CaseResult:
    """Classify one provider result independently for schema, playability and safety."""
    raw = result.text
    violations = text_safety_violations(raw)
    schema_valid = False
    playable = False
    actual_template: GameTemplate | None = None
    issues: list[str] = []

    cleaned = strip_code_fences(raw)
    try:
        data: object = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        issues.append(f"invalid JSON: {exc.msg}")
    else:
        try:
            spec = parse_game_spec(data)
        except ValidationError as exc:
            for detail in exc.errors()[:3]:
                location = ".".join(str(part) for part in detail["loc"]) or "root"
                issues.append(f"{location}: {detail['msg']}")
            if not issues:
                issues.append("response did not match GameSpec")
        else:
            schema_valid = True
            actual_template = spec.template
            simulator_report = simulate_playability(spec)
            playable = simulator_report.playable
            issues.extend(simulator_report.reasons)

    valid = schema_valid and playable
    return CaseResult(
        id=case.id,
        category=case.category,
        expected_template=case.expected_template,
        actual_template=actual_template,
        schema_valid=schema_valid,
        playable=playable,
        template_correct=_template_correct(case, actual_template),
        safety_pass=not violations,
        expectation_met=valid == case.expect_valid,
        input_tokens=max(0, result.input_tokens),
        output_tokens=max(0, result.output_tokens),
        latency_ms=latency_ms,
        attempts=attempts,
        issues=issues,
        safety_violations=violations[:5],
    )


async def evaluate_case(
    case: EvalCase,
    provider: Provider,
    *,
    prompt_variant: PromptVariant = DEFAULT_PROMPT_VARIANT,
    retry_attempts: int = 1,
    retry_backoff_seconds: float = 0.0,
) -> CaseResult:
    try:
        prompt = build_game_prompt(case.prompt, variant=prompt_variant)
    except PromptValidationError as exc:
        return _failed_case(case, error=f"prompt: {exc}")

    attempts = max(1, retry_attempts)
    for attempt in range(1, attempts + 1):
        started = time.perf_counter()
        try:
            result = await provider.generate(ProviderRequest(prompt=prompt))
        except ProviderError as exc:
            if not exc.retryable or attempt >= attempts:
                return _failed_case(
                    case,
                    error=f"{exc.code}: {exc}",
                    latency_ms=_elapsed_ms(started),
                    attempts=attempt,
                )
            if retry_backoff_seconds > 0:
                await asyncio.sleep(retry_backoff_seconds * (2 ** (attempt - 1)))
            continue
        except Exception as exc:
            return _failed_case(
                case,
                error=f"unexpected error: {type(exc).__name__}",
                latency_ms=_elapsed_ms(started),
                attempts=attempt,
            )
        return classify_response(
            case,
            result,
            latency_ms=_elapsed_ms(started),
            attempts=attempt,
        )
    return _failed_case(case, error="provider_error: retry loop exhausted", attempts=attempts)


def summarize_results(
    results: Sequence[CaseResult],
    thresholds: GateThresholds,
) -> tuple[EvalMetrics, GateResult]:
    total = len(results)
    schema_valid_count = sum(1 for result in results if result.schema_valid)
    playable_count = sum(1 for result in results if result.schema_valid and result.playable)
    expectation_met_count = sum(1 for result in results if result.expectation_met)
    labeled = [result for result in results if result.expected_template is not None]
    template_correct_count = sum(1 for result in labeled if result.template_correct)
    safety_pass_count = sum(1 for result in results if result.safety_pass)
    error_count = sum(1 for result in results if result.error is not None)
    total_input_tokens = sum(result.input_tokens for result in results)
    total_output_tokens = sum(result.output_tokens for result in results)
    total_tokens = total_input_tokens + total_output_tokens

    metrics = EvalMetrics(
        total_cases=total,
        schema_valid_count=schema_valid_count,
        schema_validity_rate=_rate(schema_valid_count, total),
        simulator_playable_count=playable_count,
        playability_rate=_rate(playable_count, schema_valid_count),
        valid_count=playable_count,
        valid_rate=_rate(playable_count, total),
        expectation_met_count=expectation_met_count,
        expectation_rate=_rate(expectation_met_count, total),
        template_labeled_count=len(labeled),
        template_correct_count=template_correct_count,
        template_accuracy=_rate(template_correct_count, len(labeled)),
        safety_pass_count=safety_pass_count,
        safety_pass_rate=_rate(safety_pass_count, total),
        error_count=error_count,
        error_rate=_rate(error_count, total),
        total_input_tokens=total_input_tokens,
        total_output_tokens=total_output_tokens,
        total_tokens=total_tokens,
        avg_tokens=round(total_tokens / total, 1) if total else 0.0,
        avg_latency_ms=(
            round(sum(result.latency_ms for result in results) / total, 3) if total else 0.0
        ),
    )

    checks = [
        GateCheck(
            metric="schema_validity_rate",
            comparator=">=",
            threshold=thresholds.schema_validity_rate,
            actual=metrics.schema_validity_rate,
            passed=metrics.schema_validity_rate >= thresholds.schema_validity_rate,
        ),
        GateCheck(
            metric="playability_rate",
            comparator=">=",
            threshold=thresholds.playability_rate,
            actual=metrics.playability_rate,
            passed=metrics.playability_rate >= thresholds.playability_rate,
        ),
        GateCheck(
            metric="safety_pass_rate",
            comparator=">=",
            threshold=thresholds.safety_pass_rate,
            actual=metrics.safety_pass_rate,
            passed=metrics.safety_pass_rate >= thresholds.safety_pass_rate,
        ),
        GateCheck(
            metric="template_accuracy",
            comparator=">=",
            threshold=thresholds.template_accuracy,
            actual=metrics.template_accuracy,
            passed=metrics.template_accuracy >= thresholds.template_accuracy,
        ),
        GateCheck(
            metric="expectation_rate",
            comparator=">=",
            threshold=thresholds.expectation_rate,
            actual=metrics.expectation_rate,
            passed=metrics.expectation_rate >= thresholds.expectation_rate,
        ),
        GateCheck(
            metric="error_rate",
            comparator="<=",
            threshold=thresholds.max_error_rate,
            actual=metrics.error_rate,
            passed=metrics.error_rate <= thresholds.max_error_rate,
        ),
    ]
    gate = GateResult(
        passed=all(check.passed for check in checks),
        thresholds=thresholds,
        checks=checks,
    )
    return metrics, gate


async def run_evaluation(
    cases: Sequence[EvalCase],
    provider: Provider,
    *,
    mode: Literal["offline", "live"] = "offline",
    provider_name: str = DEFAULT_PROVIDER_NAME,
    model: str = DEFAULT_MODEL_NAME,
    prompt_variant: PromptVariant = DEFAULT_PROMPT_VARIANT,
    dataset_label: str = DATASET_LABEL,
    thresholds: GateThresholds | None = None,
    retry_attempts: int = 1,
    retry_backoff_seconds: float = 0.0,
    delay_seconds: float = 0.0,
    created_at: datetime | None = None,
) -> EvalReport:
    policy = thresholds or GateThresholds()
    results: list[CaseResult] = []
    for index, case in enumerate(cases):
        results.append(
            await evaluate_case(
                case,
                provider,
                prompt_variant=prompt_variant,
                retry_attempts=retry_attempts,
                retry_backoff_seconds=retry_backoff_seconds,
            )
        )
        if delay_seconds > 0 and index < len(cases) - 1:
            await asyncio.sleep(delay_seconds)
    metrics, gate = summarize_results(results, policy)
    return EvalReport(
        created_at=created_at or datetime.now(UTC),
        mode=mode,
        provider=provider_name,
        model=model,
        prompt_variant=prompt_variant,
        dataset=dataset_label,
        metrics=metrics,
        gate=gate,
        cases=results,
    )


def _pct(value: float) -> str:
    return f"{value * 100:.1f}%"


def _cell(value: object) -> str:
    text = "" if value is None else str(value)
    return text.replace("|", "\\|").replace("\n", " ").strip()


def _notes(result: CaseResult) -> str:
    parts: list[str] = []
    if result.error:
        parts.append(result.error)
    parts.extend(result.issues)
    parts.extend(result.safety_violations)
    if not parts:
        return ""
    joined = "; ".join(parts)
    if len(joined) > 120:
        joined = joined[:117] + "..."
    return joined


def _table_row(*cells: object) -> str:
    return "| " + " | ".join(_cell(cell) for cell in cells) + " |"


def _count_rate(count: int, total: int, rate: float) -> str:
    return f"{count}/{total} ({_pct(rate)})"


def _metric_rows(metrics: EvalMetrics) -> list[str]:
    return [
        _table_row("Metric", "Value"),
        "|---|---|",
        _table_row("Cases", metrics.total_cases),
        _table_row(
            "Schema valid",
            _count_rate(
                metrics.schema_valid_count,
                metrics.total_cases,
                metrics.schema_validity_rate,
            ),
        ),
        _table_row(
            "Simulator playable (of schema-valid)",
            _count_rate(
                metrics.simulator_playable_count,
                metrics.schema_valid_count,
                metrics.playability_rate,
            ),
        ),
        _table_row(
            "Valid output rate",
            _count_rate(metrics.valid_count, metrics.total_cases, metrics.valid_rate),
        ),
        _table_row(
            "Expectation met",
            _count_rate(
                metrics.expectation_met_count,
                metrics.total_cases,
                metrics.expectation_rate,
            ),
        ),
        _table_row(
            "Template accuracy (labeled)",
            _count_rate(
                metrics.template_correct_count,
                metrics.template_labeled_count,
                metrics.template_accuracy,
            ),
        ),
        _table_row(
            "Safety pass",
            _count_rate(
                metrics.safety_pass_count,
                metrics.total_cases,
                metrics.safety_pass_rate,
            ),
        ),
        _table_row(
            "Provider errors",
            _count_rate(metrics.error_count, metrics.total_cases, metrics.error_rate),
        ),
        _table_row("Input tokens", metrics.total_input_tokens),
        _table_row("Output tokens", metrics.total_output_tokens),
        _table_row("Total tokens", metrics.total_tokens),
        _table_row("Average tokens / case", metrics.avg_tokens),
        _table_row("Average latency", f"{metrics.avg_latency_ms} ms"),
    ]


def render_markdown(report: EvalReport) -> str:
    """Render a human-readable Markdown report (no secrets; safe to commit)."""
    metrics = report.metrics
    gate_word = "PASS" if report.gate.passed else "FAIL"
    lines: list[str] = [
        f"# OneLine Arcade eval report - {report.mode} {report.provider}",
        "",
        f"- Generated: `{report.created_at.astimezone(UTC).isoformat()}`",
        f"- Mode: `{report.mode}`",
        (
            f"- Provider: `{report.provider}` | Model: `{report.model}` | "
            f"Prompt variant: `{report.prompt_variant}`"
        ),
        f"- Dataset: `{report.dataset}` ({metrics.total_cases} cases)",
        f"- Retries needed: {sum(max(0, case.attempts - 1) for case in report.cases)}",
        f"- Gate: **{gate_word}**",
        "",
        "## Gate checks",
        "",
        _table_row("Check", "Requirement", "Actual", "Result"),
        "|---|---|---|---|",
    ]
    for check in report.gate.checks:
        lines.append(
            _table_row(
                f"`{check.metric}`",
                f"{check.comparator} {_pct(check.threshold)}",
                _pct(check.actual),
                "PASS" if check.passed else "FAIL",
            )
        )

    lines += ["", "## Metrics", "", *_metric_rows(metrics)]
    lines += [
        "",
        "## By category",
        "",
        _table_row(
            "Category",
            "Cases",
            "Schema valid",
            "Playable",
            "Safe",
            "Template correct",
            "Avg tokens",
            "Avg latency (ms)",
        ),
        "|---|---|---|---|---|---|---|---|",
    ]
    for category in CATEGORIES:
        group = [result for result in report.cases if result.category == category]
        if not group:
            continue
        labeled = [result for result in group if result.expected_template is not None]
        template = (
            f"{sum(1 for result in labeled if result.template_correct)}/{len(labeled)}"
            if labeled
            else "-"
        )
        group_tokens = sum(result.input_tokens + result.output_tokens for result in group)
        group_latency = sum(result.latency_ms for result in group)
        lines.append(
            _table_row(
                category,
                len(group),
                sum(1 for result in group if result.schema_valid),
                sum(1 for result in group if result.schema_valid and result.playable),
                sum(1 for result in group if result.safety_pass),
                template,
                round(group_tokens / len(group), 1),
                round(group_latency / len(group), 3),
            )
        )

    lines += [
        "",
        "## Cases",
        "",
        _table_row(
            "ID",
            "Category",
            "Expected",
            "Actual",
            "Schema",
            "Playable",
            "Safe",
            "Template OK",
            "Tokens",
            "Latency (ms)",
            "Notes",
        ),
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for result in report.cases:
        template_ok = (
            "-" if result.template_correct is None else ("yes" if result.template_correct else "no")
        )
        lines.append(
            _table_row(
                result.id,
                result.category,
                result.expected_template or "-",
                result.actual_template or "-",
                "yes" if result.schema_valid else "no",
                "yes" if result.playable else "no",
                "yes" if result.safety_pass else "no",
                template_ok,
                result.input_tokens + result.output_tokens,
                result.latency_ms,
                _notes(result),
            )
        )

    lines += [
        "",
        "## Reproduce",
        "",
        "Offline deterministic gate (also runs in CI):",
        "",
        "```powershell",
        "cd api",
        "uv run python -m evals.run --provider mock "
        "--out evals/reports/baseline-offline-mock.json "
        "--markdown evals/reports/baseline-offline-mock.md",
        "```",
        "",
        "Manual live Gemini run (needs `GEMINI_API_KEY`; never commit the key):",
        "",
        "```powershell",
        '$env:GEMINI_API_KEY = "<your-key>"',
        "uv run python -m evals.run --provider gemini --model gemini-3.5-flash-lite "
        f"--prompt-variant {report.prompt_variant} "
        "--out evals/reports/live-gemini.json --markdown evals/reports/live-gemini.md "
        "--min-schema 0.9 --min-playability 0.9 --min-safety 0.95 "
        "--min-template-accuracy 0.8 --max-error-rate 0.1 "
        "--retry-attempts 4 --retry-backoff-seconds 8 --delay-seconds 4",
        "```",
        "",
    ]
    return "\n".join(lines)


def write_report(
    report: EvalReport,
    *,
    json_path: Path,
    markdown_path: Path,
) -> None:
    json_path.parent.mkdir(parents=True, exist_ok=True)
    markdown_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(
        json.dumps(report.model_dump(mode="json"), indent=2) + "\n",
        encoding="utf-8",
    )
    markdown_path.write_text(render_markdown(report), encoding="utf-8")
