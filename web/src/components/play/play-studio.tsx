"use client";

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  Gamepad2,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { GamePlayer } from "@/components/game/game-player";
import { ConnectionsModal } from "@/components/play/connections-modal";
import {
  USAGE_METRIC_LABELS,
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
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ArcadeApiError,
  generateGame,
  getUsageSummary,
  listConnections,
  listProviders,
  type ConnectionRecord,
  type GameRecord,
  type ProviderPreset,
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

const TEMPLATE_OPTIONS: Array<{ value: "auto" | GameTemplate; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "catcher", label: "Catcher" },
  { value: "runner", label: "Runner" },
  { value: "whack", label: "Whack" },
  { value: "match", label: "Match" },
];

const IDEA_CHIPS: Array<{ label: string; prompt: string }> = [
  { label: "Samosas", prompt: "A cat catches falling samosas in a basket" },
  { label: "Rickshaw", prompt: "A rickshaw driver jumps crates and grabs chai on a rooftop run" },
  { label: "Monday blues", prompt: "Whack the Monday blues tasks before they pile up" },
  { label: "Chai match", prompt: "A memory match game with chai-time snacks and kettles" },
];

interface GenerationErrorState {
  message: string;
  code: string | null;
  details: string[];
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function toGenerationError(error: unknown): GenerationErrorState {
  if (error instanceof ArcadeApiError) {
    const details: string[] = [];
    if (error.blocked.length > 0) {
      details.push(
        `Blocked metrics: ${error.blocked
          .map((metric) => USAGE_METRIC_LABELS[metric as keyof typeof USAGE_METRIC_LABELS] ?? metric)
          .join(", ")}`,
      );
    }
    for (const item of error.errors.slice(0, 6)) {
      if (!details.includes(item) && item !== error.message) details.push(item);
    }
    return {
      message: error.message,
      code: error.code,
      details,
    };
  }
  return {
    message: errorMessage(error, "Could not generate a game. Please try again."),
    code: null,
    details: [],
  };
}

interface PlayStudioProps {
  userName: string;
  initialPrompt?: string;
  getToken?: () => Promise<string>;
}

export function PlayStudio({
  userName,
  initialPrompt = "",
  getToken = mintArcadeToken,
}: PlayStudioProps) {
  const [providers, setProviders] = useState<ProviderPreset[]>([]);
  const [connections, setConnections] = useState<ConnectionRecord[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);

  const [prompt, setPrompt] = useState(initialPrompt.slice(0, 500));
  const [templateHint, setTemplateHint] = useState<"auto" | GameTemplate>("auto");
  const [modelSelection, setModelSelection] = useState<{
    connectionId: string;
    model: string;
  } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<GenerationErrorState | null>(null);
  const [currentGame, setCurrentGame] = useState<GameRecord | null>(null);

  const selectedConnection =
    connections.find((connection) => connection.id === selectedConnectionId) ?? null;
  const selectedProvider =
    providers.find((provider) => provider.id === selectedConnection?.provider) ?? null;
  const overrideModel =
    modelSelection && modelSelection.connectionId === selectedConnectionId
      ? modelSelection.model
      : "";
  const modelOptions = Array.from(
    new Set([
      ...(selectedConnection ? [selectedConnection.model] : []),
      ...(selectedProvider?.models ?? []),
    ]),
  );
  const blockedMetrics = usage?.blocked ?? [];
  const usageBlocked = blockedMetrics.length > 0 || usage?.status === "blocked";
  const canGenerate =
    !loading &&
    !generating &&
    !usageBlocked &&
    Boolean(selectedConnection) &&
    prompt.trim().length > 0;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const token = await getToken();
        const [providerList, connectionList, summary] = await Promise.all([
          listProviders(token),
          listConnections(token),
          getUsageSummary(token),
        ]);
        if (cancelled) return;
        setProviders(providerList);
        setConnections(connectionList);
        setUsage(summary);
        setSelectedConnectionId((previous) => {
          if (previous && connectionList.some((item) => item.id === previous)) {
            return previous;
          }
          return connectionList[0]?.id ?? null;
        });
        setLoadError(null);
      } catch (error) {
        if (!cancelled) {
          setLoadError(errorMessage(error, "Could not load your studio. Please try again."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [getToken, reloadNonce]);

  function retryLoad() {
    setLoading(true);
    setLoadError(null);
    setReloadNonce((value) => value + 1);
  }

  const refreshConnectionsAndUsage = useCallback(
    async (options?: { selectId?: string }) => {
      const token = await getToken();
      const [nextConnections, nextSummary] = await Promise.all([
        listConnections(token),
        getUsageSummary(token),
      ]);
      setConnections(nextConnections);
      setUsage(nextSummary);
      setSelectedConnectionId((previous) => {
        if (options?.selectId && nextConnections.some((item) => item.id === options.selectId)) {
          return options.selectId;
        }
        if (previous && nextConnections.some((item) => item.id === previous)) {
          return previous;
        }
        return nextConnections[0]?.id ?? null;
      });
    },
    [getToken],
  );

  const refreshUsage = useCallback(async () => {
    const token = await getToken();
    const summary = await getUsageSummary(token);
    setUsage(summary);
  }, [getToken]);

  async function handleGenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGenerationError(null);
    if (!selectedConnection) {
      setGenerationError({
        message: "Add an AI connection before generating a game.",
        code: null,
        details: [],
      });
      return;
    }
    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length < 3) {
      setGenerationError({
        message: "Write a few more words (at least 3 characters).",
        code: null,
        details: [],
      });
      return;
    }
    if (usageBlocked) {
      setGenerationError({
        message: "Generation is blocked by your usage limits.",
        code: "usage_limit_reached",
        details: [],
      });
      return;
    }

    setGenerating(true);
    try {
      const token = await getToken();
      const game = await generateGame(token, {
        connectionId: selectedConnection.id,
        prompt: trimmedPrompt,
        templateHint: templateHint === "auto" ? undefined : templateHint,
        model: overrideModel || undefined,
      });
      setCurrentGame(game);
      toast.success("Game generated", {
        description: `${game.title} · saved as draft`,
      });
    } catch (error) {
      setGenerationError(toGenerationError(error));
    } finally {
      try {
        await refreshUsage();
      } catch {
        // Keep the generation result/error visible even if the summary refresh fails.
      }
      setGenerating(false);
    }
  }

  return (
    <div className="bg-grid flex-1">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
              Play studio · one line → one game
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Make a tiny game.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Write one idea. Your own AI key turns it into a strict GameSpec, the fixed
              Canvas engine plays it, and the game is saved to your drafts.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            aria-haspopup="dialog"
            onClick={() => setModalOpen(true)}
          >
            <KeyRound className="size-4" /> AI connections
          </Button>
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

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-6">
            <Card className="border border-border/80 bg-card/80 shadow-[8px_8px_0_rgba(212,255,63,0.1)]">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-xl">
                  <Sparkles className="size-4 text-primary" /> One-line idea
                </CardTitle>
                <CardDescription>
                  Short and playful works best: a hero, an action, a twist. The AI returns
                  data only — never HTML or JavaScript.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-5" onSubmit={(event) => void handleGenerate(event)}>
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="studio-prompt">Game prompt</Label>
                      <span className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground">
                        {prompt.length}/500
                      </span>
                    </div>
                    <Textarea
                      id="studio-prompt"
                      aria-label="Game prompt"
                      rows={3}
                      maxLength={500}
                      placeholder="A cat catches falling samosas in a basket"
                      value={prompt}
                      onChange={(event) => setPrompt(event.target.value)}
                      disabled={generating}
                      className="mt-1.5 min-h-24 resize-y"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
                        Try:
                      </span>
                      {IDEA_CHIPS.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() => setPrompt(chip.prompt)}
                          disabled={generating}
                          className="rounded-full border border-border/80 bg-background/60 px-2.5 py-1 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase transition hover:border-primary/50 hover:text-foreground disabled:opacity-50"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p id="template-hint-label" className="text-sm font-medium">
                      Template hint
                    </p>
                    <div
                      role="group"
                      aria-labelledby="template-hint-label"
                      className="mt-2 flex flex-wrap gap-1.5"
                    >
                      {TEMPLATE_OPTIONS.map((option) => (
                        <Button
                          key={option.value}
                          type="button"
                          size="sm"
                          variant={templateHint === option.value ? "default" : "outline"}
                          aria-pressed={templateHint === option.value}
                          onClick={() => setTemplateHint(option.value)}
                          disabled={generating}
                          className="font-mono text-[10px] tracking-[0.1em] uppercase"
                        >
                          {option.label}
                        </Button>
                      ))}
                    </div>
                    <p className="mt-1.5 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
                      Auto lets the model choose one of the four templates.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="studio-connection">AI connection</Label>
                      <Select
                        id="studio-connection"
                        aria-label="AI connection"
                        value={selectedConnectionId ?? ""}
                        onChange={(event) => setSelectedConnectionId(event.target.value || null)}
                        disabled={loading || generating || connections.length === 0}
                      >
                        {connections.length === 0 ? (
                          <option value="">
                            {loading ? "Loading connections…" : "No connections yet"}
                          </option>
                        ) : null}
                        {connections.map((connection) => (
                          <option key={connection.id} value={connection.id}>
                            {connection.label} ·{" "}
                            {providers.find((provider) => provider.id === connection.provider)
                              ?.label ?? connection.provider}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="studio-model">Model</Label>
                      <Select
                        id="studio-model"
                        aria-label="Model"
                        value={overrideModel}
                        onChange={(event) =>
                          setModelSelection({
                            connectionId: selectedConnectionId ?? "",
                            model: event.target.value,
                          })
                        }
                        disabled={!selectedConnection || generating}
                      >
                        <option value="">
                          Connection default
                          {selectedConnection ? ` · ${selectedConnection.model}` : ""}
                        </option>
                        {modelOptions.map((model) => (
                          <option key={model} value={model}>
                            {model}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {!loading && connections.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-4">
                      <div>
                        <p className="text-sm font-medium">Connect an AI provider first</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                          Add an API key in AI connections. It stays encrypted and masked.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setModalOpen(true)}
                      >
                        <KeyRound className="size-3.5" /> Add connection
                      </Button>
                    </div>
                  ) : null}

                  {usageBlocked ? (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                    >
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                      Generation is paused because a usage limit is reached (
                      {blockedMetrics
                        .map((metric) => USAGE_METRIC_LABELS[metric])
                        .join(", ") || "usage limit"}
                      ). The server enforces this hard stop before calling your provider.
                    </p>
                  ) : null}

                  {generationError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                    >
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      <div>
                        <p className="font-medium">{generationError.message}</p>
                        {generationError.details.length > 0 ? (
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                            {generationError.details.map((detail) => (
                              <li key={detail}>{detail}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Button type="submit" size="lg" disabled={!canGenerate} className="sm:min-w-44">
                      {generating ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Sparkles className="size-4" />
                      )}
                      {generating ? "Generating…" : "Generate game"}
                    </Button>
                    <p className="font-mono text-[9px] leading-relaxed tracking-[0.08em] text-muted-foreground uppercase">
                      One provider call · usage limits checked before decryption
                    </p>
                  </div>
                </form>
              </CardContent>
            </Card>

            <div id="play-result" aria-live="polite">
              {generating ? (
                <Card className="border border-primary/40 bg-card/80" aria-busy="true">
                  <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                    <Loader2 className="size-7 animate-spin text-primary" />
                    <p className="font-display text-xl font-semibold">
                      Drawing your one-line game…
                    </p>
                    <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                      The model is writing a strict GameSpec, then the simulator checks it
                      is playable. Live providers can take 10–30 seconds.
                    </p>
                  </CardContent>
                </Card>
              ) : currentGame ? (
                <Card className="border border-primary/35 bg-card/80">
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
                        Generated · saved to drafts
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-primary uppercase">
                          {TEMPLATE_LABELS[currentGame.template]}
                        </span>
                        <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                          {currentGame.status}
                        </span>
                      </div>
                    </div>
                    <CardTitle className="font-display text-2xl">{currentGame.title}</CardTitle>
                    <CardDescription>{currentGame.tagline}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <GamePlayer key={currentGame.id} spec={currentGame.spec} />
                    <p className="mt-3 px-1 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
                      Saved slug · {currentGame.slug}
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <Card className="border border-dashed border-border/80 bg-card/50">
                  <CardContent className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                    <span className="flex size-11 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
                      <Gamepad2 className="size-5" />
                    </span>
                    <p className="font-display text-lg font-semibold">Your game will appear here</p>
                    <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                      Connect a provider key, type an idea above, and press Generate game.
                      You can play it right here with keyboard or touch.
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>

          <aside className="flex min-w-0 flex-col gap-4">
            <Card className="border-border/80 bg-card/75">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display text-lg">
                  <KeyRound className="size-4 text-primary" /> AI connection
                </CardTitle>
                <CardDescription>
                  Signed in as {userName}. Keys are encrypted per user.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {selectedConnection ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{selectedConnection.label}</p>
                        <p className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                          {selectedProvider?.label ?? selectedConnection.provider}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                          selectedConnection.status === "ok"
                            ? "border-primary/40 bg-primary/10 text-primary"
                            : selectedConnection.status === "failed"
                              ? "border-destructive/50 bg-destructive/10 text-destructive"
                              : "border-border bg-muted/60 text-muted-foreground",
                        )}
                      >
                        {selectedConnection.status === "ok" ? (
                          <CheckCircle2 className="size-3" />
                        ) : null}
                        {selectedConnection.status === "ok"
                          ? "Works"
                          : selectedConnection.status === "failed"
                            ? "Failed"
                            : "Untested"}
                      </span>
                    </div>
                    <dl className="space-y-1.5 font-mono text-[11px] text-muted-foreground">
                      <div className="flex justify-between gap-2">
                        <dt>Key</dt>
                        <dd className="text-foreground">{selectedConnection.api_key_masked}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt>Default model</dt>
                        <dd className="max-w-40 truncate text-foreground">
                          {selectedConnection.model}
                        </dd>
                      </div>
                    </dl>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => setModalOpen(true)}
                    >
                      <KeyRound className="size-3.5" /> Manage connections
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      No AI connection yet. Add a provider key to generate your first game.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      onClick={() => setModalOpen(true)}
                    >
                      <KeyRound className="size-3.5" /> Add connection
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card/75">
              <CardContent className="pt-1">
                <UsageProgress summary={usage} loading={loading} />
              </CardContent>
            </Card>

            <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4">
              <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-primary uppercase">
                <ShieldCheck className="size-3.5" /> Key safety
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Keys are encrypted at rest with AES-256-GCM and bound to your account.
                They are write-only: after saving you only see the masked last 4
                characters. Test calls use a tiny 16-token prompt.
              </p>
            </div>
          </aside>
        </div>
      </div>

      <ConnectionsModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        providers={providers}
        connections={connections}
        usage={usage}
        usageLoading={loading}
        selectedConnectionId={selectedConnectionId}
        getToken={getToken}
        onConnectionsChanged={refreshConnectionsAndUsage}
        onSelectConnection={(connectionId) => setSelectedConnectionId(connectionId)}
      />
    </div>
  );
}
