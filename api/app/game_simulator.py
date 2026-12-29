from pydantic import BaseModel, ConfigDict

from app.game_spec import (
    CatcherGameSpec,
    GameSpec,
    GameTemplate,
    MatchGameSpec,
    RunnerGameSpec,
    WhackGameSpec,
)


class PlayabilityReport(BaseModel):
    model_config = ConfigDict(frozen=True)

    template: GameTemplate
    playable: bool
    duration_seconds: int
    max_score: int
    reasons: list[str]


def simulate_playability(spec: GameSpec) -> PlayabilityReport:
    """Pure-Python sanity simulation before a generated game is accepted.

    The real game runs in the browser Canvas engine. This check guarantees the
    numbers in a spec make a fair, winnable round (enough events, reachable
    timing, positive scoring ceiling) so we can reject or repair bad AI output.
    """

    if isinstance(spec, CatcherGameSpec):
        total_spawns = (spec.duration_seconds * 1000) // spec.spawn_interval_ms
        reasons: list[str] = []
        min_reaction_ms = 220 + spec.fall_speed * 45
        if total_spawns < 3:
            reasons.append("too few item spawns in the round")
        if spec.spawn_interval_ms < min_reaction_ms:
            reasons.append(
                f"spawn_interval_ms {spec.spawn_interval_ms} is too fast for fall_speed "
                f"{spec.fall_speed} (needs at least {min_reaction_ms})"
            )
        if spec.lives < 1:
            reasons.append("the player needs at least one life")
        max_score = max(item.points for item in spec.good_items) * total_spawns
        if max_score <= 0:
            reasons.append("no positive scoring items")
        return PlayabilityReport(
            template="catcher",
            playable=not reasons,
            duration_seconds=spec.duration_seconds,
            max_score=max_score,
            reasons=reasons,
        )

    if isinstance(spec, RunnerGameSpec):
        total_events = (spec.duration_seconds * 1000) // spec.obstacle_interval_ms
        reasons = []
        min_reaction_ms = 300 + spec.base_speed * 55
        if total_events < 3:
            reasons.append("too few obstacle events in the round")
        if spec.obstacle_interval_ms < min_reaction_ms:
            reasons.append(
                f"obstacle_interval_ms {spec.obstacle_interval_ms} is too fast for base_speed "
                f"{spec.base_speed} (needs at least {min_reaction_ms})"
            )
        per_event_max = max([10, *(item.points for item in spec.collectibles)])
        max_score = total_events * per_event_max
        return PlayabilityReport(
            template="runner",
            playable=not reasons,
            duration_seconds=spec.duration_seconds,
            max_score=max_score,
            reasons=reasons,
        )

    if isinstance(spec, WhackGameSpec):
        total_targets = (spec.round_duration_seconds * 1000) // spec.spawn_interval_ms
        reasons = []
        if total_targets < 4:
            reasons.append("too few targets spawn in the round")
        if spec.target_lifetime_ms < 500:
            reasons.append("targets disappear too quickly")
        if spec.spawn_interval_ms < 300:
            reasons.append("targets spawn too quickly")
        max_score = max(item.points for item in spec.targets) * total_targets
        return PlayabilityReport(
            template="whack",
            playable=not reasons,
            duration_seconds=spec.round_duration_seconds,
            max_score=max_score,
            reasons=reasons,
        )

    if isinstance(spec, MatchGameSpec):
        reasons = []
        if len(spec.card_items) != spec.card_pairs:
            reasons.append("card_items length must equal card_pairs")
        names = [card.name.casefold() for card in spec.card_items]
        if len(set(names)) != len(names):
            reasons.append("card names must be unique")
        min_time = spec.card_pairs * 5
        if spec.time_limit_seconds < min_time:
            reasons.append(
                f"time_limit_seconds {spec.time_limit_seconds} is too short for "
                f"{spec.card_pairs} pairs (needs at least {min_time})"
            )
        max_score = spec.card_pairs * 100
        return PlayabilityReport(
            template="match",
            playable=not reasons,
            duration_seconds=spec.time_limit_seconds,
            max_score=max_score,
            reasons=reasons,
        )

    raise TypeError(f"Unsupported game spec type: {type(spec).__name__}")
