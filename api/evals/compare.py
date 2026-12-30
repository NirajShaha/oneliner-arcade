"""Compare several eval reports side by side (prompt/model variants).

Usage:

    uv run python -m evals.compare \
        --out evals/reports/live-comparison-gemini-2026-12-30.md \
        --title "OneLine Arcade live eval comparison - Gemini (30 Dec 2026)" \
        evals/reports/live-gemini-3-5-flash-lite-baseline.json \
        evals/reports/live-gemini-3-5-flash-lite-compact.json \
        evals/reports/live-gemini-3-6-flash-baseline.json
"""

import argparse
import json
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from evals.runner import EvalReport


class CompareError(ValueError):
    """Raised when a report file cannot be loaded or parsed."""


def load_report(path: Path) -> EvalReport:
    try:
        raw: Any = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise CompareError(f"Could not read report {path}: {exc}") from None
    except json.JSONDecodeError as exc:
        raise CompareError(f"Report {path} is not valid JSON: {exc.msg}") from None
    try:
        return EvalReport.model_validate(raw)
    except ValidationError as exc:
        raise CompareError(
            f"Report {path} does not match EvalReport: {exc.error_count()} error(s)"
        ) from None


def _pct(value: float) -> str:
    return f"{value * 100:.1f}%"


def _cell(value: object) -> str:
    text = "" if value is None else str(value)
    return text.replace("|", "\\|").replace("\n", " ").strip()


def _row(*cells: object) -> str:
    return "| " + " | ".join(_cell(cell) for cell in cells) + " |"


def _label_for(report: EvalReport, index: int, used: set[str]) -> str:
    base = f"{report.model} / {report.prompt_variant}"
    label = base if base not in used else f"{base} #{index}"
    used.add(label)
    return label


def render_comparison(
    reports: Sequence[EvalReport],
    *,
    title: str = "OneLine Arcade eval comparison",
    labels: Sequence[str] | None = None,
    created_at: datetime | None = None,
) -> str:
    if not reports:
        raise CompareError("At least one report is required.")
    if labels is not None and len(labels) != len(reports):
        raise CompareError("labels length must match reports length.")
    timestamp = (created_at or datetime.now(UTC)).astimezone(UTC).isoformat()
    if labels is not None:
        resolved_labels = list(labels)
    else:
        used: set[str] = set()
        resolved_labels = [
            _label_for(report, index, used) for index, report in enumerate(reports, start=1)
        ]

    lines: list[str] = [f"# {title}", "", f"- Generated: `{timestamp}`", ""]
    lines += [
        "## Comparison",
        "",
        _row(
            "Run",
            "Model",
            "Prompt",
            "Gate",
            "Schema",
            "Playable",
            "Template",
            "Safety",
            "Errors",
            "Retries",
            "Total tokens",
            "Avg tokens",
            "Avg latency (ms)",
        ),
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for report, label in zip(reports, resolved_labels, strict=True):
        metrics = report.metrics
        retries = sum(max(0, case.attempts - 1) for case in report.cases)
        lines.append(
            _row(
                label,
                report.model,
                report.prompt_variant,
                "PASS" if report.gate.passed else "FAIL",
                _pct(metrics.schema_validity_rate),
                _pct(metrics.playability_rate),
                _pct(metrics.template_accuracy),
                _pct(metrics.safety_pass_rate),
                _pct(metrics.error_rate),
                retries,
                metrics.total_tokens,
                metrics.avg_tokens,
                metrics.avg_latency_ms,
            )
        )

    lines += ["", "## Run details", ""]
    for report, label in zip(reports, resolved_labels, strict=True):
        metrics = report.metrics
        failed_checks = [check.metric for check in report.gate.checks if not check.passed]
        retries = sum(max(0, case.attempts - 1) for case in report.cases)
        error_ids = [case.id for case in report.cases if case.error is not None]
        lines.append(f"### {label}")
        lines.append("")
        lines.append(
            f"- Mode `{report.mode}` · provider `{report.provider}` · dataset `{report.dataset}` "
            f"({metrics.total_cases} cases)"
        )
        lines.append(
            f"- Schema {metrics.schema_valid_count}/{metrics.total_cases} · "
            f"playable {metrics.simulator_playable_count}/{metrics.schema_valid_count} · "
            f"template {metrics.template_correct_count}/{metrics.template_labeled_count} · "
            f"safety {metrics.safety_pass_count}/{metrics.total_cases} · "
            f"errors {metrics.error_count}/{metrics.total_cases} · retries {retries}"
        )
        lines.append(
            f"- Tokens: {metrics.total_input_tokens} input + {metrics.total_output_tokens} output "
            f"= {metrics.total_tokens} total ({metrics.avg_tokens}/case) · "
            f"avg latency {metrics.avg_latency_ms} ms"
        )
        if failed_checks:
            failed_text = ", ".join(f"`{name}`" for name in failed_checks)
            lines.append(f"- Failed gate checks: {failed_text}")
        if error_ids:
            lines.append(f"- Error cases: {', '.join(f'`{case_id}`' for case_id in error_ids)}")
        lines.append("")

    lines += [
        "## Reproduce",
        "",
        "Each run uses the 32-case dataset (`api/evals/dataset.jsonl`) with the deterministic",
        "`MockProvider` offline baseline or live Gemini (key from `GEMINI_API_KEY`, never written",
        "to reports):",
        "",
        "```powershell",
        "cd api",
        "uv run python -m evals.run --provider gemini --model gemini-3.5-flash-lite \\",
        "  --prompt-variant baseline \\",
        "  --out evals/reports/live-gemini-3-5-flash-lite-baseline.json \\",
        "  --markdown evals/reports/live-gemini-3-5-flash-lite-baseline.md \\",
        "  --min-schema 0.9 --min-playability 0.9 --min-safety 0.95 \\",
        "  --min-template-accuracy 0.8 --max-error-rate 0.1 \\",
        "  --retry-attempts 4 --retry-backoff-seconds 8 --delay-seconds 4",
        "```",
        "",
    ]
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m evals.compare",
        description="Render a Markdown comparison table for several EvalReport JSON files.",
    )
    parser.add_argument("reports", nargs="+", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--title", default="OneLine Arcade eval comparison")
    parser.add_argument(
        "--labels",
        default=None,
        help="Comma-separated run labels (must match the number of reports)",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(list(argv) if argv is not None else None)
    try:
        reports = [load_report(path) for path in args.reports]
        labels = (
            [item.strip() for item in args.labels.split(",")]
            if isinstance(args.labels, str) and args.labels.strip()
            else None
        )
        markdown = render_comparison(reports, title=str(args.title), labels=labels)
    except CompareError as exc:
        print(f"Compare error: {exc}", file=sys.stderr)
        return 2
    out_path: Path = args.out
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(markdown, encoding="utf-8")
    print(f"Comparison written: {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
