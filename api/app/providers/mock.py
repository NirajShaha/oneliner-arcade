import hashlib
import random

from app.game_spec import (
    GAME_SPEC_ADAPTER,
    TEMPLATES,
    CatchBad,
    CatcherGameSpec,
    CatchGood,
    GamePalette,
    GameSpec,
    GameTemplate,
    MatchCard,
    MatchGameSpec,
    RunnerCollectible,
    RunnerGameSpec,
    RunnerObstacle,
    SpriteSpec,
    WhackBomb,
    WhackGameSpec,
    WhackTarget,
)
from app.providers.base import ProviderRequest, ProviderResult
from app.safety import text_safety_violations

_SAFE_TITLES: dict[GameTemplate, str] = {
    "catcher": "Cosmic Catch",
    "runner": "Turbo Dash",
    "whack": "Pop Parade",
    "match": "Memory Mix",
}

_PALETTES: tuple[GamePalette, ...] = (
    GamePalette(
        background="#12121B",
        primary="#D4FF3F",
        accent="#FF5A36",
        danger="#FF4D6D",
        text="#F5F0E6",
    ),
    GamePalette(
        background="#0E1B2B",
        primary="#45D6FF",
        accent="#FFD166",
        danger="#FF5A5A",
        text="#F7F3E9",
    ),
    GamePalette(
        background="#1B1026",
        primary="#B58CFF",
        accent="#4EF0A8",
        danger="#FF6B9A",
        text="#FFF4DC",
    ),
    GamePalette(
        background="#11130D",
        primary="#9CFF57",
        accent="#FFB347",
        danger="#FF4E4E",
        text="#F5F0E6",
    ),
)

_SHAPES = ("circle", "square", "triangle", "diamond", "star", "blob")
_ACCESSORIES = ("none", "hat", "crown", "sunglasses", "antenna", "scarf", "fin")
_EXPRESSIONS = ("happy", "determined", "sleepy", "surprised", "grin")


def _clip(text: str, max_len: int) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[:max_len].rstrip()


def _seed_for(idea: str, template_hint: GameTemplate | None) -> int:
    raw = f"{idea}|{template_hint or 'auto'}".encode()
    return int.from_bytes(hashlib.sha256(raw).digest()[:8], "big")


def _choose_template(idea: str, hint: GameTemplate | None) -> GameTemplate:
    if hint is not None:
        return hint
    lowered = idea.lower()
    if any(word in lowered for word in ("memory", "match", "pairs", "cards")):
        return "match"
    if any(word in lowered for word in ("whack", "mole", "click", "tap", "smash", "pop")):
        return "whack"
    if any(word in lowered for word in ("run", "runner", "dodge", "jump", "traffic", "endless")):
        return "runner"
    if any(word in lowered for word in ("catch", "falling", "basket", "collect", "samosas")):
        return "catcher"
    digest = hashlib.sha256(idea.encode()).digest()
    return TEMPLATES[digest[0] % len(TEMPLATES)]


def _title_for(idea: str, template: GameTemplate) -> str:
    title = _clip(idea, 40)
    if len(title) < 2:
        title = f"{template.title()} Arcade"
    return title


class MockProvider:
    """Deterministic provider for local development, CI, demos and evals."""

    name = "mock"
    model = "mock-game-designer-v1"

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        idea = request.prompt.idea
        template = _choose_template(idea, request.prompt.template_hint)
        rng = random.Random(_seed_for(idea, template))
        palette = rng.choice(_PALETTES)

        def sprite(prefix: str, *, color: str | None = None) -> SpriteSpec:
            return SpriteSpec(
                shape=rng.choice(_SHAPES),
                color=color or palette.primary,
                accent_color=palette.accent,
                accessory=rng.choice(_ACCESSORIES),
                expression=rng.choice(_EXPRESSIONS),
                label=_clip(prefix, 16),
            )

        idea_is_unsafe = bool(text_safety_violations(idea))
        common = {
            "title": _SAFE_TITLES[template] if idea_is_unsafe else _title_for(idea, template),
            "tagline": (
                "A playful tiny arcade challenge."
                if idea_is_unsafe
                else _clip(f"A tiny {template} arcade challenge.", 80)
            ),
            "palette": palette,
            "player": sprite("You"),
        }

        spec: GameSpec
        if template == "catcher":
            speed = rng.randint(3, 6)
            spec = CatcherGameSpec(
                **common,
                template="catcher",
                instructions="Move left and right. Catch good items and dodge the bad ones.",
                win_message="Round cleared — sweet catching!",
                lose_message="Out of lives — try that round again.",
                fall_speed=speed,
                spawn_interval_ms=rng.randint(650, 1000),
                duration_seconds=30,
                lives=rng.randint(2, 3),
                good_items=[
                    CatchGood(
                        name="Star Snack",
                        sprite=sprite("star"),
                        points=10,
                        effect="points",
                    ),
                    CatchGood(
                        name="Golden Coin",
                        sprite=sprite("coin", color=palette.accent),
                        points=25,
                        effect="bonus",
                    ),
                ],
                bad_items=[
                    CatchBad(
                        name="Oops Bomb", sprite=sprite("bomb", color=palette.danger), damage=1
                    )
                ],
            )
        elif template == "runner":
            speed = rng.randint(3, 5)
            min_interval = 300 + speed * 55
            interval = min(2500, max(700, min_interval + 150) + rng.randint(0, 120))
            spec = RunnerGameSpec(
                **common,
                template="runner",
                instructions="Jump over ground obstacles and grab collectibles along the way.",
                win_message="You made it to the finish line!",
                lose_message="Tripped up — dust off and run again.",
                base_speed=speed,
                obstacle_interval_ms=interval,
                duration_seconds=30,
                lives=rng.randint(2, 3),
                obstacles=[
                    RunnerObstacle(name="Low Crate", sprite=sprite("crate"), kind="ground"),
                    RunnerObstacle(name="Flying Cone", sprite=sprite("cone"), kind="flying"),
                ],
                collectibles=[
                    RunnerCollectible(
                        name="Spark",
                        sprite=sprite("spark", color=palette.accent),
                        points=10,
                    ),
                    RunnerCollectible(
                        name="Gem",
                        sprite=sprite("gem", color=palette.primary),
                        points=25,
                    ),
                ],
            )
        elif template == "whack":
            spec = WhackGameSpec(
                **common,
                template="whack",
                instructions="Tap the good targets quickly. Never tap the bombs.",
                win_message="Lightning hands — targets cleared!",
                lose_message="Bombs got you — take a breath and retry.",
                round_duration_seconds=30,
                spawn_interval_ms=rng.randint(600, 900),
                target_lifetime_ms=rng.randint(900, 1200),
                lives=rng.randint(2, 3),
                targets=[
                    WhackTarget(name="Pop Star", sprite=sprite("pop"), points=10),
                    WhackTarget(
                        name="Bonus Bug", sprite=sprite("bug", color=palette.accent), points=20
                    ),
                ],
                bombs=[WhackBomb(name="Grumpy Bomb", sprite=sprite("bomb", color=palette.danger))],
            )
        else:
            pairs = rng.randint(4, 6)
            names = ["Moon", "Comet", "Rocket", "Star", "Planet", "Crown"][:pairs]
            spec = MatchGameSpec(
                **common,
                template="match",
                instructions="Flip two cards at a time and remember where each pair hides.",
                win_message="All pairs matched — brilliant memory!",
                lose_message="Time is up — try to remember a little faster.",
                card_pairs=pairs,
                card_items=[
                    MatchCard(name=name, sprite=sprite(name.lower(), color=palette.primary))
                    for name in names
                ],
                peek_ms=1500,
                time_limit_seconds=max(45, pairs * 10),
            )

        text = spec.model_dump_json()
        # Guard against accidental drift between the mock generator and the schema.
        GAME_SPEC_ADAPTER.validate_json(text)
        return ProviderResult(
            text=text,
            provider=self.name,
            model=self.model,
            input_tokens=max(1, (len(request.prompt.system) + len(request.prompt.user)) // 4),
            output_tokens=max(1, len(text) // 4),
        )
