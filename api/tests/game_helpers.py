import copy
from typing import Any

from app.game_spec import GameTemplate


def base_payload(template: GameTemplate) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "title": "Test Game",
        "tagline": "A tiny test game.",
        "instructions": "Play carefully and have fun.",
        "win_message": "You win!",
        "lose_message": "Try again!",
        "template": template,
        "palette": {
            "background": "#12121B",
            "primary": "#D4FF3F",
            "accent": "#FF5A36",
            "danger": "#FF4D6D",
            "text": "#F5F0E6",
        },
        "player": {
            "shape": "circle",
            "color": "#D4FF3F",
            "accent_color": "#FF5A36",
            "accessory": "none",
            "expression": "happy",
            "label": "You",
        },
    }
    if template == "catcher":
        payload.update(
            {
                "fall_speed": 5,
                "spawn_interval_ms": 800,
                "duration_seconds": 30,
                "lives": 2,
                "good_items": [
                    {
                        "name": "Star",
                        "sprite": {
                            "shape": "star",
                            "color": "#D4FF3F",
                            "accent_color": "#FF5A36",
                            "accessory": "none",
                            "expression": "happy",
                        },
                        "points": 10,
                        "effect": "points",
                    }
                ],
                "bad_items": [
                    {
                        "name": "Bomb",
                        "sprite": {
                            "shape": "circle",
                            "color": "#FF4D6D",
                            "accent_color": "#F5F0E6",
                            "accessory": "none",
                            "expression": "grin",
                        },
                        "damage": 1,
                    }
                ],
            }
        )
    elif template == "runner":
        payload.update(
            {
                "base_speed": 4,
                "obstacle_interval_ms": 800,
                "duration_seconds": 30,
                "lives": 2,
                "obstacles": [
                    {
                        "name": "Crate",
                        "sprite": {
                            "shape": "square",
                            "color": "#FF4D6D",
                            "accent_color": "#F5F0E6",
                            "accessory": "none",
                            "expression": "determined",
                        },
                        "kind": "ground",
                    }
                ],
                "collectibles": [
                    {
                        "name": "Gem",
                        "sprite": {
                            "shape": "diamond",
                            "color": "#FF5A36",
                            "accent_color": "#F5F0E6",
                            "accessory": "none",
                            "expression": "happy",
                        },
                        "points": 10,
                    }
                ],
            }
        )
    elif template == "whack":
        payload.update(
            {
                "round_duration_seconds": 30,
                "spawn_interval_ms": 700,
                "target_lifetime_ms": 1000,
                "lives": 2,
                "targets": [
                    {
                        "name": "Pop",
                        "sprite": {
                            "shape": "star",
                            "color": "#D4FF3F",
                            "accent_color": "#FF5A36",
                            "accessory": "none",
                            "expression": "happy",
                        },
                        "points": 10,
                    }
                ],
                "bombs": [
                    {
                        "name": "Bomb",
                        "sprite": {
                            "shape": "blob",
                            "color": "#FF4D6D",
                            "accent_color": "#F5F0E6",
                            "accessory": "none",
                            "expression": "grin",
                        },
                    }
                ],
            }
        )
    else:
        payload.update(
            {
                "card_pairs": 4,
                "card_items": [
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
                    for index in range(4)
                ],
                "peek_ms": 1500,
                "time_limit_seconds": 60,
            }
        )
    return copy.deepcopy(payload)
