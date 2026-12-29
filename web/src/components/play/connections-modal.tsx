"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  createConnection,
  deleteConnection,
  testConnection,
  type ConnectionRecord,
  type ProviderPreset,
  type UsageSummary,
} from "@/lib/arcade-api";
import { UsageProgress } from "@/components/play/usage-progress";
import { cn } from "@/lib/utils";

interface ConnectionsModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderPreset[];
  connections: ConnectionRecord[];
  usage: UsageSummary | null;
  usageLoading?: boolean;
  selectedConnectionId: string | null;
  getToken: () => Promise<string>;
  onConnectionsChanged: (options?: { selectId?: string }) => Promise<void>;
  onSelectConnection: (connectionId: string) => void;
}

function providerLabel(providers: ProviderPreset[], providerId: string): string {
  return providers.find((provider) => provider.id === providerId)?.label ?? providerId;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function statusPill(status: ConnectionRecord["status"]): {
  label: string;
  className: string;
} {
  if (status === "ok") {
    return {
      label: "Works",
      className: "border-primary/40 bg-primary/10 text-primary",
    };
  }
  if (status === "failed") {
    return {
      label: "Failed",
      className: "border-destructive/50 bg-destructive/10 text-destructive",
    };
  }
  return {
    label: "Untested",
    className: "border-border bg-muted/60 text-muted-foreground",
  };
}

export function ConnectionsModal({
  open,
  onClose,
  providers,
  connections,
  usage,
  usageLoading = false,
  selectedConnectionId,
  getToken,
  onConnectionsChanged,
  onSelectConnection,
}: ConnectionsModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [providerChoice, setProviderChoice] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [modelMode, setModelMode] = useState<"preset" | "custom">("preset");
  const [modelPreset, setModelPreset] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [accountId, setAccountId] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const selectedProvider =
    providers.find((provider) => provider.id === providerChoice) ??
    providers.find((provider) => provider.id === "openai") ??
    providers[0] ??
    null;
  const selectedProviderId = selectedProvider?.id ?? "";
  const presetModels = selectedProvider?.models ?? [];
  const usePresetPicker = presetModels.length > 0 && modelMode !== "custom";
  const chosenPresetModel = modelPreset || presetModels[0] || "";
  const effectiveModel = usePresetPicker ? chosenPresetModel : customModel.trim();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    closeButtonRef.current?.focus();

    function focusableElements(): HTMLElement[] {
      if (!dialog) return [];
      const selector = [
        "a[href]",
        "button:not([disabled])",
        "input:not([disabled])",
        "select:not([disabled])",
        "textarea:not([disabled])",
        "[tabindex]:not([tabindex='-1'])",
      ].join(",");
      return Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter(
        (element) => element.getAttribute("aria-hidden") !== "true",
      );
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableElements();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = dialog ? dialog.contains(active) : false;
      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  function handleProviderChange(nextId: string) {
    const next = providers.find((provider) => provider.id === nextId);
    setProviderChoice(nextId);
    setModelPreset(next?.models[0] ?? "");
    setModelMode(next && next.models.length > 0 ? "preset" : "custom");
    setAccountId("");
    setBaseUrl("");
    setFormError(null);
  }

  async function handleAddConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!selectedProvider) {
      setFormError("Provider list is still loading. Try again in a moment.");
      return;
    }
    const trimmedLabel = label.trim();
    const trimmedKey = apiKey.trim();
    if (!trimmedLabel) {
      setFormError("Give this connection a label so you can recognise it.");
      return;
    }
    if (!effectiveModel) {
      setFormError("Choose or type a model.");
      return;
    }
    if (trimmedKey.length < 8) {
      setFormError("API key must be at least 8 characters.");
      return;
    }
    if (selectedProvider.requires_account_id && !accountId.trim()) {
      setFormError(`${selectedProvider.label} requires an Account ID.`);
      return;
    }
    if (selectedProvider.requires_base_url && !baseUrl.trim()) {
      setFormError("A base URL is required for a custom OpenAI-compatible provider.");
      return;
    }

    setSaving(true);
    try {
      const token = await getToken();
      const created = await createConnection(token, {
        provider: selectedProvider.id,
        label: trimmedLabel,
        model: effectiveModel,
        apiKey: trimmedKey,
        ...(selectedProvider.requires_account_id ? { accountId: accountId.trim() } : {}),
        ...(selectedProvider.requires_base_url ? { baseUrl: baseUrl.trim() } : {}),
      });
      setLabel("");
      setApiKey("");
      setAccountId("");
      setBaseUrl("");
      setCustomModel("");
      setModelPreset(selectedProvider.models[0] ?? "");
      setModelMode(selectedProvider.models.length > 0 ? "preset" : "custom");
      toast.success("Connection saved", {
        description: `${created.label} · ${created.api_key_masked}`,
      });
      await onConnectionsChanged({ selectId: created.id });
    } catch (error) {
      setFormError(errorMessage(error, "Could not save the connection."));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection(connection: ConnectionRecord) {
    setTestingId(connection.id);
    try {
      const token = await getToken();
      const result = await testConnection(token, connection.id);
      if (result.ok) {
        toast.success(result.message || "Connection works.");
      } else {
        toast.error("Connection test failed", { description: result.message });
      }
      await onConnectionsChanged().catch(() => undefined);
    } catch (error) {
      toast.error(errorMessage(error, "Connection test failed."));
    } finally {
      setTestingId(null);
    }
  }

  async function handleDeleteConnection(connection: ConnectionRecord) {
    setDeletingId(connection.id);
    try {
      const token = await getToken();
      await deleteConnection(token, connection.id);
      setConfirmDeleteId(null);
      toast.success("Connection deleted");
      await onConnectionsChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Could not delete the connection."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/75 px-4 py-6 backdrop-blur-sm sm:py-10"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connections-modal-title"
        className="relative mx-auto w-full max-w-2xl rounded-3xl border-2 border-primary/50 bg-[#0d0d13] p-5 text-foreground shadow-[12px_12px_0_rgba(212,255,63,0.16)] sm:p-7"
      >
        <Button
          ref={closeButtonRef}
          type="button"
          variant="outline"
          size="icon"
          className="absolute top-4 right-4 size-9 rounded-full"
          aria-label="Close AI connections"
          onClick={onClose}
        >
          <X className="size-4" />
        </Button>

        <div className="pr-10">
          <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
            <KeyRound className="size-3.5" /> AI connections
          </p>
          <h2 id="connections-modal-title" className="mt-2 font-display text-2xl font-semibold tracking-tight">
            Bring your own AI key
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Keys are encrypted with AES-256-GCM, bound to your account and write-only after
            saving — you will only see the last 4 characters. Connection tests send a tiny
            request using the provider&apos;s model.
          </p>
        </div>

        <section className="mt-5 rounded-2xl border border-border/80 bg-card/60 p-4">
          <h3 className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            Usage progress
          </h3>
          <UsageProgress className="mt-3" summary={usage} loading={usageLoading} />
        </section>

        <section className="mt-5">
          <div className="flex items-center gap-2">
            <Plus className="size-4 text-primary" />
            <h3 className="font-display text-lg font-semibold">Add a connection</h3>
          </div>
          <form className="mt-3 space-y-4" onSubmit={(event) => void handleAddConnection(event)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="connection-provider">Provider</Label>
                <Select
                  id="connection-provider"
                  aria-label="Provider"
                  value={selectedProviderId}
                  onChange={(event) => handleProviderChange(event.target.value)}
                  disabled={providers.length === 0 || saving}
                >
                  {providers.length === 0 ? (
                    <option value="">Loading providers…</option>
                  ) : null}
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="connection-label">Label</Label>
                <Input
                  id="connection-label"
                  aria-label="Connection label"
                  placeholder="e.g. Personal OpenAI"
                  value={label}
                  maxLength={256}
                  onChange={(event) => setLabel(event.target.value)}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="connection-api-key">API key</Label>
                <Input
                  id="connection-api-key"
                  aria-label="API key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Paste the key — stored encrypted"
                  value={apiKey}
                  maxLength={512}
                  onChange={(event) => setApiKey(event.target.value)}
                  disabled={saving}
                />
                <p className="font-mono text-[10px] leading-relaxed tracking-[0.06em] text-muted-foreground uppercase">
                  Write-only · masked to •••• + last 4 after saving
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={usePresetPicker ? "connection-model" : "connection-custom-model"}>
                  Model
                </Label>
                {presetModels.length > 0 ? (
                  <>
                    <Select
                      id="connection-model"
                      aria-label="Model"
                      value={usePresetPicker ? chosenPresetModel : "__custom__"}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === "__custom__") {
                          setModelMode("custom");
                        } else {
                          setModelMode("preset");
                          setModelPreset(value);
                        }
                      }}
                      disabled={saving}
                    >
                      {presetModels.map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                      <option value="__custom__">Custom model…</option>
                    </Select>
                    {!usePresetPicker ? (
                      <Input
                        aria-label="Custom model"
                        placeholder="Type any model id"
                        value={customModel}
                        maxLength={128}
                        onChange={(event) => setCustomModel(event.target.value)}
                        disabled={saving}
                        className="mt-2"
                      />
                    ) : null}
                  </>
                ) : (
                  <Input
                    id="connection-custom-model"
                    aria-label="Model"
                    placeholder="Type the model id"
                    value={customModel}
                    maxLength={128}
                    onChange={(event) => setCustomModel(event.target.value)}
                    disabled={saving}
                  />
                )}
              </div>

              {selectedProvider?.requires_account_id ? (
                <div className="space-y-1.5">
                  <Label htmlFor="connection-account-id">Account ID</Label>
                  <Input
                    id="connection-account-id"
                    aria-label="Account ID"
                    placeholder="Cloudflare Account ID"
                    value={accountId}
                    maxLength={256}
                    onChange={(event) => setAccountId(event.target.value)}
                    disabled={saving}
                  />
                </div>
              ) : null}

              {selectedProvider?.requires_base_url ? (
                <div className="space-y-1.5">
                  <Label htmlFor="connection-base-url">Base URL</Label>
                  <Input
                    id="connection-base-url"
                    aria-label="Base URL"
                    placeholder="https://example.com/v1"
                    value={baseUrl}
                    maxLength={512}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    disabled={saving}
                  />
                </div>
              ) : null}
            </div>

            {formError ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
              >
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                {formError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving || !selectedProvider}>
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ShieldCheck className="size-4" />
                )}
                {saving ? "Saving…" : "Save connection"}
              </Button>
              <span className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                Never logged or returned in full
              </span>
            </div>
          </form>
        </section>

        <section className="mt-6 border-t border-border/70 pt-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-semibold">
              Saved connections{" "}
              <span className="font-mono text-xs text-muted-foreground">
                ({connections.length})
              </span>
            </h3>
          </div>

          {connections.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-border bg-background/40 p-4 text-sm text-muted-foreground">
              No connections yet. Add one above to start generating games.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {connections.map((connection) => {
                const pill = statusPill(connection.status);
                const isTesting = testingId === connection.id;
                const isDeleting = deletingId === connection.id;
                const confirming = confirmDeleteId === connection.id;
                const isSelected = selectedConnectionId === connection.id;
                return (
                  <li
                    key={connection.id}
                    aria-label={`Connection ${connection.label}`}
                    className={cn(
                      "rounded-2xl border bg-card/70 p-4",
                      isSelected ? "border-primary/50" : "border-border/80",
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium">{connection.label}</p>
                          <span className="rounded-full border border-border/80 px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                            {providerLabel(providers, connection.provider)}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                              pill.className,
                            )}
                          >
                            {connection.status === "ok" ? (
                              <CheckCircle2 className="size-3" />
                            ) : null}
                            {pill.label}
                          </span>
                          {isSelected ? (
                            <span className="font-mono text-[9px] tracking-[0.10em] text-primary uppercase">
                              Selected
                            </span>
                          ) : null}
                        </div>
                        <dl className="mt-3 grid gap-x-6 gap-y-1.5 font-mono text-[11px] text-muted-foreground sm:grid-cols-2">
                          <div className="flex gap-1.5">
                            <dt>Key:</dt>
                            <dd className="text-foreground">{connection.api_key_masked}</dd>
                          </div>
                          <div className="flex min-w-0 gap-1.5">
                            <dt>Model:</dt>
                            <dd className="truncate text-foreground">{connection.model}</dd>
                          </div>
                        </dl>
                        {connection.status === "failed" && connection.last_test_error ? (
                          <p className="mt-2 text-xs leading-relaxed text-destructive">
                            {connection.last_test_error}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isSelected ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Use ${connection.label}`}
                            onClick={() => {
                              onSelectConnection(connection.id);
                              onClose();
                            }}
                            disabled={isDeleting}
                          >
                            Use
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          aria-label={`Test ${connection.label}`}
                          onClick={() => void handleTestConnection(connection)}
                          disabled={isTesting || isDeleting}
                        >
                          {isTesting ? <Loader2 className="size-3.5 animate-spin" /> : null}
                          {isTesting ? "Testing…" : "Test"}
                        </Button>
                        {confirming ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              aria-label={`Confirm delete ${connection.label}`}
                              onClick={() => void handleDeleteConnection(connection)}
                              disabled={isDeleting}
                            >
                              {isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : null}
                              {isDeleting ? "Deleting…" : "Confirm delete"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeleting}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${connection.label}`}
                            onClick={() => setConfirmDeleteId(connection.id)}
                            disabled={isDeleting}
                          >
                            <Trash2 className="size-3.5" /> Delete
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
