import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Gamepad2,
  Heart,
  Play,
  Search,
  Sparkles,
  Trophy,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { GameTemplate } from "@/game/spec";
import { fetchGalleryServer, fetchLeaderboardServer } from "@/lib/arcade-server";
import {
  GALLERY_PAGE_SIZE,
  GALLERY_SORTS,
  GALLERY_TEMPLATES,
  galleryHref,
  parseGalleryParams,
} from "@/lib/gallery-query";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gallery",
  description:
    "Play public OneLine Arcade cabinets, filter by template, search titles and creators, and see the leaderboard.",
};

const TEMPLATE_LABELS: Record<GameTemplate, string> = {
  catcher: "Catcher",
  runner: "Runner",
  whack: "Whack",
  match: "Match",
};

const SORT_LABELS: Record<"newest" | "top" | "plays", string> = {
  newest: "Newest",
  top: "Top liked",
  plays: "Most played",
};

interface GalleryPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function GalleryPage({ searchParams }: GalleryPageProps) {
  const params = parseGalleryParams(await searchParams);
  const [galleryResult, leaderboardResult] = await Promise.all([
    fetchGalleryServer({
      template: params.template,
      q: params.q || null,
      sort: params.sort,
      page: params.page,
      pageSize: GALLERY_PAGE_SIZE,
    }),
    fetchLeaderboardServer({ page: 1, pageSize: 5 }),
  ]);

  const hasFilters = Boolean(
    params.template || params.q || params.sort !== "newest" || params.page > 1,
  );

  return (
    <div className="bg-grid flex-1">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
              Gallery · public cabinets
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Fresh from the arcade.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Every published cabinet is free to play in your browser — no login needed.
              Filter by template, search for an idea, or climb the leaderboard.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="lg">
              <Link href="/daily">
                <Trophy className="size-4" /> Daily drop
              </Link>
            </Button>
            <Button asChild size="lg">
              <Link href="/play">
                <Sparkles className="size-4" /> Make a game
              </Link>
            </Button>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-5">
            <Card className="border-border/80 bg-card/75">
              <CardContent className="space-y-4 pt-1">
                <form action="/gallery" method="get" className="flex gap-2">
                  {params.template ? (
                    <input type="hidden" name="template" value={params.template} />
                  ) : null}
                  {params.sort !== "newest" ? (
                    <input type="hidden" name="sort" value={params.sort} />
                  ) : null}
                  <div className="relative min-w-0 flex-1">
                    <label htmlFor="gallery-search" className="sr-only">
                      Search cabinets
                    </label>
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="gallery-search"
                      name="q"
                      defaultValue={params.q}
                      maxLength={60}
                      placeholder="Search titles, taglines, creators"
                      className="pl-9"
                    />
                  </div>
                  <Button type="submit" variant="secondary">
                    Search
                  </Button>
                </form>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                      Template
                    </span>
                    <Link
                      href={galleryHref({ ...params, template: null, page: 1 })}
                      aria-current={params.template === null ? "page" : undefined}
                      className={`rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.08em] uppercase transition ${
                        params.template === null
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                      }`}
                    >
                      All
                    </Link>
                    {GALLERY_TEMPLATES.map((template) => (
                      <Link
                        key={template}
                        href={galleryHref({ ...params, template, page: 1 })}
                        aria-current={params.template === template ? "page" : undefined}
                        className={`rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.08em] uppercase transition ${
                          params.template === template
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                        }`}
                      >
                        {TEMPLATE_LABELS[template]}
                      </Link>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                      Sort
                    </span>
                    {GALLERY_SORTS.map((sort) => (
                      <Link
                        key={sort}
                        href={galleryHref({ ...params, sort, page: 1 })}
                        aria-current={params.sort === sort ? "page" : undefined}
                        className={`rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.08em] uppercase transition ${
                          params.sort === sort
                            ? "border-accent bg-accent/15 text-accent"
                            : "border-border text-muted-foreground hover:border-accent/50 hover:text-foreground"
                        }`}
                      >
                        {SORT_LABELS[sort]}
                      </Link>
                    ))}
                  </div>
                </div>

                {hasFilters ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                    {params.q ? (
                      <span>
                        Search: <span className="text-foreground">&ldquo;{params.q}&rdquo;</span>
                      </span>
                    ) : null}
                    {params.template ? (
                      <span>
                        Template:{" "}
                        <span className="text-foreground">
                          {TEMPLATE_LABELS[params.template]}
                        </span>
                      </span>
                    ) : null}
                    <Button asChild size="xs" variant="ghost">
                      <Link href="/gallery">Clear filters</Link>
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {galleryResult.status === "error" ? (
              <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-destructive">
                <p className="font-medium">The gallery is taking a quick break.</p>
                <p className="mt-1 leading-relaxed">
                  We could not reach the game service. Try again in a moment.
                </p>
                <Button asChild size="sm" variant="outline" className="mt-4">
                  <Link href={galleryHref(params)}>Try again</Link>
                </Button>
              </div>
            ) : galleryResult.data.items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-background/40 p-10 text-center">
                <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 text-primary">
                  <Gamepad2 className="size-5" />
                </div>
                <p className="mt-4 font-display text-xl font-semibold">
                  {hasFilters ? "No cabinets match those filters." : "No published cabinets yet."}
                </p>
                <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">
                  {hasFilters
                    ? "Try a different template or search term — or clear the filters to see everything."
                    : "Generate a game in the play studio, publish it, and it will show up here."}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {hasFilters ? (
                    <Button asChild variant="outline">
                      <Link href="/gallery">Clear filters</Link>
                    </Button>
                  ) : null}
                  {params.page > 1 ? (
                    <Button asChild variant="outline">
                      <Link href={galleryHref({ ...params, page: 1 })}>
                        <ArrowLeft className="size-4" /> First page
                      </Link>
                    </Button>
                  ) : null}
                  <Button asChild>
                    <Link href="/play">
                      <Sparkles className="size-4" /> Open play studio
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <ul className="grid gap-4 sm:grid-cols-2">
                  {galleryResult.data.items.map((game) => (
                    <li key={game.slug}>
                      <Link
                        href={`/g/${game.slug}`}
                        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/75 transition hover:border-primary/50 hover:bg-card"
                      >
                        <div
                          className="flex h-24 items-end justify-between p-4"
                          style={{
                            background: `linear-gradient(135deg, ${game.spec.palette.background} 0%, ${game.spec.palette.background} 55%, ${game.spec.palette.primary} 140%)`,
                          }}
                        >
                          <span
                            className="rounded-full border px-2.5 py-0.5 font-mono text-[9px] tracking-[0.12em] uppercase"
                            style={{
                              borderColor: game.spec.palette.primary,
                              color: game.spec.palette.primary,
                              backgroundColor: `${game.spec.palette.background}cc`,
                            }}
                          >
                            {TEMPLATE_LABELS[game.template]}
                          </span>
                          {game.derivation ? (
                            <span
                              className="rounded-full border px-2 py-0.5 font-mono text-[9px] tracking-[0.12em] uppercase"
                              style={{
                                borderColor: game.spec.palette.accent,
                                color: game.spec.palette.accent,
                                backgroundColor: `${game.spec.palette.background}cc`,
                              }}
                            >
                              {game.derivation}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-1 flex-col p-4">
                          <h2 className="font-display text-lg leading-tight font-semibold transition group-hover:text-primary">
                            {game.title}
                          </h2>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {game.tagline}
                          </p>
                          <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3 font-mono text-[10px] tracking-[0.06em] text-muted-foreground uppercase">
                            <span className="min-w-0 truncate">{game.creator_name}</span>
                            <span className="flex shrink-0 items-center gap-3">
                              <span className="inline-flex items-center gap-1">
                                <Play className="size-3" /> {game.plays}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Heart className="size-3" /> {game.likes}
                              </span>
                            </span>
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                    Page {galleryResult.data.page} of {Math.max(galleryResult.data.pages, 1)} ·{" "}
                    {galleryResult.data.total}{" "}
                    {galleryResult.data.total === 1 ? "cabinet" : "cabinets"}
                  </p>
                  <div className="flex items-center gap-2">
                    {galleryResult.data.page > 1 ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href={galleryHref({ ...params, page: params.page - 1 })}>
                          <ArrowLeft className="size-3.5" /> Previous
                        </Link>
                      </Button>
                    ) : null}
                    {galleryResult.data.page < galleryResult.data.pages ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href={galleryHref({ ...params, page: params.page + 1 })}>
                          Next <ArrowRight className="size-3.5" />
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </>
            )}
          </div>

          <aside className="flex min-w-0 flex-col gap-4">
            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <Trophy className="size-4 text-primary" /> Leaderboard
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  Top published cabinets by likes, then plays.
                </p>
              </CardHeader>
              <CardContent>
                {leaderboardResult.status === "error" ? (
                  <p className="rounded-xl border border-dashed border-border bg-background/40 p-3 text-sm text-muted-foreground">
                    The leaderboard is unavailable right now.
                  </p>
                ) : leaderboardResult.data.items.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-background/40 p-3 text-sm text-muted-foreground">
                    The leaderboard is warming up. Publish a cabinet to claim rank #1.
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {leaderboardResult.data.items.map((item) => (
                      <li
                        key={item.game.slug}
                        className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/40 px-3 py-2.5"
                      >
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/40 bg-primary/10 font-mono text-xs text-primary">
                          {item.rank}
                        </span>
                        <span className="min-w-0 flex-1">
                          <Link
                            href={`/g/${item.game.slug}`}
                            className="block truncate text-sm font-medium transition hover:text-primary"
                          >
                            {item.game.title}
                          </Link>
                          <span className="block truncate font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                            {TEMPLATE_LABELS[item.game.template]} · {item.game.creator_name}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-mono text-xs text-primary">
                            {item.game.likes} {item.game.likes === 1 ? "like" : "likes"}
                          </span>
                          <span className="block font-mono text-[9px] text-muted-foreground">
                            {item.game.plays} {item.game.plays === 1 ? "play" : "plays"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>

            <Card className="border-primary/25 bg-primary/5">
              <CardContent className="pt-1">
                <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
                  Your turn
                </p>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Type one line, get a tiny game, publish it and share the cabinet page.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link href="/play">Open play studio</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/register">Create account</Link>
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
