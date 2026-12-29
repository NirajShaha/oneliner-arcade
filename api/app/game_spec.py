from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

HEX_COLOR_PATTERN = r"^#[0-9A-Fa-f]{6}$"

GameTemplate = Literal["catcher", "runner", "whack", "match"]
TEMPLATES: tuple[GameTemplate, ...] = ("catcher", "runner", "whack", "match")

SpriteShape = Literal["circle", "square", "triangle", "diamond", "star", "blob"]
SpriteAccessory = Literal["none", "hat", "crown", "sunglasses", "antenna", "scarf", "fin"]
SpriteExpression = Literal["happy", "determined", "sleepy", "surprised", "grin"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class GamePalette(StrictModel):
    background: str = Field(pattern=HEX_COLOR_PATTERN)
    primary: str = Field(pattern=HEX_COLOR_PATTERN)
    accent: str = Field(pattern=HEX_COLOR_PATTERN)
    danger: str = Field(pattern=HEX_COLOR_PATTERN)
    text: str = Field(pattern=HEX_COLOR_PATTERN)


class SpriteSpec(StrictModel):
    shape: SpriteShape
    color: str = Field(pattern=HEX_COLOR_PATTERN)
    accent_color: str = Field(pattern=HEX_COLOR_PATTERN)
    accessory: SpriteAccessory = "none"
    expression: SpriteExpression = "happy"
    label: str | None = Field(default=None, min_length=1, max_length=16)


class CatchGood(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec
    points: int = Field(ge=1, le=100)
    effect: Literal["points", "life", "slow", "bonus"] = "points"


class CatchBad(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec
    damage: int = Field(default=1, ge=1, le=3)


class RunnerObstacle(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec
    kind: Literal["ground", "flying"] = "ground"


class RunnerCollectible(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec
    points: int = Field(ge=1, le=100)


class WhackTarget(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec
    points: int = Field(ge=1, le=50)


class WhackBomb(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec


class MatchCard(StrictModel):
    name: str = Field(min_length=1, max_length=24)
    sprite: SpriteSpec


class GameSpecBase(StrictModel):
    title: str = Field(min_length=2, max_length=40)
    tagline: str = Field(min_length=2, max_length=80)
    instructions: str = Field(min_length=2, max_length=120)
    win_message: str = Field(min_length=2, max_length=80)
    lose_message: str = Field(min_length=2, max_length=80)
    palette: GamePalette
    player: SpriteSpec


class CatcherGameSpec(GameSpecBase):
    template: Literal["catcher"] = "catcher"
    fall_speed: int = Field(ge=1, le=10)
    spawn_interval_ms: int = Field(ge=250, le=2000)
    duration_seconds: int = Field(ge=15, le=120)
    lives: int = Field(ge=1, le=5)
    good_items: list[CatchGood] = Field(min_length=1, max_length=3)
    bad_items: list[CatchBad] = Field(default_factory=list, max_length=2)


class RunnerGameSpec(GameSpecBase):
    template: Literal["runner"] = "runner"
    base_speed: int = Field(ge=1, le=10)
    obstacle_interval_ms: int = Field(ge=400, le=2500)
    duration_seconds: int = Field(ge=15, le=120)
    lives: int = Field(ge=1, le=3)
    obstacles: list[RunnerObstacle] = Field(min_length=1, max_length=3)
    collectibles: list[RunnerCollectible] = Field(default_factory=list, max_length=3)


class WhackGameSpec(GameSpecBase):
    template: Literal["whack"] = "whack"
    round_duration_seconds: int = Field(ge=10, le=60)
    spawn_interval_ms: int = Field(ge=300, le=1500)
    target_lifetime_ms: int = Field(ge=500, le=2000)
    lives: int = Field(ge=1, le=3)
    targets: list[WhackTarget] = Field(min_length=1, max_length=3)
    bombs: list[WhackBomb] = Field(default_factory=list, max_length=2)


class MatchGameSpec(GameSpecBase):
    template: Literal["match"] = "match"
    card_pairs: int = Field(ge=4, le=8)
    card_items: list[MatchCard] = Field(min_length=4, max_length=8)
    peek_ms: int = Field(ge=0, le=3000)
    time_limit_seconds: int = Field(ge=30, le=180)

    @model_validator(mode="after")
    def validate_cards(self) -> Self:
        if len(self.card_items) != self.card_pairs:
            raise ValueError("card_items length must equal card_pairs")
        names = [card.name.casefold() for card in self.card_items]
        if len(set(names)) != len(names):
            raise ValueError("card_items names must be unique")
        return self


GameSpec = Annotated[
    CatcherGameSpec | RunnerGameSpec | WhackGameSpec | MatchGameSpec,
    Field(discriminator="template"),
]

GAME_SPEC_ADAPTER: TypeAdapter[GameSpec] = TypeAdapter(GameSpec)


def parse_game_spec(data: object) -> GameSpec:
    return GAME_SPEC_ADAPTER.validate_python(data)


def parse_game_spec_json(text: str) -> GameSpec:
    return GAME_SPEC_ADAPTER.validate_json(text)


def game_spec_json_schema() -> dict[str, Any]:
    return GAME_SPEC_ADAPTER.json_schema()
