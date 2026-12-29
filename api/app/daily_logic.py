"""Pure daily-theme rules (no database or FastAPI imports)."""

from dataclasses import dataclass
from datetime import UTC, date, datetime


@dataclass(frozen=True)
class ThemeSeed:
    theme: str
    description: str


DAILY_THEME_POOL: tuple[ThemeSeed, ...] = (
    ThemeSeed("Samosas in the Sky", "Catch falling samosas before they hit the floor."),
    ThemeSeed("Auto-Rickshaw Rush", "Dodge traffic and grab chai cups on a busy street."),
    ThemeSeed("Whack the Monday Blues", "Bonk grumpy alarm clocks before the morning rush."),
    ThemeSeed("Chai Memory Match", "Flip cards and pair every cup of chai."),
    ThemeSeed("Monsoon Mango Catch", "Catch ripe mangoes while the rain pours down."),
    ThemeSeed("Space Auto Driver", "Steer an auto through an asteroid belt."),
    ThemeSeed("Diwali Diya Dash", "Collect glowing diyas and dodge stray sparks."),
    ThemeSeed("Robot Chai Break", "Serve hot chai to thirsty robots on the move."),
    ThemeSeed("Festival Drum Whack", "Hit the dhols and avoid the sleepy cats."),
    ThemeSeed("Cricket Cover Drive", "Smash cricket balls past the fielders."),
)


def utc_today(now: datetime | None = None) -> date:
    """Return the UTC calendar date for ``now`` (naive values are treated as UTC)."""
    current = now or datetime.now(UTC)
    if current.tzinfo is None:
        current = current.replace(tzinfo=UTC)
    return current.astimezone(UTC).date()


def theme_for_date(day: date) -> ThemeSeed:
    """Deterministic daily theme: the same UTC date always maps to the same prompt."""
    return DAILY_THEME_POOL[day.toordinal() % len(DAILY_THEME_POOL)]
