import pytest

from app.game_simulator import simulate_playability
from app.game_spec import TEMPLATES, GameTemplate, parse_game_spec
from tests.game_helpers import base_payload


@pytest.mark.parametrize(
    ("template", "expected_duration"),
    [
        ("catcher", 30),
        ("runner", 30),
        ("whack", 30),
        ("match", 60),
    ],
)
def test_valid_specs_are_playable(template: GameTemplate, expected_duration: int) -> None:
    report = simulate_playability(parse_game_spec(base_payload(template)))

    assert report.template == template
    assert report.playable is True
    assert report.reasons == []
    assert report.duration_seconds == expected_duration
    assert report.max_score > 0


def test_runner_rejects_obstacle_speed_that_leaves_no_reaction_time() -> None:
    payload = base_payload("runner")
    payload["base_speed"] = 10
    payload["obstacle_interval_ms"] = 400

    report = simulate_playability(parse_game_spec(payload))

    assert report.playable is False
    assert any("obstacle_interval_ms" in reason for reason in report.reasons)


def test_catcher_rejects_spawn_rate_too_fast_for_fall_speed() -> None:
    payload = base_payload("catcher")
    payload["fall_speed"] = 10
    payload["spawn_interval_ms"] = 500

    report = simulate_playability(parse_game_spec(payload))

    assert report.playable is False
    assert any("spawn_interval_ms" in reason for reason in report.reasons)


def test_match_rejects_too_little_time_for_many_pairs() -> None:
    payload = base_payload("match")
    payload["card_pairs"] = 8
    payload["card_items"] = [
        {
            "name": f"Card {index}",
            "sprite": {
                "shape": "circle",
                "color": "#D4FF3F",
                "accent_color": "#FF5A36",
                "accessory": "none",
                "expression": "happy",
            },
        }
        for index in range(8)
    ]
    payload["time_limit_seconds"] = 30

    report = simulate_playability(parse_game_spec(payload))

    assert report.playable is False
    assert any("time_limit_seconds" in reason for reason in report.reasons)


@pytest.mark.parametrize("template", TEMPLATES)
def test_all_templates_report_positive_score_ceiling(template: GameTemplate) -> None:
    report = simulate_playability(parse_game_spec(base_payload(template)))

    assert report.max_score >= 1
