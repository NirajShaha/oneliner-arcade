import pytest
from pydantic import TypeAdapter, ValidationError

from app.game_spec import (
    TEMPLATES,
    CatcherGameSpec,
    GameTemplate,
    MatchGameSpec,
    RunnerGameSpec,
    WhackGameSpec,
    game_spec_json_schema,
    parse_game_spec,
    parse_game_spec_json,
)
from tests.game_helpers import base_payload

SPEC_CLASSES: dict[str, type[CatcherGameSpec | RunnerGameSpec | WhackGameSpec | MatchGameSpec]] = {
    "catcher": CatcherGameSpec,
    "runner": RunnerGameSpec,
    "whack": WhackGameSpec,
    "match": MatchGameSpec,
}


@pytest.mark.parametrize("template", TEMPLATES)
def test_parse_valid_spec_for_each_template(template: GameTemplate) -> None:
    spec = parse_game_spec(base_payload(template))

    assert isinstance(spec, SPEC_CLASSES[template])
    assert spec.template == template
    assert parse_game_spec_json(spec.model_dump_json()) == spec


def test_json_schema_has_discriminated_templates_and_extra_forbid() -> None:
    schema = game_spec_json_schema()

    assert schema["discriminator"]["propertyName"] == "template"
    assert set(schema["discriminator"]["mapping"]) == set(TEMPLATES)
    definitions = schema["$defs"]
    for class_name in (
        "CatcherGameSpec",
        "RunnerGameSpec",
        "WhackGameSpec",
        "MatchGameSpec",
    ):
        assert definitions[class_name]["additionalProperties"] is False


def test_spec_rejects_extra_fields() -> None:
    payload = base_payload("catcher")
    payload["unexpected"] = "nope"

    with pytest.raises(ValidationError):
        parse_game_spec(payload)


def test_spec_rejects_invalid_hex_color() -> None:
    payload = base_payload("runner")
    payload["palette"]["primary"] = "lime"

    with pytest.raises(ValidationError):
        parse_game_spec(payload)


@pytest.mark.parametrize(
    ("template", "field", "value"),
    [
        ("catcher", "fall_speed", 11),
        ("catcher", "spawn_interval_ms", 100),
        ("catcher", "duration_seconds", 5),
        ("catcher", "lives", 0),
        ("runner", "base_speed", 0),
        ("runner", "obstacle_interval_ms", 100),
        ("runner", "lives", 4),
        ("whack", "round_duration_seconds", 5),
        ("whack", "spawn_interval_ms", 100),
        ("whack", "target_lifetime_ms", 100),
        ("match", "card_pairs", 9),
        ("match", "time_limit_seconds", 10),
        ("match", "peek_ms", 5000),
    ],
)
def test_spec_rejects_out_of_range_values(
    template: GameTemplate,
    field: str,
    value: int,
) -> None:
    payload = base_payload(template)
    payload[field] = value

    with pytest.raises(ValidationError):
        parse_game_spec(payload)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("title", "x"),
        ("title", "x" * 41),
        ("tagline", "x" * 81),
        ("instructions", "x" * 121),
        ("win_message", "x" * 81),
        ("lose_message", "x" * 81),
    ],
)
def test_spec_rejects_bad_copy_lengths(field: str, value: str) -> None:
    payload = base_payload("catcher")
    payload[field] = value

    with pytest.raises(ValidationError):
        parse_game_spec(payload)


def test_spec_rejects_unknown_template_and_enum() -> None:
    bad_template = base_payload("catcher")
    bad_template["template"] = "shooter"
    with pytest.raises(ValidationError):
        parse_game_spec(bad_template)

    bad_shape = base_payload("catcher")
    bad_shape["player"]["shape"] = "hexagon"
    with pytest.raises(ValidationError):
        parse_game_spec(bad_shape)


def test_catcher_rejects_empty_good_items() -> None:
    payload = base_payload("catcher")
    payload["good_items"] = []

    with pytest.raises(ValidationError):
        parse_game_spec(payload)


def test_match_rejects_mismatched_or_duplicate_cards() -> None:
    payload = base_payload("match")
    payload["card_pairs"] = 5
    with pytest.raises(ValidationError, match="card_items length must equal card_pairs"):
        parse_game_spec(payload)

    payload = base_payload("match")
    payload["card_items"][1] = {**payload["card_items"][1], "name": "card 0"}
    with pytest.raises(ValidationError, match="card_items names must be unique"):
        parse_game_spec(payload)


def test_type_adapter_directly_validates_union() -> None:
    adapter = TypeAdapter(CatcherGameSpec | RunnerGameSpec | WhackGameSpec | MatchGameSpec)
    spec = adapter.validate_python(base_payload("whack"))

    assert isinstance(spec, WhackGameSpec)
