from datetime import UTC, date, datetime
from uuid import UUID, uuid4

from app.daily_logic import theme_for_date
from app.game_store import PUBLIC_GAME_STATUSES
from app.models import DailyTheme, Game, GameLike, GameSubmission, Vote
from app.social_store import DailyEntryRecord, DailySubmissionConflict, GallerySort
from tests.game_test_helpers import FakeGameStore, clone_game


def clone_theme(row: DailyTheme) -> DailyTheme:
    return DailyTheme(
        date=row.date,
        theme=row.theme,
        description=row.description,
        active=row.active,
        created_at=row.created_at,
    )


def clone_submission(row: GameSubmission) -> GameSubmission:
    return GameSubmission(
        id=row.id,
        theme_date=row.theme_date,
        game_id=row.game_id,
        user_id=row.user_id,
        created_at=row.created_at,
    )


def clone_vote(row: Vote) -> Vote:
    return Vote(
        id=row.id,
        theme_date=row.theme_date,
        game_id=row.game_id,
        user_id=row.user_id,
        created_at=row.created_at,
    )


def clone_like(row: GameLike) -> GameLike:
    return GameLike(
        id=row.id,
        game_id=row.game_id,
        user_id=row.user_id,
        created_at=row.created_at,
    )


def _published_key(row: Game) -> datetime:
    return row.published_at or datetime.min.replace(tzinfo=UTC)


def _newest_key(row: Game) -> tuple[datetime, str]:
    return (_published_key(row), str(row.id))


def _plays_key(row: Game) -> tuple[int, datetime, str]:
    return (row.plays, _published_key(row), str(row.id))


def _top_key(row: Game) -> tuple[int, int, datetime, str]:
    return (row.likes, row.plays, _published_key(row), str(row.id))


class FakeSocialStore:
    """In-memory SocialStore that reads games from a shared FakeGameStore."""

    def __init__(self, games: FakeGameStore) -> None:
        self.games = games
        self.themes: dict[date, DailyTheme] = {}
        self.submissions: dict[UUID, GameSubmission] = {}
        self.votes: dict[UUID, Vote] = {}
        self.likes: dict[UUID, GameLike] = {}

    async def get_daily_theme(self, day: date) -> DailyTheme | None:
        row = self.themes.get(day)
        return None if row is None else clone_theme(row)

    async def ensure_daily_theme(self, day: date) -> DailyTheme:
        existing = self.themes.get(day)
        if existing is not None:
            return clone_theme(existing)
        seed = theme_for_date(day)
        row = DailyTheme(
            date=day,
            theme=seed.theme,
            description=seed.description,
            active=True,
            created_at=datetime.now(UTC),
        )
        self.themes[day] = clone_theme(row)
        return clone_theme(row)

    async def submit_daily_game(
        self,
        *,
        theme_date: date,
        game_id: UUID,
        user_id: str,
        now: datetime,
    ) -> GameSubmission:
        for row in self.submissions.values():
            if row.theme_date == theme_date and (row.game_id == game_id or row.user_id == user_id):
                raise DailySubmissionConflict
        row = GameSubmission(
            id=uuid4(),
            theme_date=theme_date,
            game_id=game_id,
            user_id=user_id,
            created_at=now,
        )
        self.submissions[row.id] = clone_submission(row)
        return clone_submission(row)

    async def get_daily_submission(
        self,
        theme_date: date,
        game_id: UUID,
    ) -> tuple[GameSubmission, Game] | None:
        for row in self.submissions.values():
            if row.theme_date == theme_date and row.game_id == game_id:
                game = self.games.rows.get(row.game_id)
                if game is None:
                    return None
                return clone_submission(row), clone_game(game)
        return None

    async def get_daily_submission_by_slug(
        self,
        theme_date: date,
        slug: str,
    ) -> tuple[GameSubmission, Game] | None:
        for row in self.submissions.values():
            if row.theme_date != theme_date:
                continue
            game = self.games.rows.get(row.game_id)
            if game is not None and game.slug == slug:
                return clone_submission(row), clone_game(game)
        return None

    def _vote_count(self, theme_date: date, game_id: UUID) -> int:
        return sum(
            1
            for vote in self.votes.values()
            if vote.theme_date == theme_date and vote.game_id == game_id
        )

    async def list_daily_entries(
        self,
        theme_date: date,
        *,
        limit: int,
        offset: int,
    ) -> tuple[list[DailyEntryRecord], int]:
        rows: list[tuple[GameSubmission, Game, int]] = []
        for submission in self.submissions.values():
            if submission.theme_date != theme_date:
                continue
            game = self.games.rows.get(submission.game_id)
            if game is None or game.status != "published":
                continue
            rows.append(
                (
                    clone_submission(submission),
                    clone_game(game),
                    self._vote_count(theme_date, submission.game_id),
                )
            )
        rows.sort(key=lambda item: (-item[2], item[0].created_at, str(item[0].id)))
        total = len(rows)
        page = rows[offset : offset + limit]
        records = [
            DailyEntryRecord(game=game, votes=votes, submitted_at=submission.created_at)
            for submission, game, votes in page
        ]
        return records, total

    async def toggle_vote(
        self,
        *,
        theme_date: date,
        game_id: UUID,
        user_id: str,
        now: datetime,
    ) -> tuple[bool, int]:
        existing_id: UUID | None = None
        for key, vote in self.votes.items():
            if (
                vote.theme_date == theme_date
                and vote.game_id == game_id
                and vote.user_id == user_id
            ):
                existing_id = key
                break
        if existing_id is None:
            row = Vote(
                id=uuid4(),
                theme_date=theme_date,
                game_id=game_id,
                user_id=user_id,
                created_at=now,
            )
            self.votes[row.id] = clone_vote(row)
            voted = True
        else:
            del self.votes[existing_id]
            voted = False
        return voted, self._vote_count(theme_date, game_id)

    async def toggle_like(
        self,
        *,
        user_id: str,
        slug: str,
        now: datetime,
    ) -> tuple[bool, int] | None:
        target: Game | None = None
        for row in self.games.rows.values():
            if row.slug == slug and row.status in PUBLIC_GAME_STATUSES:
                target = row
                break
        if target is None:
            return None
        existing_id: UUID | None = None
        for key, like in self.likes.items():
            if like.game_id == target.id and like.user_id == user_id:
                existing_id = key
                break
        if existing_id is None:
            like_row = GameLike(
                id=uuid4(),
                game_id=target.id,
                user_id=user_id,
                created_at=now,
            )
            self.likes[like_row.id] = clone_like(like_row)
            target.likes += 1
            liked = True
        else:
            del self.likes[existing_id]
            target.likes = max(0, target.likes - 1)
            liked = False
        return liked, target.likes

    def _matches_query(self, row: Game, needle: str) -> bool:
        tagline = row.spec.get("tagline")
        haystacks = [row.title, row.creator_name, tagline if isinstance(tagline, str) else ""]
        folded = needle.casefold()
        return any(folded in value.casefold() for value in haystacks)

    async def list_gallery(
        self,
        *,
        template: str | None,
        q: str | None,
        sort: GallerySort,
        limit: int,
        offset: int,
    ) -> tuple[list[Game], int]:
        rows = [clone_game(row) for row in self.games.rows.values() if row.status == "published"]
        if template is not None:
            rows = [row for row in rows if row.template == template]
        if q is not None:
            rows = [row for row in rows if self._matches_query(row, q)]
        if sort == "top":
            rows.sort(key=_top_key, reverse=True)
        elif sort == "plays":
            rows.sort(key=_plays_key, reverse=True)
        else:
            rows.sort(key=_newest_key, reverse=True)
        return rows[offset : offset + limit], len(rows)

    async def list_top_games(self, *, limit: int, offset: int) -> tuple[list[Game], int]:
        rows = [clone_game(row) for row in self.games.rows.values() if row.status == "published"]
        rows.sort(key=_top_key, reverse=True)
        return rows[offset : offset + limit], len(rows)


def seed_submission(
    social: FakeSocialStore,
    *,
    theme_date: date,
    game: Game,
    user_id: str,
    created_at: datetime | None = None,
) -> GameSubmission:
    row = GameSubmission(
        id=uuid4(),
        theme_date=theme_date,
        game_id=game.id,
        user_id=user_id,
        created_at=created_at or datetime.now(UTC),
    )
    social.submissions[row.id] = clone_submission(row)
    return clone_submission(row)


def seed_votes(
    social: FakeSocialStore,
    *,
    theme_date: date,
    game_id: UUID,
    voter_ids: list[str],
) -> None:
    for voter_id in voter_ids:
        row = Vote(
            id=uuid4(),
            theme_date=theme_date,
            game_id=game_id,
            user_id=voter_id,
            created_at=datetime.now(UTC),
        )
        social.votes[row.id] = clone_vote(row)
