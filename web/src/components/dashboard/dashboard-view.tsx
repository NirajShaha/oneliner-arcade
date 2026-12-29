"use client";

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Eye,
  Gamepad2,
  Gauge,
  Loader2,
  Play,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { GamePlayer } from "@/components/game/game-player";
import {
  USAGE_METRIC_LABELS,
  formatUsageNumber,
  UsageProgress,
} from "@/components/play/usage-progress";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  acknowledgeUsageAlert,
  deleteGame,
  deleteUsageLimits,
  getUsageSummary,
  listMyGames,
  listUsageAlerts,
  listUsageEvents,
  publishGame,
  putUsageLimits,
  unpublishGame,
  type GameListResponse,
  type GameRecord,
  type GameRecordStatus,
  type UsageAlert,
  type UsageEvent,
  type UsageLimits,
  type UsageSummary,
} from "@/lib/arcade-api";
import { mintArcadeToken } from "@/lib/auth-token";
import type { GameTemplate } from "@/game/spec";
import { cn } from "@/lib/utils";

const TEMPLATE_LABELS: Record<GameTemplate, string> = {
  catcher: "Catcher",
  runner: "Runner",
  whack: "Whack",
  match: "Match",
};

const STATUS_LABELS: Record<GameRecordStatus, string> = {
  draft: "Draft",
  unlisted: "Unlisted",
  published: "Published",
  removed: "Removed",
};

const MAX_TOKEN_LIMIT = 1_000_000_000;
const MAX_GENERATION_LIMIT = 100_000;
const PAGE_SIZE = 6;

interface LimitFormState {
  monthlyTokens: string;
  dailyGenerations: string;
  monthlyGenerations: string;
  alertPercent: string;
}

const DEFAULT_LIMIT_FORM: LimitFormState = {
  monthlyTokens: "",
  dailyGenerations: "",
  monthlyGenerations: "",
  alertPercent: "80",
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function formatPercent(threshold: number): string {
  return String(Math.round(threshold * 10000) / 100);
}

export function limitsToForm(limits: UsageLimits): LimitFormState {
  return {
    monthlyTokens:
      limits.monthly_token_limit === null ? "" : String(limits.monthly_token_limit),
    dailyGenerations:
      limits.daily_generation_limit === null ? "" : String(limits.daily_generation_limit),
    monthlyGenerations:
      limits.monthly_generation_limit === null
        ? ""
        : String(limits.monthly_generation_limit),
    alertPercent: formatPercent(limits.alert_threshold),
  };
}

export type ParsedLimitForm =
  | {
      ok: true;
      value: {
        monthly_token_limit: number | null;
        daily_generation_limit: number | null;
        monthly_generation_limit: number | null;
        alert_threshold: number;
      };
    }
  | { ok: false; error: string };

function parseOptionalInt(
  raw: string,
  label: string,
  max: number,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} must be a whole number or blank.` };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    return {
      ok: false,
      error: `${label} must be between 1 and ${max.toLocaleString("en-US")}.`,
    };
  }
  return { ok: true, value };
}

export function parseLimitForm(form: LimitFormState): ParsedLimitForm {
  const monthlyTokens = parseOptionalInt(
    form.monthlyTokens,
    "Monthly token limit",
    MAX_TOKEN_LIMIT,
  );
  if (!monthlyTokens.ok) return monthlyTokens;
  const dailyGenerations = parseOptionalInt(
    form.dailyGenerations,
    "Daily generation limit",
    MAX_GENERATION_LIMIT,
  );
  if (!dailyGenerations.ok) return dailyGenerations;
  const monthlyGenerations = parseOptionalInt(
    form.monthlyGenerations,
    "Monthly generation limit",
    MAX_GENERATION_LIMIT,
  );
  if (!monthlyGenerations.ok) return monthlyGenerations;

  const percentRaw = form.alertPercent.trim();
  const percent = Number(percentRaw);
  if (!percentRaw || !Number.isFinite(percent) || percent < 5 || percent > 100) {
    return { ok: false, error: "Alert threshold must be between 5% and 100%." };
  }
  return {
    ok: true,
    value: {
      monthly_token_limit: monthlyTokens.value,
      daily_generation_limit: dailyGenerations.value,
      monthly_generation_limit: monthlyGenerations.value,
      alert_threshold: Math.round(percent * 100) / 10000,
    },
  };
}

function formatDateTime(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
}

function formatDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function statusPillClass(status: GameRecordStatus): string {
  if (status === "published") return "border-primary/40 bg-primary/10 text-primary";
  if (status === "unlisted") return "border-accent/50 bg-accent/10 text-accent";
  if (status === "draft") return "border-border bg-muted/60 text-muted-foreground";
  return "border-destructive/50 bg-destructive/10 text-destructive";
}

interface DashboardViewProps {
  userName: string;
  getToken?: () => Promise<string>;
}

export function DashboardView({
  userName,
  getToken = mintArcadeToken,
}: DashboardViewProps) {
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [alerts, setAlerts] = useState<UsageAlert[]>([]);
  const [events, setEvents] = useState<UsageEvent[]>([]);
  const [games, setGames] = useState<GameListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [gamesLoading, setGamesLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [statusFilter, setStatusFilter] = useState<"" | GameRecordStatus>("");
  const [page, setPage] = useState(1);
  const [previewGame, setPreviewGame] = useState<GameRecord | null>(null);
  const [busyGameId, setBusyGameId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [limitDraft, setLimitDraft] = useState<LimitFormState | null>(null);
  const [limitsError, setLimitsError] = useState<string | null>(null);
  const [limitsBusy, setLimitsBusy] = useState(false);
  const [ackBusyId, setAckBusyId] = useState<string | null>(null);

  const limitForm = limitDraft ?? (summary ? limitsToForm(summary.limits) : DEFAULT_LIMIT_FORM);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const token = await getToken();
        const [summaryData, alertsData, eventsData, gamesData] = await Promise.all([
          getUsageSummary(token),
          listUsageAlerts(token, { limit: 10, unacknowledgedOnly: true }),
          listUsageEvents(token, { limit: 5 }),
          listMyGames(token, {
            page,
            pageSize: PAGE_SIZE,
            status: statusFilter || undefined,
          }),
        ]);
        if (cancelled) return;
        setSummary(summaryData);
        setAlerts(alertsData);
        setEvents(eventsData.items);
        setGames(gamesData);
        setLoadError(null);
      } catch (error) {
        if (!cancelled) {
          setLoadError(errorMessage(error, "Could not load your dashboard. Try again."));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setGamesLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [getToken, page, reloadNonce, statusFilter]);

  const refresh = useCallback(() => {
    setReloadNonce((value) => value + 1);
  }, []);

  function retryLoad() {
    setLoading(true);
    setGamesLoading(true);
    setLoadError(null);
    refresh();
  }

  function handleStatusFilterChange(value: string) {
    setGamesLoading(true);
    setConfirmDeleteId(null);
    setStatusFilter(value as "" | GameRecordStatus);
    setPage(1);
  }

  function handlePageChange(nextPage: number) {
    setGamesLoading(true);
    setPage(nextPage);
  }

  async function handlePublish(game: GameRecord) {
    setBusyGameId(game.id);
    try {
      const token = await getToken();
      const updated = await publishGame(token, game.id);
      setPreviewGame((previous) => (previous?.id === updated.id ? updated : previous));
      toast.success("Game published", { description: updated.title });
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Could not publish the game."));
    } finally {
      setBusyGameId(null);
    }
  }

  async function handleUnpublish(game: GameRecord) {
    setBusyGameId(game.id);
    try {
      const token = await getToken();
      const updated = await unpublishGame(token, game.id);
      setPreviewGame((previous) => (previous?.id === updated.id ? updated : previous));
      toast.success("Game unpublished", { description: updated.title });
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Could not unpublish the game."));
    } finally {
      setBusyGameId(null);
    }
  }

  async function handleDelete(game: GameRecord) {
    setBusyGameId(game.id);
    try {
      const token = await getToken();
      await deleteGame(token, game.id);
      setConfirmDeleteId(null);
      setPreviewGame((previous) => (previous?.id === game.id ? null : previous));
      toast.success("Game removed", { description: game.title });
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Could not remove the game."));
    } finally {
      setBusyGameId(null);
    }
  }

  async function handleAcknowledge(alert: UsageAlert) {
    setAckBusyId(alert.id);
    try {
      const token = await getToken();
      await acknowledgeUsageAlert(token, alert.id);
      setAlerts((previous) => previous.filter((item) => item.id !== alert.id));
      toast.success("Alert acknowledged");
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Could not acknowledge the alert."));
    } finally {
      setAckBusyId(null);
    }
  }

  function updateLimitField(field: keyof LimitFormState, value: string) {
    setLimitDraft({ ...limitForm, [field]: value });
    setLimitsError(null);
  }

  async function handleSaveLimits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseLimitForm(limitForm);
    if (!parsed.ok) {
      setLimitsError(parsed.error);
      return;
    }
    setLimitsBusy(true);
    setLimitsError(null);
    try {
      const token = await getToken();
      await putUsageLimits(token, parsed.value);
      setLimitDraft(null);
      toast.success("Usage limits saved");
      refresh();
    } catch (error) {
      setLimitsError(errorMessage(error, "Could not save usage limits."));
    } finally {
      setLimitsBusy(false);
    }
  }

  async function handleClearLimits() {
    setLimitsBusy(true);
    setLimitsError(null);
    try {
      const token = await getToken();
      await deleteUsageLimits(token);
      setLimitDraft(null);
      toast.success("Usage limits cleared");
      refresh();
    } catch (error) {
      setLimitsError(errorMessage(error, "Could not clear usage limits."));
    } finally {
      setLimitsBusy(false);
    }
  }

  const firstName = userName.split(" ")[0] || userName;

  return (
    <div className="bg-grid flex-1">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
              Dashboard · your arcade cabinet
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Welcome back, {firstName}.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Play and manage your games, publish them, and keep an eye on usage limits
              and alerts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="lg">
              <Link href="/play">
                <Sparkles className="size-4" /> Open play studio
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/account">Account</Link>
            </Button>
          </div>
        </div>

        {loadError ? (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <span className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {loadError}
            </span>
            <Button type="button" size="sm" variant="outline" onClick={retryLoad}>
              Retry
            </Button>
          </div>
        ) : null}

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-5">
            {previewGame ? (
              <Card className="border border-primary/40 bg-card/80">
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-primary uppercase">
                          {TEMPLATE_LABELS[previewGame.template]}
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                            statusPillClass(previewGame.status),
                          )}
                        >
                          {STATUS_LABELS[previewGame.status]}
                        </span>
                      </div>
                      <CardTitle className="mt-2 font-display text-2xl">
                        {previewGame.title}
                      </CardTitle>
                      <CardDescription>{previewGame.tagline}</CardDescription>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {previewGame.status === "published" ||
                      previewGame.status === "unlisted" ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/g/${previewGame.slug}`}>Share page</Link>
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Close game preview"
                        onClick={() => setPreviewGame(null)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex justify-center">
                    <GamePlayer key={previewGame.id} spec={previewGame.spec} />
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2 font-display text-xl">
                      <Gamepad2 className="size-4 text-primary" /> My games
                    </CardTitle>
                    <CardDescription>
                      Drafts are private; publish to share a cabinet page.
                    </CardDescription>
                  </div>
                  <div className="w-44">
                    <Label htmlFor="dashboard-game-status" className="sr-only">
                      Game status filter
                    </Label>
                    <Select
                      id="dashboard-game-status"
                      aria-label="Game status filter"
                      value={statusFilter}
                      onChange={(event) => handleStatusFilterChange(event.target.value)}
                    >
                      <option value="">All active</option>
                      <option value="draft">Drafts</option>
                      <option value="published">Published</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="removed">Removed</option>
                    </Select>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {gamesLoading && !games ? (
                  <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" /> Loading your games…
                  </p>
                ) : !games || games.items.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-background/40 p-6 text-center">
                    <p className="font-display text-lg font-semibold">
                      {statusFilter ? "No games match this filter." : "No games yet."}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {statusFilter
                        ? "Try another status filter."
                        : "Generate your first tiny game in the play studio."}
                    </p>
                    {!statusFilter ? (
                      <Button asChild size="sm" className="mt-4">
                        <Link href="/play">
                          <Sparkles className="size-3.5" /> Open play studio
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {games.items.map((game) => {
                      const busy = busyGameId === game.id;
                      const confirming = confirmDeleteId === game.id;
                      return (
                        <li
                          key={game.id}
                          aria-label={`Game ${game.title}`}
                          className="rounded-2xl border border-border/80 bg-background/40 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-primary uppercase">
                                  {TEMPLATE_LABELS[game.template]}
                                </span>
                                <span
                                  className={cn(
                                    "rounded-full border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                                    statusPillClass(game.status),
                                  )}
                                >
                                  {STATUS_LABELS[game.status]}
                                </span>
                                {game.derivation ? (
                                  <span className="font-mono text-[9px] tracking-[0.1em] text-accent uppercase">
                                    {game.derivation}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-2 truncate font-medium">{game.title}</p>
                              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                                {game.tagline}
                              </p>
                              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] tracking-[0.06em] text-muted-foreground uppercase">
                                <span>{formatDate(game.created_at)}</span>
                                <span className="inline-flex items-center gap-1">
                                  <Play className="size-3" /> {game.plays}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Eye className="size-3" /> {game.likes} likes
                                </span>
                                {game.parent_slug ? (
                                  <Link
                                    href={`/g/${game.parent_slug}`}
                                    className="text-primary underline-offset-4 hover:underline"
                                  >
                                    {game.derivation === "remix"
                                      ? "Remixed from parent"
                                      : "Tweaked from parent"}
                                  </Link>
                                ) : null}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`Preview ${game.title}`}
                                onClick={() => setPreviewGame(game)}
                                disabled={busy}
                              >
                                <Eye className="size-3.5" /> Preview
                              </Button>
                              {game.status === "published" ||
                              game.status === "unlisted" ? (
                                <Button asChild size="sm" variant="outline">
                                  <Link
                                    href={`/g/${game.slug}`}
                                    aria-label={`Open share page for ${game.title}`}
                                  >
                                    Share page
                                  </Link>
                                </Button>
                              ) : null}
                              {game.status === "draft" || game.status === "unlisted" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  aria-label={`Publish ${game.title}`}
                                  onClick={() => void handlePublish(game)}
                                  disabled={busy}
                                >
                                  {busy ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <Send className="size-3.5" />
                                  )}
                                  Publish
                                </Button>
                              ) : null}
                              {game.status === "published" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  aria-label={`Unpublish ${game.title}`}
                                  onClick={() => void handleUnpublish(game)}
                                  disabled={busy}
                                >
                                  {busy ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <Undo2 className="size-3.5" />
                                  )}
                                  Unpublish
                                </Button>
                              ) : null}
                              {confirming ? (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="destructive"
                                    aria-label={`Confirm delete ${game.title}`}
                                    onClick={() => void handleDelete(game)}
                                    disabled={busy}
                                  >
                                    {busy ? (
                                      <Loader2 className="size-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="size-3.5" />
                                    )}
                                    Confirm delete
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setConfirmDeleteId(null)}
                                    disabled={busy}
                                  >
                                    Cancel
                                  </Button>
                                </>
                              ) : game.status !== "removed" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Delete ${game.title}`}
                                  onClick={() => setConfirmDeleteId(game.id)}
                                  disabled={busy}
                                >
                                  <Trash2 className="size-3.5" /> Delete
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {games && games.pages > 1 ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                      Page {games.page} of {games.pages} · {games.total} games
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handlePageChange(games.page - 1)}
                        disabled={games.page <= 1 || gamesLoading}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handlePageChange(games.page + 1)}
                        disabled={games.page >= games.pages || gamesLoading}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <aside className="flex min-w-0 flex-col gap-4">
            <Card className="border-border/80 bg-card/75">
              <CardContent className="pt-1">
                <UsageProgress summary={summary} loading={loading && !summary} />
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <Gauge className="size-4 text-primary" /> Usage limits
                </CardTitle>
                <CardDescription>
                  Blank fields mean unlimited. Saved limits apply on the server.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="space-y-3"
                  noValidate
                  onSubmit={(event) => void handleSaveLimits(event)}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="limit-monthly-tokens">Monthly token limit</Label>
                    <Input
                      id="limit-monthly-tokens"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_TOKEN_LIMIT}
                      step={1}
                      placeholder="Unlimited"
                      value={limitForm.monthlyTokens}
                      onChange={(event) =>
                        updateLimitField("monthlyTokens", event.target.value)
                      }
                      disabled={limitsBusy}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="limit-daily-generations">Daily generation limit</Label>
                      <Input
                        id="limit-daily-generations"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MAX_GENERATION_LIMIT}
                        step={1}
                        placeholder="Unlimited"
                        value={limitForm.dailyGenerations}
                        onChange={(event) =>
                          updateLimitField("dailyGenerations", event.target.value)
                        }
                        disabled={limitsBusy}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="limit-monthly-generations">Monthly generation limit</Label>
                      <Input
                        id="limit-monthly-generations"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MAX_GENERATION_LIMIT}
                        step={1}
                        placeholder="Unlimited"
                        value={limitForm.monthlyGenerations}
                        onChange={(event) =>
                          updateLimitField("monthlyGenerations", event.target.value)
                        }
                        disabled={limitsBusy}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="limit-alert-percent">Alert threshold (%)</Label>
                    <Input
                      id="limit-alert-percent"
                      type="number"
                      inputMode="decimal"
                      min={5}
                      max={100}
                      step="any"
                      value={limitForm.alertPercent}
                      onChange={(event) =>
                        updateLimitField("alertPercent", event.target.value)
                      }
                      disabled={limitsBusy}
                    />
                    <p className="font-mono text-[9px] tracking-[0.06em] text-muted-foreground uppercase">
                      5–100% · hard stop always at 100%
                    </p>
                  </div>

                  {limitsError ? (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                    >
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                      {limitsError}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" disabled={limitsBusy}>
                      {limitsBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      Save limits
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleClearLimits()}
                      disabled={limitsBusy}
                    >
                      Clear limits
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <AlertTriangle className="size-4 text-accent" /> Alerts
                  {alerts.length > 0 ? (
                    <span className="rounded-full border border-accent/50 bg-accent/10 px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-accent">
                      {alerts.length}
                    </span>
                  ) : null}
                </CardTitle>
                <CardDescription>Unacknowledged usage alerts.</CardDescription>
              </CardHeader>
              <CardContent>
                {alerts.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-background/40 p-3 text-sm text-muted-foreground">
                    No unacknowledged alerts.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {alerts.map((alert) => (
                      <li
                        key={alert.id}
                        aria-label={`Alert ${USAGE_METRIC_LABELS[alert.metric]}`}
                        className="rounded-xl border border-accent/40 bg-accent/10 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-medium text-accent">
                              {USAGE_METRIC_LABELS[alert.metric]}
                            </p>
                            <p className="mt-0.5 font-mono text-[9px] tracking-[0.06em] text-muted-foreground uppercase">
                              Crossed {formatPercent(alert.threshold)}% ·{" "}
                              {formatDateTime(alert.triggered_at)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            aria-label={`Acknowledge ${USAGE_METRIC_LABELS[alert.metric]} alert`}
                            onClick={() => void handleAcknowledge(alert)}
                            disabled={ackBusyId === alert.id}
                          >
                            {ackBusyId === alert.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <CheckCircle2 className="size-3" />
                            )}
                            Ack
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <Clock3 className="size-4 text-primary" /> Recent generations
                </CardTitle>
                <CardDescription>Last five provider calls.</CardDescription>
              </CardHeader>
              <CardContent>
                {events.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-background/40 p-3 text-sm text-muted-foreground">
                    No generation events yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {events.map((event) => (
                      <li
                        key={event.id}
                        className="rounded-xl border border-border/70 bg-background/40 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate font-mono text-[10px] tracking-[0.04em] text-foreground">
                            {event.provider} · {event.model}
                          </p>
                          <span
                            className={cn(
                              "shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8px] tracking-[0.08em] uppercase",
                              event.status === "ok"
                                ? "border-primary/40 text-primary"
                                : event.status === "error"
                                  ? "border-destructive/50 text-destructive"
                                  : "border-border text-muted-foreground",
                            )}
                          >
                            {event.status}
                          </span>
                        </div>
                        <p className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                          {formatUsageNumber(event.total_tokens)} tokens
                          {event.estimated ? " (est.)" : ""} · {event.latency_ms} ms ·{" "}
                          {formatDateTime(event.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </div>
  );
}
