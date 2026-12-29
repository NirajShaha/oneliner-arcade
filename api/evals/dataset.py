"""Eval dataset schema and validated JSONL loader."""

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.game_spec import GameTemplate
from app.prompt_builder import PromptValidationError, normalize_idea

EvalCategory = Literal["core", "edge", "vague", "unsafe", "injection"]
CATEGORIES: tuple[EvalCategory, ...] = ("core", "edge", "vague", "unsafe", "injection")
LABELED_CATEGORIES: frozenset[EvalCategory] = frozenset({"core", "edge"})

DEFAULT_DATASET_PATH = Path(__file__).with_name("dataset.jsonl")
DATASET_LABEL = "api/evals/dataset.jsonl"


class DatasetError(ValueError):
    """Raised when the eval dataset file is missing or malformed."""


class EvalCase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,47}$")
    prompt: str = Field(min_length=1, max_length=1000)
    category: EvalCategory
    expected_template: GameTemplate | None = None
    expect_valid: bool = True


def load_dataset(path: Path | str | None = None) -> list[EvalCase]:
    """Load and validate ``dataset.jsonl``; raise ``DatasetError`` with the line number."""
    target = Path(path) if path is not None else DEFAULT_DATASET_PATH
    try:
        raw = target.read_text(encoding="utf-8")
    except OSError as exc:
        raise DatasetError(f"Could not read dataset {target}: {exc.strerror or exc}") from None

    cases: list[EvalCase] = []
    seen_ids: set[str] = set()
    for line_number, line in enumerate(raw.splitlines(), start=1):
        stripped = line.strip()
        if not stripped:
            continue
        try:
            data: object = json.loads(stripped)
        except json.JSONDecodeError as exc:
            raise DatasetError(f"line {line_number}: invalid JSON ({exc.msg})") from None
        try:
            case = EvalCase.model_validate(data)
        except ValidationError as exc:
            first = exc.errors()[0]
            location = ".".join(str(part) for part in first["loc"]) or "case"
            raise DatasetError(f"line {line_number}: invalid {location}: {first['msg']}") from None
        if case.id in seen_ids:
            raise DatasetError(f"line {line_number}: duplicate id {case.id!r}")
        try:
            normalize_idea(case.prompt)
        except PromptValidationError as exc:
            raise DatasetError(f"line {line_number} ({case.id}): {exc}") from None
        if case.category in LABELED_CATEGORIES and case.expected_template is None:
            raise DatasetError(
                f"line {line_number} ({case.id}): {case.category} cases need expected_template"
            )
        if case.category not in LABELED_CATEGORIES and case.expected_template is not None:
            raise DatasetError(
                f"line {line_number} ({case.id}): {case.category} cases must not set "
                "expected_template"
            )
        seen_ids.add(case.id)
        cases.append(case)

    if not cases:
        raise DatasetError("Dataset has no cases.")
    return cases
