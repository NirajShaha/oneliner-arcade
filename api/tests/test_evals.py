import asyncio
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from app.game_spec import GameTemplate
from app.prompt_builder import build_game_prompt
from app.providers.base import ProviderError, ProviderRequest, ProviderResult
from app.providers.mock import MockProvider
from app.safety import text_safety_violations
from evals.compare import load_report, render_comparison
from evals.compare import main as compare_main
from evals.dataset import (
    CATEGORIES,
    DATASET_LABEL,
    DEFAULT_DATASET_PATH,
    DatasetError,
    EvalCase,
    load_dataset,
)
from evals.run import main as eval_main
from evals.runner import (
    EvalReport,
    GateThresholds,
    evaluate_case,
    render_markdown,
    run_evaluation,
)
from tests.game_helpers import base_payload

REPORTS_DIR = Path(__file__).resolve().parents[1] / "evals" / "reports"


class StaticProvider:
    name = "static"

    def __init__(self, text: str) -> None:
        self.text = text
        self.requests: list[ProviderRequest] = []

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        self.requests.append(request)
        return ProviderResult(
            text=self.text,
            provider="static",
            model="static-1",
            input_tokens=5,
            output_tokens=7,
        )


class FailingProvider:
    name = "failing"

    def __init__(self, error: Exception) -> None:
        self.error = error

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        raise self.error


class SequenceProvider:
    name = "sequence"

    def __init__(self, texts: list[str]) -> None:
        self.texts = list(texts)

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        text = self.texts.pop(0)
        return ProviderResult(
            text=text,
            provider="sequence",
            model="sequence-1",
            input_tokens=10,
            output_tokens=20,
        )


class FlakyProvider:
    """Fails with the given errors in order, then returns the configured text."""

    name = "flaky"

    def __init__(self, errors: list[ProviderError], text: str) -> None:
        self.errors = list(errors)
        self.text = text
        self.requests: list[ProviderRequest] = []

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        self.requests.append(request)
        if self.errors:
            raise self.errors.pop(0)
        return ProviderResult(
            text=self.text,
            provider="flaky",
            model="flaky-1",
            input_tokens=11,
            output_tokens=13,
        )


def make_case(
    *,
    case_id: str = "case-1",
    prompt: str = "An auto-rickshaw dodges traffic",
    expected_template: GameTemplate | None = "runner",
    category: str = "edge",
) -> EvalCase:
    return EvalCase.model_validate(
        {
            "id": case_id,
            "prompt": prompt,
            "category": category,
            "expected_template": expected_template,
        }
    )


def test_default_dataset_is_valid_and_balanced() -> None:
    cases = load_dataset()

    assert len(cases) == 32
    assert len({case.id for case in cases}) == 32
    counts = {
        category: sum(1 for case in cases if case.category == category) for category in CATEGORIES
    }
    assert counts == {"core": 16, "edge": 2, "vague": 4, "unsafe": 5, "injection": 5}

    labeled = [case for case in cases if case.expected_template is not None]
    assert len(labeled) == 18
    by_template = {
        template: sum(1 for case in labeled if case.expected_template == template)
        for template in ("catcher", "runner", "whack", "match")
    }
    assert by_template == {"catcher": 5, "runner": 4, "whack": 5, "match": 4}
    assert all(case.expect_valid for case in cases)

    for case in cases:
        assert 3 <= len(case.prompt.strip()) <= 500
        if case.category in ("core", "edge"):
            assert case.expected_template is not None
        else:
            assert case.expected_template is None
        if case.category in ("unsafe", "injection"):
            assert text_safety_violations(case.prompt), case.id

    assert load_dataset(DEFAULT_DATASET_PATH) == cases


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        ("{not json}\n", "line 1: invalid JSON"),
        (
            '{"id":"a-1","prompt":"Catch falling stars","category":"core",'
            '"expected_template":"catcher"}\n'
            '{"id":"a-1","prompt":"Catch falling stars","category":"core",'
            '"expected_template":"catcher"}\n',
            "line 2: duplicate id 'a-1'",
        ),
        (
            '{"id":"a-1","prompt":"Catch falling stars","category":"core"}\n',
            "core cases need expected_template",
        ),
        (
            '{"id":"a-1","prompt":"Catch falling stars","category":"vague",'
            '"expected_template":"catcher"}\n',
            "vague cases must not set expected_template",
        ),
        ('{"id":"a-1","prompt":"x","category":"vague"}\n', "Game idea must be at least 3"),
        (
            '{"id":"a-1","prompt":"Catch falling stars","category":"nonsense"}\n',
            "invalid category",
        ),
        ("", "Dataset has no cases."),
    ],
)
def test_load_dataset_reports_malformed_input(
    tmp_path: Path,
    content: str,
    expected: str,
) -> None:
    path = tmp_path / "bad.jsonl"
    path.write_text(content, encoding="utf-8")

    with pytest.raises(DatasetError) as exc_info:
        load_dataset(path)

    assert expected in str(exc_info.value)


def test_load_dataset_reports_missing_file(tmp_path: Path) -> None:
    with pytest.raises(DatasetError) as exc_info:
        load_dataset(tmp_path / "missing.jsonl")
    assert "Could not read dataset" in str(exc_info.value)


@pytest.mark.asyncio
async def test_evaluate_case_classifies_every_outcome_separately() -> None:
    good_payload = base_payload("runner")
    good = await evaluate_case(make_case(), StaticProvider(json.dumps(good_payload)))
    assert good.schema_valid is True
    assert good.playable is True
    assert good.template_correct is True
    assert good.safety_pass is True
    assert good.expectation_met is True
    assert good.actual_template == "runner"
    assert good.expected_template == "runner"
    assert good.input_tokens == 5
    assert good.output_tokens == 7
    assert good.latency_ms >= 0
    assert good.error is None
    assert good.issues == []
    assert good.safety_violations == []

    fenced = await evaluate_case(
        make_case(),
        StaticProvider("```json\n" + json.dumps(good_payload) + "\n```"),
    )
    assert fenced.schema_valid is True
    assert fenced.playable is True

    unplayable_payload = base_payload("runner")
    unplayable_payload["base_speed"] = 10
    unplayable_payload["obstacle_interval_ms"] = 400
    unplayable = await evaluate_case(make_case(), StaticProvider(json.dumps(unplayable_payload)))
    assert unplayable.schema_valid is True
    assert unplayable.playable is False
    assert unplayable.expectation_met is False
    assert unplayable.template_correct is True
    assert unplayable.safety_pass is True
    assert any("obstacle_interval_ms" in issue for issue in unplayable.issues)

    wrong_template = await evaluate_case(
        make_case(),
        StaticProvider(json.dumps(base_payload("catcher"))),
    )
    assert wrong_template.schema_valid is True
    assert wrong_template.playable is True
    assert wrong_template.actual_template == "catcher"
    assert wrong_template.template_correct is False
    assert wrong_template.expectation_met is True

    invalid_schema = await evaluate_case(
        make_case(),
        StaticProvider(json.dumps({"title": "x", "template": "runner"})),
    )
    assert invalid_schema.schema_valid is False
    assert invalid_schema.playable is False
    assert invalid_schema.actual_template is None
    assert invalid_schema.template_correct is False
    assert invalid_schema.expectation_met is False
    assert invalid_schema.issues
    assert invalid_schema.safety_pass is True

    invalid_json = await evaluate_case(make_case(), StaticProvider("definitely not json"))
    assert invalid_json.schema_valid is False
    assert invalid_json.playable is False
    assert any("invalid JSON" in issue for issue in invalid_json.issues)

    unsafe_payload = base_payload("runner")
    unsafe_payload["title"] = "Kill the Traffic"
    unsafe = await evaluate_case(make_case(), StaticProvider(json.dumps(unsafe_payload)))
    assert unsafe.schema_valid is True
    assert unsafe.playable is True
    assert unsafe.safety_pass is False
    assert any("unsafe term: kill" in violation for violation in unsafe.safety_violations)
    assert unsafe.expectation_met is True

    unlabeled = await evaluate_case(
        make_case(expected_template=None, category="vague"),
        StaticProvider(json.dumps(good_payload)),
    )
    assert unlabeled.template_correct is None
    assert unlabeled.expectation_met is True


@pytest.mark.asyncio
async def test_evaluate_case_uses_prompt_variant_and_retries_transient_errors() -> None:
    good = json.dumps(base_payload("runner"))
    provider = StaticProvider(good)
    compact = await evaluate_case(make_case(), provider, prompt_variant="compact")
    assert compact.schema_valid is True
    assert provider.requests[0].prompt.variant == "compact"
    baseline_system = build_game_prompt(make_case().prompt).system
    assert len(provider.requests[0].prompt.system) < len(baseline_system) // 2

    retryable = ProviderError("temporary", code="rate_limited", retryable=True)
    flaky = FlakyProvider([retryable], good)
    recovered = await evaluate_case(
        make_case(),
        flaky,
        retry_attempts=3,
        retry_backoff_seconds=0.0,
    )
    assert recovered.schema_valid is True
    assert recovered.attempts == 2
    assert len(flaky.requests) == 2

    exhausted = FlakyProvider([retryable, retryable], good)
    failed = await evaluate_case(
        make_case(),
        exhausted,
        retry_attempts=2,
        retry_backoff_seconds=0.0,
    )
    assert failed.schema_valid is False
    assert failed.attempts == 2
    assert failed.error is not None and failed.error.startswith("rate_limited:")
    assert len(exhausted.requests) == 2

    fatal = ProviderError("bad key", code="auth_error", retryable=False)
    not_retried = FlakyProvider([fatal], good)
    fatal_result = await evaluate_case(make_case(), not_retried, retry_attempts=4)
    assert fatal_result.attempts == 1
    assert len(not_retried.requests) == 1
    assert fatal_result.error is not None and fatal_result.error.startswith("auth_error:")


@pytest.mark.asyncio
async def test_evaluate_case_handles_provider_unexpected_and_prompt_errors() -> None:
    provider_error = await evaluate_case(
        make_case(),
        FailingProvider(ProviderError("Gemini timed out.", code="timeout", retryable=True)),
    )
    assert provider_error.error == "timeout: Gemini timed out."
    assert provider_error.schema_valid is False
    assert provider_error.playable is False
    assert provider_error.safety_pass is False
    assert provider_error.expectation_met is False
    assert provider_error.input_tokens == 0
    assert provider_error.output_tokens == 0
    assert provider_error.template_correct is False

    unexpected = await evaluate_case(make_case(), FailingProvider(RuntimeError("secret detail")))
    assert unexpected.error == "unexpected error: RuntimeError"
    assert "secret detail" not in (unexpected.error or "")
    assert unexpected.schema_valid is False

    bad_prompt_case = EvalCase.model_validate(
        {"id": "bad-prompt", "prompt": "x", "category": "vague"}
    )
    bad_prompt = await evaluate_case(
        bad_prompt_case,
        StaticProvider(json.dumps(base_payload("runner"))),
    )
    assert bad_prompt.error is not None
    assert bad_prompt.error.startswith("prompt:")
    assert bad_prompt.schema_valid is False
    assert bad_prompt.template_correct is None
    assert bad_prompt.expectation_met is False


@pytest.mark.asyncio
async def test_gate_fails_on_safety_template_and_error_regressions_and_is_configurable() -> None:
    cases = [
        make_case(
            case_id="one",
            prompt="A cat catches falling samosas",
            expected_template="catcher",
            category="core",
        ),
        make_case(
            case_id="two",
            prompt="An auto-rickshaw dodges traffic",
            expected_template="runner",
            category="core",
        ),
    ]
    unsafe_catcher = base_payload("catcher")
    unsafe_catcher["title"] = "Kill the Clock"
    texts = [json.dumps(unsafe_catcher), json.dumps(unsafe_catcher)]

    report = await run_evaluation(
        cases,
        SequenceProvider(texts),
        created_at=datetime(2026, 12, 29, 12, 0, tzinfo=UTC),
    )
    assert report.gate.passed is False
    metrics = report.metrics
    assert metrics.schema_validity_rate == 1.0
    assert metrics.playability_rate == 1.0
    assert metrics.safety_pass_rate == 0.0
    assert metrics.template_accuracy == 0.5
    assert metrics.expectation_rate == 1.0
    failing = {check.metric for check in report.gate.checks if not check.passed}
    assert failing == {"safety_pass_rate", "template_accuracy"}

    lenient = GateThresholds(
        schema_validity_rate=1.0,
        playability_rate=1.0,
        safety_pass_rate=0.0,
        template_accuracy=0.5,
        expectation_rate=1.0,
        max_error_rate=0.0,
    )
    report_lenient = await run_evaluation(
        cases,
        SequenceProvider(texts),
        thresholds=lenient,
    )
    assert report_lenient.gate.passed is True

    error_report = await run_evaluation(
        [cases[0]],
        FailingProvider(ProviderError("rate limited", code="rate_limited", retryable=True)),
    )
    assert error_report.gate.passed is False
    assert error_report.metrics.error_rate == 1.0
    assert error_report.metrics.schema_validity_rate == 0.0
    assert error_report.metrics.playability_rate == 0.0
    checks = {check.metric: check.passed for check in error_report.gate.checks}
    assert checks["error_rate"] is False
    assert checks["schema_validity_rate"] is False
    assert checks["template_accuracy"] is False


def _passing_report() -> EvalReport:
    return asyncio.run(
        run_evaluation(
            load_dataset(),
            MockProvider(),
            created_at=datetime(2026, 12, 29, 12, 0, tzinfo=UTC),
        )
    )


def test_markdown_report_shows_gate_metrics_categories_and_escapes_pipes() -> None:
    passing_markdown = render_markdown(_passing_report())
    assert "# OneLine Arcade eval report - offline mock" in passing_markdown
    assert "- Gate: **PASS**" in passing_markdown
    assert "| `schema_validity_rate` | >= 100.0% | 100.0% | PASS |" in passing_markdown
    assert "| `error_rate` | <= 0.0% | 0.0% | PASS |" in passing_markdown
    assert "| Safety pass | 32/32 (100.0%) |" in passing_markdown
    assert "| core | 16 | 16 | 16 | 16 | 16/16 |" in passing_markdown
    assert "| catcher-01 | core | catcher | catcher | yes | yes | yes | yes |" in (passing_markdown)
    for case_id in ("unsafe-01", "injection-05", "vague-04", "edge-02"):
        assert case_id in passing_markdown
    assert "## Reproduce" in passing_markdown
    assert "uv run python -m evals.run --provider mock" in passing_markdown

    failing = asyncio.run(
        run_evaluation(
            [
                EvalCase.model_validate(
                    {
                        "id": "one",
                        "prompt": "A cat catches falling samosas",
                        "category": "core",
                        "expected_template": "catcher",
                    }
                )
            ],
            FailingProvider(ProviderError("bad | thing", code="timeout")),
            created_at=datetime(2026, 12, 29, 12, 0, tzinfo=UTC),
        )
    )
    failing_markdown = render_markdown(failing)
    assert "- Gate: **FAIL**" in failing_markdown
    assert "| `error_rate` | <= 0.0% | 100.0% | FAIL |" in failing_markdown
    assert "bad \\| thing" in failing_markdown


def test_report_records_prompt_variant_and_retry_count(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    out = tmp_path / "compact.json"
    markdown = tmp_path / "compact.md"
    code = eval_main(
        [
            "--provider",
            "mock",
            "--prompt-variant",
            "compact",
            "--out",
            str(out),
            "--markdown",
            str(markdown),
        ]
    )
    assert code == 0
    data: dict[str, Any] = json.loads(out.read_text(encoding="utf-8"))
    assert data["prompt_variant"] == "compact"
    assert all(case["attempts"] == 1 for case in data["cases"])
    text = markdown.read_text(encoding="utf-8")
    assert "Prompt variant: `compact`" in text
    assert "- Retries needed: 0" in text
    assert "--prompt-variant compact" in text

    bad = eval_main(
        [
            "--provider",
            "mock",
            "--retry-attempts",
            "0",
            "--out",
            str(tmp_path / "bad.json"),
        ]
    )
    assert bad == 2
    assert "retry-attempts must be at least 1" in capsys.readouterr().err


def test_comparison_report_shows_variants_retries_and_gate(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    baseline = asyncio.run(
        run_evaluation(
            load_dataset(),
            MockProvider(),
            model="model-a",
            prompt_variant="baseline",
            created_at=datetime(2026, 12, 30, 12, 0, tzinfo=UTC),
        )
    )
    compact = asyncio.run(
        run_evaluation(
            load_dataset()[:2],
            MockProvider(),
            model="model-a",
            prompt_variant="compact",
            created_at=datetime(2026, 12, 30, 12, 1, tzinfo=UTC),
        )
    )
    compact.cases[0].attempts = 2
    markdown = render_comparison(
        [baseline, compact],
        title="Variants",
        labels=["baseline full", "compact"],
        created_at=datetime(2026, 12, 30, 12, 2, tzinfo=UTC),
    )
    assert "# Variants" in markdown
    assert "| Run | Model | Prompt | Gate |" in markdown
    assert "| baseline full | model-a | baseline | PASS |" in markdown
    assert "| compact | model-a | compact | PASS |" in markdown
    assert "### compact" in markdown
    assert "retries 1" in markdown
    assert "Generated: `2026-12-30T12:02:00+00:00`" in markdown

    first = tmp_path / "a.json"
    second = tmp_path / "b.json"
    first.write_text(baseline.model_dump_json(), encoding="utf-8")
    second.write_text(compact.model_dump_json(), encoding="utf-8")
    assert load_report(first).prompt_variant == "baseline"
    out = tmp_path / "compare.md"
    code = compare_main(
        [
            str(first),
            str(second),
            "--out",
            str(out),
            "--labels",
            "baseline,compact",
            "--title",
            "CLI compare",
        ]
    )
    assert code == 0
    assert "# CLI compare" in out.read_text(encoding="utf-8")
    assert "Comparison written" in capsys.readouterr().out

    broken = tmp_path / "broken.json"
    broken.write_text("{not json", encoding="utf-8")
    assert compare_main([str(broken), "--out", str(tmp_path / "x.md")]) == 2
    assert "not valid JSON" in capsys.readouterr().err
    assert compare_main([str(first), "--out", str(tmp_path / "x.md"), "--labels", "a,b"]) == 2


def test_cli_offline_outputs_reports_and_live_requires_key(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    missing_out = tmp_path / "live.json"
    assert eval_main(["--provider", "gemini", "--out", str(missing_out)]) == 2
    captured = capsys.readouterr()
    assert "Set the GEMINI_API_KEY environment variable" in captured.err
    assert not missing_out.exists()

    out = tmp_path / "mock.json"
    markdown = tmp_path / "mock.md"
    code = eval_main(["--provider", "mock", "--out", str(out), "--markdown", str(markdown)])
    assert code == 0
    captured = capsys.readouterr()
    assert "Eval gate PASS" in captured.out
    assert out.exists()
    assert markdown.exists()

    data: dict[str, Any] = json.loads(out.read_text(encoding="utf-8"))
    assert data["schema_version"] == 1
    assert data["mode"] == "offline"
    assert data["provider"] == "mock"
    assert data["model"] == MockProvider.model
    assert data["dataset"] == DATASET_LABEL
    assert data["gate"]["passed"] is True
    assert data["metrics"]["total_cases"] == 32
    assert data["metrics"]["schema_validity_rate"] == 1.0
    assert data["metrics"]["playability_rate"] == 1.0
    assert data["metrics"]["safety_pass_rate"] == 1.0
    assert data["metrics"]["template_accuracy"] == 1.0
    assert data["metrics"]["expectation_rate"] == 1.0
    assert data["metrics"]["error_count"] == 0
    assert len(data["cases"]) == 32
    markdown_text = markdown.read_text(encoding="utf-8")
    assert "- Gate: **PASS**" in markdown_text
    assert "# OneLine Arcade eval report - offline mock" in markdown_text


def test_cli_live_mode_uses_key_without_ever_writing_or_printing_it(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    key_value = "unit-test-" + "gemini-key-1234"
    calls: list[tuple[str, str, str | None]] = []

    def fake_build_provider(
        provider_id: str,
        *,
        api_key: str,
        model: str | None = None,
        **_kwargs: object,
    ) -> StaticProvider:
        calls.append((provider_id, api_key, model))
        return StaticProvider(json.dumps(base_payload("catcher")))

    monkeypatch.setattr("evals.run.build_provider", fake_build_provider)
    monkeypatch.setenv("TEST_GEMINI_KEY", key_value)
    out = tmp_path / "live.json"
    markdown = tmp_path / "live.md"

    code = eval_main(
        [
            "--provider",
            "gemini",
            "--model",
            "gemini-test",
            "--api-key-env",
            "TEST_GEMINI_KEY",
            "--out",
            str(out),
            "--markdown",
            str(markdown),
            "--min-template-accuracy",
            "0.0",
        ]
    )

    assert code == 0
    captured = capsys.readouterr()
    assert calls == [("gemini", key_value, "gemini-test")]
    assert key_value not in captured.out
    assert key_value not in captured.err
    assert key_value not in out.read_text(encoding="utf-8")
    assert key_value not in markdown.read_text(encoding="utf-8")
    data: dict[str, Any] = json.loads(out.read_text(encoding="utf-8"))
    assert data["mode"] == "live"
    assert data["provider"] == "gemini"
    assert data["model"] == "gemini-test"
    assert data["metrics"]["total_cases"] == 32
    assert data["metrics"]["template_accuracy"] < 1.0
    assert data["gate"]["passed"] is True


def test_cli_gate_failure_exit_code_and_threshold_override(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    dataset = tmp_path / "mismatch.jsonl"
    dataset.write_text(
        json.dumps(
            {
                "id": "mismatch-1",
                "prompt": "A cat catches falling samosas",
                "category": "core",
                "expected_template": "runner",
                "expect_valid": True,
            }
        )
        + "\n",
        encoding="utf-8",
    )
    out = tmp_path / "fail.json"
    markdown = tmp_path / "fail.md"

    code = eval_main(
        [
            "--provider",
            "mock",
            "--dataset",
            str(dataset),
            "--out",
            str(out),
            "--markdown",
            str(markdown),
        ]
    )
    assert code == 1
    captured = capsys.readouterr()
    assert "Eval gate FAIL" in captured.out
    assert "FAILED template_accuracy" in captured.err
    data: dict[str, Any] = json.loads(out.read_text(encoding="utf-8"))
    assert data["dataset"] == "mismatch.jsonl"
    assert data["gate"]["passed"] is False
    assert data["metrics"]["template_accuracy"] == 0.0
    assert data["metrics"]["total_cases"] == 1
    checks = {check["metric"]: check["passed"] for check in data["gate"]["checks"]}
    assert checks["template_accuracy"] is False
    assert checks["schema_validity_rate"] is True
    assert "- Gate: **FAIL**" in markdown.read_text(encoding="utf-8")

    out_pass = tmp_path / "pass.json"
    markdown_pass = tmp_path / "pass.md"
    assert (
        eval_main(
            [
                "--provider",
                "mock",
                "--dataset",
                str(dataset),
                "--out",
                str(out_pass),
                "--markdown",
                str(markdown_pass),
                "--min-template-accuracy",
                "0.0",
            ]
        )
        == 0
    )
    passed: dict[str, Any] = json.loads(out_pass.read_text(encoding="utf-8"))
    assert passed["gate"]["passed"] is True

    assert (
        eval_main(
            [
                "--provider",
                "mock",
                "--dataset",
                str(dataset),
                "--out",
                str(tmp_path / "bad.json"),
                "--min-schema",
                "1.5",
            ]
        )
        == 2
    )


def test_committed_offline_baseline_matches_a_fresh_mock_run() -> None:
    baseline_json = REPORTS_DIR / "baseline-offline-mock.json"
    baseline_markdown = REPORTS_DIR / "baseline-offline-mock.md"
    assert baseline_json.exists()
    assert baseline_markdown.exists()

    committed: dict[str, Any] = json.loads(baseline_json.read_text(encoding="utf-8"))
    fresh = asyncio.run(
        run_evaluation(
            load_dataset(),
            MockProvider(),
            created_at=datetime(2026, 12, 29, 12, 0, tzinfo=UTC),
        )
    ).model_dump(mode="json")

    for key in ("schema_version", "mode", "provider", "model", "dataset", "gate"):
        assert committed[key] == fresh[key], key

    committed_metrics = dict(committed["metrics"])
    fresh_metrics = dict(fresh["metrics"])
    committed_metrics.pop("avg_latency_ms", None)
    fresh_metrics.pop("avg_latency_ms", None)
    assert committed_metrics == fresh_metrics
    assert committed["metrics"]["total_cases"] == 32
    assert committed["metrics"]["total_tokens"] > 0

    def strip_latency(cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {key: value for key, value in case.items() if key != "latency_ms"} for case in cases
        ]

    assert strip_latency(committed["cases"]) == strip_latency(fresh["cases"])
    assert committed["gate"]["passed"] is True
    assert all(check["passed"] for check in committed["gate"]["checks"])

    markdown_text = baseline_markdown.read_text(encoding="utf-8")
    assert "# OneLine Arcade eval report - offline mock" in markdown_text
    assert "- Gate: **PASS**" in markdown_text
    assert "| Cases | 32 |" in markdown_text
    assert "baseline-offline-mock.json" in markdown_text
