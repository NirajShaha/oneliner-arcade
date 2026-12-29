"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";

interface DailyGame {
  slug: string;
  title: string;
  creator_name: string;
  template: string;
}

interface DailyEntry {
  rank: number;
  votes: number;
  game: DailyGame;
}

interface DailyBoard {
  date: string;
  theme: string;
  description: string;
  voting_open: boolean;
  entries: DailyEntry[];
  total: number;
}

type DailyState =
  | { status: "loading" }
  | { status: "ready"; board: DailyBoard }
  | { status: "unavailable" };

function formatDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function DailyStrip() {
  const [state, setState] = useState<DailyState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch("/api/arcade/daily?limit=3", {
          signal: controller.signal,
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Daily board request failed");
        const board = (await response.json()) as DailyBoard;
        if (controller.signal.aborted) return;
        setState({ status: "ready", board });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ status: "unavailable" });
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  return (
    <section id="daily" className="scroll-mt-20 border-b border-border bg-card/20 py-16 sm:py-20">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-[2rem] border-2 border-primary bg-primary text-primary-foreground shadow-[10px_10px_0_rgba(255,90,54,0.3)]">
          <div className="grid gap-6 p-6 sm:p-9 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8">
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-full border border-primary-foreground/30 bg-primary-foreground/10 px-3 py-1 font-mono text-[10px] font-semibold tracking-[0.2em] uppercase">
                  <Trophy className="size-3.5" /> Daily drop
                </span>
                {state.status === "ready" ? (
                  <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-primary-foreground/70 uppercase">
                    {formatDate(state.board.date)} · UTC
                  </span>
                ) : null}
              </div>

              {state.status === "loading" ? (
                <div aria-busy="true" className="mt-5 space-y-3">
                  <p className="font-mono text-[10px] tracking-[0.18em] text-primary-foreground/70 uppercase">
                    Loading today&apos;s theme…
                  </p>
                  <div className="h-11 w-4/5 animate-pulse rounded-xl bg-primary-foreground/15" />
                  <div className="h-4 w-full max-w-md animate-pulse rounded-full bg-primary-foreground/15" />
                  <div className="h-4 w-3/4 max-w-sm animate-pulse rounded-full bg-primary-foreground/15" />
                </div>
              ) : null}

              {state.status === "unavailable" ? (
                <>
                  <h2 className="mt-4 font-display text-4xl leading-[0.92] font-semibold tracking-tight sm:text-5xl">
                    Today&apos;s theme is warming up.
                  </h2>
                  <p className="mt-4 max-w-md text-sm leading-relaxed text-primary-foreground/80">
                    The daily board could not load just now. Refresh in a moment — or create an
                    account and be ready when it lands.
                  </p>
                </>
              ) : null}

              {state.status === "ready" ? (
                <>
                  <h2 className="mt-4 font-display text-4xl leading-[0.92] font-semibold tracking-tight sm:text-5xl">
                    {state.board.theme}
                  </h2>
                  <p className="mt-4 max-w-md text-sm leading-relaxed text-primary-foreground/80">
                    {state.board.description}
                  </p>
                  <p className="mt-4 font-mono text-[10px] font-semibold tracking-[0.16em] text-primary-foreground/70 uppercase">
                    {state.board.voting_open ? "Voting open until 00:00 UTC" : "Voting closed"}
                  </p>
                </>
              ) : null}

              <div className="mt-6 flex flex-col gap-2 sm:flex-row">
                <Button
                  asChild
                  size="lg"
                  className="h-11 bg-background px-5 text-foreground hover:bg-background/90"
                >
                  <Link href="/register">
                    Create your account <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="h-11 border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
                >
                  <Link href="/login">Sign in</Link>
                </Button>
              </div>
              <p className="mt-4 max-w-md text-xs leading-relaxed text-primary-foreground/70">
                One theme a day. Publish a matching cabinet, play the competition, and vote for
                your favourite. A new theme lands at 00:00 UTC.
              </p>
            </div>

            <div className="rounded-2xl border border-[#2a2a35] bg-[#08080b] p-4 text-foreground sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
                  Today&apos;s board
                </p>
                <span className="font-mono text-[10px] text-muted-foreground uppercase">
                  {state.status === "ready"
                    ? `${state.board.total} ${state.board.total === 1 ? "entry" : "entries"}`
                    : "live"}
                </span>
              </div>

              {state.status === "loading" ? (
                <div className="mt-4 space-y-2.5" aria-hidden>
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="flex items-center gap-3 rounded-xl border border-border/60 px-3 py-3">
                      <div className="size-7 animate-pulse rounded-lg bg-secondary" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-2/3 animate-pulse rounded-full bg-secondary" />
                        <div className="h-2 w-1/2 animate-pulse rounded-full bg-secondary" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {state.status === "unavailable" ? (
                <p className="mt-4 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  The board is offline for a second. Try refreshing the page.
                </p>
              ) : null}

              {state.status === "ready" && state.board.entries.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-border px-4 py-7 text-center">
                  <p className="font-display text-xl font-semibold">No cabinets yet today.</p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Be the first on the board: publish a game and submit it to the daily theme.
                  </p>
                </div>
              ) : null}

              {state.status === "ready" && state.board.entries.length > 0 ? (
                <ol className="mt-4 space-y-2.5">
                  {state.board.entries.map((entry) => (
                    <li
                      key={entry.game.slug}
                      className="flex items-center gap-3 rounded-xl border border-border/70 bg-card/60 px-3 py-2.5"
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/40 bg-primary/10 font-mono text-xs text-primary">
                        {entry.rank}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{entry.game.title}</span>
                        <span className="block truncate font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                          {entry.game.template} · {entry.game.creator_name}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-display text-lg leading-none text-primary">
                          {entry.votes}
                        </span>
                        <span className="font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                          {entry.votes === 1 ? "vote" : "votes"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                <p className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                  One vote per game · ranked by votes
                </p>
                <Link
                  href="/daily"
                  className="inline-flex items-center gap-1 font-mono text-[10px] tracking-[0.12em] text-primary uppercase transition hover:text-foreground"
                >
                  Open full board <ArrowRight className="size-3" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
