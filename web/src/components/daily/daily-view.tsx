"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Gamepad2,
  Heart,
  Loader2,
  Play,
  Send,
  Sparkles,
  Trophy,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  getDaily,
  listMyGames,
  submitDailyGame,
  toggleDailyVoteBySlug,
  type DailyEntry,
  type DailyThemeResponse,
  type GameRecord,
} from "@/lib/arcade-api";
import { mintArcadeToken } from "@/lib/auth-token";
import { dailyHref, dailyLoginHref, shiftIsoDate } from "@/lib/daily-dates";
import type { GameTemplate } from "@/game/spec";
import { cn } from "@/lib/utils";

const TEMPLATE_LABELS: Record<GameTemplate, string> = {
  catcher: "Catcher",
  runner: "Runner",
  whack: "Whack",
  match: "Match",
};

interface VoteOverride {
  votes: number;
  voted: boolean;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function formatIsoDate(iso: string): string {
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

interface DailyViewProps {
  board: DailyThemeResponse;
  signedIn: boolean;
  today: string;
  getToken?: () => Promise<string>;
}

export function DailyView({
  board,
  signedIn,
  today,
  getToken = mintArcadeToken,
}: DailyViewProps) {
  const [currentBoard, setCurrentBoard] = useState(board);
  const [voteOverrides, setVoteOverrides] = useState<Record<string, VoteOverride>>({});
  const [votingSlug, setVotingSlug] = useState<string | null>(null);
  const [voteError, setVoteError] = useState<string | null>(null);

  const [publishedGames, setPublishedGames] = useState<GameRecord[] | null>(null);
  const [gamesError, setGamesError] = useState<string | null>(null);
  const [gamesReload, setGamesReload] = useState(0);
  const [selectedGameId, setSelectedGameId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const boardDate = currentBoard.date;
  const isToday = boardDate === today;
  const votingOpen = currentBoard.voting_open;
  const canSubmit = signedIn && votingOpen;
  const prevDate = shiftIsoDate(boardDate, -1);
  const nextDate = shiftIsoDate(boardDate, 1);
  const hasNext = boardDate < today;
  const loginHref = dailyLoginHref(isToday ? null : boardDate);
  const registerHref = "/register";

  useEffect(() => {
    if (!canSubmit) return;
    let cancelled = false;
    async function load() {
      try {
        const token = await getToken();
        const data = await listMyGames(token, { status: "published", pageSize: 24 });
        if (cancelled) return;
        setPublishedGames(data.items);
        setGamesError(null);
      } catch (error) {
        if (cancelled) return;
        setGamesError(
          errorMessage(error, "Could not load your published games. Try again."),
        );
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [canSubmit, boardDate, gamesReload, getToken]);

  const entries = currentBoard.entries.map((entry) => {
    const override = voteOverrides[entry.game.slug];
    return override ? { ...entry, votes: override.votes } : entry;
  });

  async function handleVote(entry: DailyEntry) {
    if (votingSlug) return;
    setVoteError(null);
    setVotingSlug(entry.game.slug);
    try {
      const token = await getToken();
      const result = await toggleDailyVoteBySlug(token, boardDate, entry.game.slug);
      setVoteOverrides((previous) => ({
        ...previous,
        [entry.game.slug]: { votes: result.votes, voted: result.voted },
      }));
    } catch (error) {
      setVoteError(errorMessage(error, "Could not update the vote. Try again."));
    } finally {
      setVotingSlug(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedGameId) {
      setSubmitError("Choose a published game first.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    const chosen = publishedGames?.find((game) => game.id === selectedGameId);
    try {
      const token = await getToken();
      await submitDailyGame(token, boardDate, selectedGameId);
      const title = chosen?.title ?? "Your game";
      setSubmitMessage(`Submitted "${title}" to today's theme.`);
      setSelectedGameId("");
      setVoteOverrides({});
      try {
        const freshBoard = await getDaily(boardDate);
        setCurrentBoard(freshBoard);
      } catch {
        // The board refreshes on next visit; the submission itself succeeded.
      }
    } catch (error) {
      setSubmitError(errorMessage(error, "Could not submit the game. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  function retryPublishedGames() {
    setPublishedGames(null);
    setGamesError(null);
    setGamesReload((value) => value + 1);
  }

  const gamesLoading = canSubmit && publishedGames === null && gamesError === null;

  return (
    <div className="bg-grid flex-1">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
              Daily drop · one theme a day
            </p>
            <h1 className="mt-2 font-display text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
              {currentBoard.theme}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {currentBoard.description}
            </p>
          </div>
          <div className="rounded-2xl border border-border/80 bg-card/75 px-4 py-3">
            <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.12em] text-primary uppercase">
              <CalendarDays className="size-3.5" /> Theme date
            </p>
            <p className="mt-1 font-display text-lg font-semibold">
              {formatIsoDate(boardDate)}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
              <Clock3 className="size-3" /> UTC · resets at 00:00
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={dailyHref(prevDate)}>
                <ArrowLeft className="size-3.5" /> Previous day
              </Link>
            </Button>
            {!isToday ? (
              <Button asChild size="sm" variant="outline">
                <Link href="/daily">Today&apos;s theme</Link>
              </Button>
            ) : null}
            {hasNext ? (
              <Button asChild size="sm" variant="outline">
                <Link href={dailyHref(nextDate)}>
                  Next day <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            ) : null}
          </div>
          <span
            className={cn(
              "rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.1em] uppercase",
              votingOpen
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-muted/60 text-muted-foreground",
            )}
          >
            {votingOpen ? "Voting open until 00:00 UTC" : "Voting closed"}
          </span>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-4">
            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 font-display text-xl">
                      <Trophy className="size-4 text-primary" />{" "}
                      {isToday ? "Today's board" : "Board for this date"}
                    </CardTitle>
                    <CardDescription>
                      Ranked by votes; ties go to the earliest entry.
                    </CardDescription>
                  </div>
                  <span className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                    {currentBoard.total}{" "}
                    {currentBoard.total === 1 ? "entry" : "entries"}
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                {voteError ? (
                  <p
                    role="alert"
                    className="mb-4 flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                    {voteError}
                  </p>
                ) : null}

                {entries.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-background/40 p-8 text-center">
                    <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 text-primary">
                      <Gamepad2 className="size-5" />
                    </div>
                    <p className="mt-4 font-display text-xl font-semibold">
                      No cabinets on this board yet.
                    </p>
                    <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">
                      {votingOpen
                        ? "Publish a game that fits the theme, then submit it from the panel."
                        : "This theme closed without any published entries."}
                    </p>
                    {votingOpen ? (
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <Button asChild>
                          <Link href={signedIn ? "/play" : registerHref}>
                            {signedIn ? "Open play studio" : "Create a game"}
                          </Link>
                        </Button>
                        <Button asChild variant="outline">
                          <Link href="/gallery">Browse the gallery</Link>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <ol className="space-y-3">
                    {entries.map((entry) => {
                      const override = voteOverrides[entry.game.slug];
                      const voted = override?.voted ?? false;
                      const busy = votingSlug === entry.game.slug;
                      return (
                        <li
                          key={entry.game.slug}
                          aria-label={`Daily entry ${entry.game.title}`}
                          className="rounded-2xl border border-border/80 bg-background/40 p-4"
                        >
                          <div className="flex flex-wrap items-start gap-3">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 font-mono text-sm font-semibold text-primary">
                              {entry.rank}
                            </span>
                            <div className="min-w-0 flex-1 basis-52">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-primary uppercase">
                                  {TEMPLATE_LABELS[entry.game.template]}
                                </span>
                                <span className="font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
                                  by {entry.game.creator_name}
                                </span>
                              </div>
                              <Link
                                href={`/g/${entry.game.slug}`}
                                className="mt-1.5 block font-display text-lg leading-tight font-semibold transition hover:text-primary"
                              >
                                {entry.game.title}
                              </Link>
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                                {entry.game.tagline}
                              </p>
                              <p className="mt-2 flex items-center gap-3 font-mono text-[10px] tracking-[0.06em] text-muted-foreground uppercase">
                                <span className="inline-flex items-center gap-1">
                                  <Play className="size-3" /> {entry.game.plays}{" "}
                                  {entry.game.plays === 1 ? "play" : "plays"}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Heart className="size-3" /> {entry.game.likes}{" "}
                                  {entry.game.likes === 1 ? "like" : "likes"}
                                </span>
                              </p>
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-2">
                              <div className="text-right">
                                <span className="block font-display text-2xl leading-none text-primary">
                                  {entry.votes}
                                </span>
                                <span className="font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                                  {entry.votes === 1 ? "vote" : "votes"}
                                </span>
                              </div>
                              {votingOpen ? (
                                signedIn ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={voted ? "default" : "outline"}
                                    aria-pressed={voted}
                                    aria-label={
                                      voted
                                        ? `Voted for ${entry.game.title}`
                                        : `Vote for ${entry.game.title}`
                                    }
                                    onClick={() => void handleVote(entry)}
                                    disabled={busy}
                                  >
                                    {busy ? (
                                      <Loader2 className="size-3.5 animate-spin" />
                                    ) : (
                                      <Trophy className="size-3.5" />
                                    )}
                                    {voted ? "Voted" : "Vote"}
                                  </Button>
                                ) : (
                                  <Button asChild size="sm" variant="outline">
                                    <Link
                                      href={loginHref}
                                      aria-label={`Sign in to vote for ${entry.game.title}`}
                                    >
                                      Sign in to vote
                                    </Link>
                                  </Button>
                                )
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </CardContent>
            </Card>

            <p className="px-1 text-xs leading-relaxed text-muted-foreground">
              Voting is open only on today&apos;s theme (UTC). One vote per game per player;
              click again to remove it.{" "}
              <Link
                href="/gallery"
                className="text-primary underline-offset-4 hover:underline"
              >
                Browse every public cabinet
              </Link>
              .
            </p>
          </div>

          <aside className="flex min-w-0 flex-col gap-4">
            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <Send className="size-4 text-primary" /> Submit your cabinet
                </CardTitle>
                <CardDescription>
                  {votingOpen
                    ? "Enter one of your published games. One entry per player per day."
                    : "Submissions and voting are closed for this date."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {!votingOpen ? (
                  <div className="space-y-3">
                    <p className="rounded-xl border border-dashed border-border bg-background/40 p-3 text-xs leading-relaxed text-muted-foreground">
                      {currentBoard.active
                        ? "A new theme opens every day at 00:00 UTC with fresh submissions and voting."
                        : "This daily theme is paused right now."}
                    </p>
                    {!isToday ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href="/daily">Open today&apos;s board</Link>
                      </Button>
                    ) : null}
                  </div>
                ) : !signedIn ? (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Sign in to submit a published game and vote for your favourite
                      cabinet. Voting and submitting use the same account.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm">
                        <Link href={loginHref}>Sign in</Link>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link href={registerHref}>Create account</Link>
                      </Button>
                    </div>
                  </div>
                ) : gamesLoading ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" /> Loading your published
                    games…
                  </p>
                ) : gamesError ? (
                  <div className="space-y-3">
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                    >
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                      {gamesError}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={retryPublishedGames}
                    >
                      Retry
                    </Button>
                  </div>
                ) : publishedGames && publishedGames.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-background/40 p-4">
                    <p className="text-sm font-medium">No published games yet.</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      Generate a game in the play studio, publish it from your dashboard,
                      then come back to enter the daily theme.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button asChild size="sm">
                        <Link href="/play">
                          <Sparkles className="size-3.5" /> Open play studio
                        </Link>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link href="/dashboard">Go to dashboard</Link>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form className="space-y-3" noValidate onSubmit={(event) => void handleSubmit(event)}>
                    <div className="space-y-1.5">
                      <Label htmlFor="daily-game-select">Published game</Label>
                      <Select
                        id="daily-game-select"
                        aria-label="Choose a published game"
                        value={selectedGameId}
                        onChange={(event) => {
                          setSelectedGameId(event.target.value);
                          setSubmitError(null);
                        }}
                        disabled={submitting}
                      >
                        <option value="">Choose a published game</option>
                        {(publishedGames ?? []).map((game) => (
                          <option key={game.id} value={game.id}>
                            {game.title} · {TEMPLATE_LABELS[game.template]}
                          </option>
                        ))}
                      </Select>
                    </div>
                    {submitError ? (
                      <p
                        role="alert"
                        className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                      >
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                        {submitError}
                      </p>
                    ) : null}
                    {submitMessage ? (
                      <p
                        role="status"
                        className="flex items-start gap-2 rounded-xl border border-primary/35 bg-primary/10 p-3 text-xs leading-relaxed text-primary"
                      >
                        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                        {submitMessage}
                      </p>
                    ) : null}
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!selectedGameId || submitting}
                    >
                      {submitting ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Send className="size-3.5" />
                      )}
                      {submitting ? "Submitting…" : "Submit to daily drop"}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>

            <Card className="border-primary/25 bg-primary/5">
              <CardContent className="pt-1">
                <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
                  <Sparkles className="size-3.5" /> How the drop works
                </p>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
                  <li>One prompt theme per UTC day, picked from a pool of ten.</li>
                  <li>Publish a cabinet, then submit it once to today&apos;s theme.</li>
                  <li>Vote on other players&apos; cabinets; one vote per game, toggle anytime.</li>
                  <li>Ranked by votes, ties to the earliest entry. Boards stay readable later.</li>
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link href={signedIn ? "/play" : registerHref}>
                      {signedIn ? "Open play studio" : "Create a game"}
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/gallery">Gallery</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </div>
  );
}
