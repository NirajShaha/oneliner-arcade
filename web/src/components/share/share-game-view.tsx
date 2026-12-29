"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Copy,
  Gamepad2,
  Heart,
  Loader2,
  Sparkles,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { GamePlayer } from "@/components/game/game-player";
import { Button } from "@/components/ui/button";
import {
  recordGamePlay,
  remixGame,
  toggleGameLike,
  type PublicGameRecord,
} from "@/lib/arcade-api";
import { mintArcadeToken } from "@/lib/auth-token";
import type { GameTemplate } from "@/game/spec";

const TEMPLATE_LABELS: Record<GameTemplate, string> = {
  catcher: "Catcher",
  runner: "Runner",
  whack: "Whack",
  match: "Match",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

interface ShareGameViewProps {
  game: PublicGameRecord;
  signedIn: boolean;
  getToken?: () => Promise<string>;
}

export function ShareGameView({
  game,
  signedIn,
  getToken = mintArcadeToken,
}: ShareGameViewProps) {
  const [plays, setPlays] = useState(game.plays);
  const [likes, setLikes] = useState(game.likes);
  const [liked, setLiked] = useState(false);
  const [liking, setLiking] = useState(false);
  const [remixing, setRemixing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [remixMessage, setRemixMessage] = useState<string | null>(null);
  const playRecordedRef = useRef(false);

  const loginNext = `/login?next=${encodeURIComponent(`/g/${game.slug}`)}`;
  const publishedLabel = formatDate(game.published_at ?? game.created_at);

  function handleGameStart() {
    if (playRecordedRef.current) return;
    playRecordedRef.current = true;
    void recordGamePlay(game.slug)
      .then((result) => setPlays(result.plays))
      .catch(() => {
        playRecordedRef.current = false;
      });
  }

  async function handleLike() {
    if (liking) return;
    setActionError(null);
    setLiking(true);
    try {
      const token = await getToken();
      const result = await toggleGameLike(token, game.slug);
      setLiked(result.liked);
      setLikes(result.likes);
      toast.success(result.liked ? "Liked this game" : "Like removed");
    } catch (error) {
      const message = errorMessage(error, "Could not update the like. Try again.");
      setActionError(message);
      toast.error(message);
    } finally {
      setLiking(false);
    }
  }

  async function handleRemix() {
    if (remixing) return;
    setActionError(null);
    setRemixMessage(null);
    setRemixing(true);
    try {
      const token = await getToken();
      const copy = await remixGame(token, game.slug);
      setRemixMessage(`Remix saved to your drafts: ${copy.title}`);
      toast.success("Remix saved to your drafts", { description: copy.title });
    } catch (error) {
      const message = errorMessage(error, "Could not remix this game. Try again.");
      setActionError(message);
      toast.error(message);
    } finally {
      setRemixing(false);
    }
  }

  return (
    <div className="bg-grid flex-1">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase transition hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Back to arcade
        </Link>

        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.12em] text-primary uppercase">
                {TEMPLATE_LABELS[game.template]}
              </span>
              {game.derivation ? (
                <span className="rounded-full border border-accent/50 bg-accent/10 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.12em] text-accent uppercase">
                  {game.derivation}
                </span>
              ) : null}
              <span className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                Free · no login to play
              </span>
            </div>
            <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              {game.title}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {game.tagline}
            </p>

            <div className="mt-6">
              <GamePlayer spec={game.spec} onGameStart={handleGameStart} />
            </div>
          </div>

          <aside className="flex min-w-0 flex-col gap-4">
            <div className="rounded-2xl border border-border/80 bg-card/75 p-5">
              <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
                Cabinet details
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <UserRound className="size-3.5" /> Creator
                  </dt>
                  <dd className="max-w-40 truncate font-medium">{game.creator_name}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Gamepad2 className="size-3.5" /> Plays
                  </dt>
                  <dd className="font-mono text-xs">{plays.toLocaleString("en-US")}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Heart className="size-3.5" /> Likes
                  </dt>
                  <dd className="font-mono text-xs">{likes.toLocaleString("en-US")}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Published</dt>
                  <dd className="font-mono text-[11px] text-muted-foreground">
                    {publishedLabel ?? "Recently"}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 grid grid-cols-2 gap-2">
                {signedIn ? (
                  <Button
                    type="button"
                    variant={liked ? "default" : "outline"}
                    aria-pressed={liked}
                    onClick={() => void handleLike()}
                    disabled={liking}
                  >
                    {liking ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Heart
                        className="size-4"
                        fill={liked ? "currentColor" : "none"}
                      />
                    )}
                    {liked ? "Liked" : "Like"}
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link href={loginNext} aria-label="Sign in to like this game">
                      <Heart className="size-4" /> Like
                    </Link>
                  </Button>
                )}

                {signedIn ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void handleRemix()}
                    disabled={remixing}
                  >
                    {remixing ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Copy className="size-4" />
                    )}
                    {remixing ? "Remixing…" : "Remix"}
                  </Button>
                ) : (
                  <Button asChild variant="secondary">
                    <Link
                      href={loginNext}
                      aria-label="Sign in to remix this game"
                    >
                      <Copy className="size-4" /> Sign in to remix
                    </Link>
                  </Button>
                )}
              </div>

              {actionError ? (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                >
                  {actionError}
                </p>
              ) : null}
              {remixMessage ? (
                <p
                  role="status"
                  className="mt-3 rounded-xl border border-primary/35 bg-primary/10 p-3 text-xs leading-relaxed text-primary"
                >
                  {remixMessage}
                </p>
              ) : null}
              {!signedIn ? (
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  Sign in to like, remix and save games to your own drafts.
                </p>
              ) : null}
            </div>

            {game.parent_slug ? (
              <div className="rounded-2xl border border-border/80 bg-card/60 p-5">
                <p className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                  Lineage
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {game.derivation === "remix" ? "Remixed from " : "Tweaked from "}
                  <Link
                    href={`/g/${game.parent_slug}`}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    the original cabinet
                  </Link>
                  .
                </p>
              </div>
            ) : null}

            <div className="rounded-2xl border border-primary/25 bg-primary/5 p-5">
              <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-primary uppercase">
                <Sparkles className="size-3.5" /> Make your own
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                One line becomes a tiny playable game. Use the download button in the
                player to save a 1200×630 share card PNG.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href={signedIn ? "/play" : "/register"}>
                    {signedIn ? "Open play studio" : "Create a game"}
                  </Link>
                </Button>
                {signedIn ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href="/dashboard">Dashboard</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
