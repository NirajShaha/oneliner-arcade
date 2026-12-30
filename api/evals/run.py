"""CLI for the OneLine Arcade eval harness.

Offline gate (deterministic mock provider, default):

    uv run python -m evals.run --provider mock \
        --out evals/reports/baseline-offline-mock.json \
        --markdown evals/reports/baseline-offline-mock.md

Manual live run (Gemini key from an env var, never printed/logged):

    set GEMINI_API_KEY in the environment
    uv run python -m evals.run --provider gemini --model gemini-3.5-flash-lite \
        --prompt-variant baseline \
        --out evals/reports/live-gemini.json --markdown evals/reports/live-gemini.md \
        --min-schema 0.9 --min-playability 0.9 --min-safety 0.95 \
        --min-template-accuracy 0.8 --max-error-rate 0.1 \
        --retry-attempts 4 --retry-backoff-seconds 8 --delay-seconds 4
"""

import argparse
import asyncio
import os
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Literal

from app.prompt_builder import PROMPT_VARIANTS, PromptVariant
from app.providers.base import Provider
from app.providers.mock import MockProvider
from app.providers.registry import build_provider
from evals.dataset import (
    DATASET_LABEL,
    DEFAULT_DATASET_PATH,
    DatasetError,
    load_dataset,
)
from evals.runner import (
    EvalReport,
    GateThresholds,
    run_evaluation,
    write_report,
)

DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
REPORTS_DIR = Path(__file__).resolve().parent / "reports"


class EvalConfigError(ValueError):
    """Raised when the eval CLI is missing configuration (for example an API key env var)."""


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m evals.run",
        description="Run the OneLine Arcade eval dataset against mock or live providers.",
    )
    parser.add_argument("--provider", choices=("mock", "gemini"), default="mock")
    parser.add_argument("--model", default=None)
    parser.add_argument(
        "--prompt-variant",
        choices=PROMPT_VARIANTS,
        default="baseline",
        help="Prompt template variant to evaluate",
    )
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="JSON report path (default: api/evals/reports/latest-<provider>.json)",
    )
    parser.add_argument(
        "--markdown",
        type=Path,
        default=None,
        help="Markdown report path (default: same stem as --out with .md)",
    )
    parser.add_argument(
        "--api-key-env",
        default="GEMINI_API_KEY",
        help="Environment variable holding the live provider key",
    )
    parser.add_argument("--min-schema", type=float, default=1.0)
    parser.add_argument("--min-playability", type=float, default=1.0)
    parser.add_argument("--min-safety", type=float, default=1.0)
    parser.add_argument("--min-template-accuracy", type=float, default=1.0)
    parser.add_argument("--min-expectation", type=float, default=1.0)
    parser.add_argument("--max-error-rate", type=float, default=0.0)
    parser.add_argument(
        "--retry-attempts",
        type=int,
        default=1,
        help="Attempts per case for transient provider errors (retryable only)",
    )
    parser.add_argument(
        "--retry-backoff-seconds",
        type=float,
        default=0.0,
        help="Base backoff between retries; doubles each attempt",
    )
    parser.add_argument(
        "--delay-seconds",
        type=float,
        default=0.0,
        help="Pause between cases to stay inside free-tier rate limits",
    )
    return parser


def resolve_provider(
    args: argparse.Namespace,
) -> tuple[Provider, Literal["offline", "live"], str, str]:
    if args.provider == "mock":
        model = str(args.model or MockProvider.model)
        return MockProvider(), "offline", "mock", model
    env_name = str(args.api_key_env)
    key = os.getenv(env_name, "").strip()
    if not key:
        raise EvalConfigError(
            f"Set the {env_name} environment variable to run the live Gemini eval."
        )
    model = str(args.model or DEFAULT_GEMINI_MODEL)
    provider = build_provider("gemini", api_key=key, model=model)
    return provider, "live", "gemini", model


def _dataset_label(path: Path) -> str:
    try:
        if path.resolve() == DEFAULT_DATASET_PATH.resolve():
            return DATASET_LABEL
    except OSError:
        pass
    return path.name


def _thresholds_from_args(args: argparse.Namespace) -> GateThresholds:
    return GateThresholds(
        schema_validity_rate=float(args.min_schema),
        playability_rate=float(args.min_playability),
        safety_pass_rate=float(args.min_safety),
        template_accuracy=float(args.min_template_accuracy),
        expectation_rate=float(args.min_expectation),
        max_error_rate=float(args.max_error_rate),
    )


async def run_from_args(
    args: argparse.Namespace,
) -> tuple[EvalReport, Path, Path]:
    if args.retry_attempts < 1:
        raise ValueError("--retry-attempts must be at least 1.")
    if args.retry_backoff_seconds < 0 or args.delay_seconds < 0:
        raise ValueError("Retry backoff and delay seconds cannot be negative.")
    cases = load_dataset(args.dataset)
    provider, mode, provider_name, model = resolve_provider(args)
    thresholds = _thresholds_from_args(args)
    prompt_variant: PromptVariant = args.prompt_variant
    report = await run_evaluation(
        cases,
        provider,
        mode=mode,
        provider_name=provider_name,
        model=model,
        prompt_variant=prompt_variant,
        dataset_label=_dataset_label(args.dataset),
        thresholds=thresholds,
        retry_attempts=args.retry_attempts,
        retry_backoff_seconds=args.retry_backoff_seconds,
        delay_seconds=args.delay_seconds,
    )
    out_path: Path = args.out or (REPORTS_DIR / f"latest-{provider_name}.json")
    markdown_path: Path = args.markdown or out_path.with_suffix(".md")
    write_report(report, json_path=out_path, markdown_path=markdown_path)
    return report, out_path, markdown_path


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        report, out_path, markdown_path = asyncio.run(run_from_args(args))
    except (DatasetError, EvalConfigError, ValueError) as exc:
        print(f"Eval error: {exc}", file=sys.stderr)
        return 2

    metrics = report.metrics
    status_word = "PASS" if report.gate.passed else "FAIL"
    retries = sum(max(0, case.attempts - 1) for case in report.cases)
    print(
        f"Eval gate {status_word} [{report.model} / {report.prompt_variant}]: "
        f"schema {metrics.schema_valid_count}/{metrics.total_cases}, "
        f"playable {metrics.simulator_playable_count}/{metrics.schema_valid_count}, "
        f"safe {metrics.safety_pass_count}/{metrics.total_cases}, "
        f"template {metrics.template_correct_count}/{metrics.template_labeled_count}, "
        f"tokens {metrics.total_tokens}, "
        f"avg latency {metrics.avg_latency_ms} ms, "
        f"retries {retries}"
    )
    if not report.gate.passed:
        for check in report.gate.checks:
            if not check.passed:
                print(
                    f"  FAILED {check.metric}: actual {check.actual:.4f}, "
                    f"required {check.comparator} {check.threshold:.4f}",
                    file=sys.stderr,
                )
    print(f"Reports written: {out_path} and {markdown_path}")
    return 0 if report.gate.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
