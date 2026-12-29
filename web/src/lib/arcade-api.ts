import type { GameSpec, GameTemplate } from "@/game/spec";

export const ARCADE_API_BASE = "/api/arcade";

export class ArcadeApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly blocked: string[];
  readonly errors: string[];

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string | null;
      blocked?: string[];
      errors?: string[];
    } = {},
  ) {
    super(message);
    this.name = "ArcadeApiError";
    this.status = options.status ?? 0;
    this.code = options.code ?? null;
    this.blocked = options.blocked ?? [];
    this.errors = options.errors ?? [];
  }
}

export type ProviderFamily = "openai_compat" | "gemini" | "anthropic" | "command_code";

export interface ProviderPreset {
  id: string;
  label: string;
  family: ProviderFamily;
  requires_account_id: boolean;
  requires_base_url: boolean;
  json_mode: boolean;
  models: string[];
}

export type ConnectionStatus = "untested" | "ok" | "failed";

export interface ConnectionRecord {
  id: string;
  provider: string;
  label: string;
  model: string;
  account_id: string | null;
  base_url: string | null;
  api_key_masked: string;
  key_last4: string;
  status: ConnectionStatus;
  last_tested_at: string | null;
  last_test_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  status: "ok" | "failed";
  provider: string;
  model: string;
  latency_ms: number;
  error_code: string | null;
  message: string;
  tested_at: string;
}

export interface CreateConnectionInput {
  provider: string;
  label: string;
  model: string;
  apiKey: string;
  accountId?: string | null;
  baseUrl?: string | null;
}

export interface UpdateConnectionInput {
  label?: string;
  model?: string;
  apiKey?: string;
  accountId?: string | null;
  baseUrl?: string | null;
}

export type GameRecordStatus = "draft" | "unlisted" | "published" | "removed";
export type Derivation = "tweak" | "remix";

export interface PublicGameRecord {
  slug: string;
  title: string;
  tagline: string;
  template: GameTemplate;
  spec: GameSpec;
  creator_name: string;
  plays: number;
  likes: number;
  parent_slug: string | null;
  derivation: Derivation | null;
  published_at: string | null;
  created_at: string;
}

export interface GameRecord extends PublicGameRecord {
  id: string;
  status: GameRecordStatus;
  prompt: string;
  parent_game_id: string | null;
  share_path: string;
  updated_at: string;
}

export interface GameListResponse {
  items: GameRecord[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface PlayCountResponse {
  slug: string;
  plays: number;
}

export interface LikeToggleResponse {
  slug: string;
  liked: boolean;
  likes: number;
}

export interface GenerateGameInput {
  connectionId: string;
  prompt: string;
  templateHint?: GameTemplate | null;
  model?: string | null;
}

export type UsageMetric = "monthly_tokens" | "daily_generations" | "monthly_generations";

export interface UsageLimits {
  monthly_token_limit: number | null;
  daily_generation_limit: number | null;
  monthly_generation_limit: number | null;
  alert_threshold: number;
  updated_at: string | null;
}

export interface UsageCounts {
  daily_generations: number;
  monthly_generations: number;
  monthly_input_tokens: number;
  monthly_output_tokens: number;
  monthly_tokens: number;
}

export interface UsageRatios {
  monthly_tokens: number | null;
  daily_generations: number | null;
  monthly_generations: number | null;
}

export interface UsageAlert {
  id: string;
  metric: UsageMetric;
  period: string;
  threshold: number;
  triggered_at: string;
  acknowledged_at: string | null;
}

export interface UsageSummary {
  as_of: string;
  day_start: string;
  month_start: string;
  timezone: "UTC";
  usage: UsageCounts;
  limits: UsageLimits;
  ratios: UsageRatios;
  alerting: UsageMetric[];
  blocked: UsageMetric[];
  status: "ok" | "alert" | "blocked";
  alerts: UsageAlert[];
}

export interface UsageLimitsInput {
  monthly_token_limit: number | null;
  daily_generation_limit: number | null;
  monthly_generation_limit: number | null;
  alert_threshold: number;
}

export interface UsageEvent {
  id: string;
  connection_id: string | null;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated: boolean;
  latency_ms: number;
  status: "pending" | "ok" | "error";
  created_at: string;
}

export interface UsageEventListResponse {
  items: UsageEvent[];
  total: number;
  limit: number;
  offset: number;
}

export interface MyGamesQuery {
  page?: number;
  pageSize?: number;
  status?: GameRecordStatus;
}

export type GallerySort = "newest" | "top" | "plays";

export interface GalleryQuery {
  template?: GameTemplate | null;
  q?: string | null;
  sort?: GallerySort;
  page?: number;
  pageSize?: number;
}

export interface GalleryResponse {
  items: PublicGameRecord[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
  template: GameTemplate | null;
  sort: GallerySort;
  q: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  game: PublicGameRecord;
}

export interface LeaderboardResponse {
  items: LeaderboardEntry[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface DailyEntry {
  rank: number;
  votes: number;
  submitted_at: string;
  game: PublicGameRecord;
}

export interface DailyThemeResponse {
  date: string;
  theme: string;
  description: string;
  active: boolean;
  voting_open: boolean;
  entries: DailyEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface DailySubmissionResponse {
  theme_date: string;
  theme: string;
  game_id: string;
  created_at: string;
}

export interface SlugVoteToggleResponse {
  theme_date: string;
  slug: string;
  voted: boolean;
  votes: number;
}

interface RequestOptions {
  token?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
}

function detailMessage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

interface ErrorInfo {
  message: string;
  code?: string;
  blocked?: string[];
  errors?: string[];
}

function validationMessages(detail: unknown[]): string[] {
  const messages: string[] = [];
  for (const item of detail) {
    if (typeof item === "string") {
      const message = detailMessage(item);
      if (message) messages.push(message);
      continue;
    }
    if (item && typeof item === "object") {
      const msg = (item as { msg?: unknown }).msg;
      const message = detailMessage(msg);
      if (message) messages.push(message.replace(/^Value error,\s*/i, ""));
    }
  }
  return messages;
}

function extractErrorInfo(payload: unknown): ErrorInfo {
  if (!payload || typeof payload !== "object") {
    return { message: "Request failed. Please try again." };
  }
  const detail = (payload as { detail?: unknown }).detail;
  if (typeof detail === "string") {
    return { message: detail };
  }
  if (Array.isArray(detail)) {
    const messages = validationMessages(detail);
    return {
      message: messages[0] ?? "Please check the form and try again.",
      errors: messages.slice(0, 8),
    };
  }
  if (detail && typeof detail === "object") {
    const record = detail as Record<string, unknown>;
    const message =
      detailMessage(record.message) ??
      detailMessage(record.error) ??
      "Request failed. Please try again.";
    const code = typeof record.code === "string" ? record.code : undefined;
    const blocked = Array.isArray(record.blocked)
      ? record.blocked.filter((item): item is string => typeof item === "string")
      : [];
    const errors = Array.isArray(record.errors)
      ? validationMessages(record.errors)
      : [];
    return { message, code, blocked, errors };
  }
  return { message: "Request failed. Please try again." };
}

export async function arcadeRequest<T>(
  path: string,
  options: RequestOptions,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
    signal: options.signal,
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${ARCADE_API_BASE}${path}`, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ArcadeApiError(
      "Could not reach the arcade API. Check your connection and try again.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = { detail: text.slice(0, 300) };
    }
  }

  if (!response.ok) {
    const info = extractErrorInfo(payload);
    let message = info.message;
    if (response.status === 401) {
      message = "Your session expired. Refresh the page and sign in again.";
    }
    throw new ArcadeApiError(message, {
      status: response.status,
      code: info.code ?? null,
      blocked: info.blocked,
      errors: info.errors,
    });
  }

  return payload as T;
}

export function listProviders(token: string, signal?: AbortSignal): Promise<ProviderPreset[]> {
  return arcadeRequest<ProviderPreset[]>("/providers", { token, signal });
}

export function listConnections(token: string, signal?: AbortSignal): Promise<ConnectionRecord[]> {
  return arcadeRequest<ConnectionRecord[]>("/connections", { token, signal });
}

export function createConnection(
  token: string,
  input: CreateConnectionInput,
  signal?: AbortSignal,
): Promise<ConnectionRecord> {
  const body: Record<string, unknown> = {
    provider: input.provider,
    label: input.label,
    model: input.model,
    api_key: input.apiKey,
  };
  if (input.accountId !== undefined) body.account_id = input.accountId;
  if (input.baseUrl !== undefined) body.base_url = input.baseUrl;
  return arcadeRequest<ConnectionRecord>("/connections", {
    token,
    method: "POST",
    body,
    signal,
  });
}

export function updateConnection(
  token: string,
  connectionId: string,
  patch: UpdateConnectionInput,
  signal?: AbortSignal,
): Promise<ConnectionRecord> {
  const body: Record<string, unknown> = {};
  if (patch.label !== undefined) body.label = patch.label;
  if (patch.model !== undefined) body.model = patch.model;
  if (patch.apiKey !== undefined) body.api_key = patch.apiKey;
  if ("accountId" in patch) body.account_id = patch.accountId ?? null;
  if ("baseUrl" in patch) body.base_url = patch.baseUrl ?? null;
  return arcadeRequest<ConnectionRecord>(
    `/connections/${encodeURIComponent(connectionId)}`,
    { token, method: "PATCH", body, signal },
  );
}

export function deleteConnection(
  token: string,
  connectionId: string,
  signal?: AbortSignal,
): Promise<void> {
  return arcadeRequest<void>(`/connections/${encodeURIComponent(connectionId)}`, {
    token,
    method: "DELETE",
    signal,
  });
}

export function testConnection(
  token: string,
  connectionId: string,
  signal?: AbortSignal,
): Promise<ConnectionTestResult> {
  return arcadeRequest<ConnectionTestResult>(
    `/connections/${encodeURIComponent(connectionId)}/test`,
    { token, method: "POST", signal },
  );
}

export function generateGame(
  token: string,
  input: GenerateGameInput,
  signal?: AbortSignal,
): Promise<GameRecord> {
  const body: Record<string, unknown> = {
    connection_id: input.connectionId,
    prompt: input.prompt,
  };
  if (input.templateHint) body.template_hint = input.templateHint;
  if (input.model) body.model = input.model;
  return arcadeRequest<GameRecord>("/games/generate", {
    token,
    method: "POST",
    body,
    signal,
  });
}

export function getUsageSummary(
  token: string,
  signal?: AbortSignal,
): Promise<UsageSummary> {
  return arcadeRequest<UsageSummary>("/usage/summary", { token, signal });
}

function buildQuery(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

function gamePath(id: string): string {
  return `/games/${encodeURIComponent(id)}`;
}

export function getPublicGame(
  slug: string,
  signal?: AbortSignal,
): Promise<PublicGameRecord> {
  return arcadeRequest<PublicGameRecord>(
    `/share/games/${encodeURIComponent(slug)}`,
    { signal },
  );
}

export function recordGamePlay(
  slug: string,
  signal?: AbortSignal,
): Promise<PlayCountResponse> {
  return arcadeRequest<PlayCountResponse>(
    `/share/games/${encodeURIComponent(slug)}/play`,
    { method: "POST", signal },
  );
}

export function toggleGameLike(
  token: string,
  slug: string,
  signal?: AbortSignal,
): Promise<LikeToggleResponse> {
  return arcadeRequest<LikeToggleResponse>(
    `/share/games/${encodeURIComponent(slug)}/like`,
    { token, method: "POST", signal },
  );
}

export function remixGame(
  token: string,
  slug: string,
  signal?: AbortSignal,
): Promise<GameRecord> {
  return arcadeRequest<GameRecord>(
    `/share/games/${encodeURIComponent(slug)}/remix`,
    { token, method: "POST", signal },
  );
}

export function listMyGames(
  token: string,
  query: MyGamesQuery = {},
  signal?: AbortSignal,
): Promise<GameListResponse> {
  const suffix = buildQuery({
    page: query.page ?? 1,
    page_size: query.pageSize ?? 12,
    status: query.status,
  });
  return arcadeRequest<GameListResponse>(`/games${suffix}`, { token, signal });
}

export function publishGame(
  token: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<GameRecord> {
  return arcadeRequest<GameRecord>(`${gamePath(gameId)}/publish`, {
    token,
    method: "POST",
    signal,
  });
}

export function unpublishGame(
  token: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<GameRecord> {
  return arcadeRequest<GameRecord>(`${gamePath(gameId)}/unpublish`, {
    token,
    method: "POST",
    signal,
  });
}

export function deleteGame(
  token: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<void> {
  return arcadeRequest<void>(gamePath(gameId), {
    token,
    method: "DELETE",
    signal,
  });
}

export function putUsageLimits(
  token: string,
  input: UsageLimitsInput,
  signal?: AbortSignal,
): Promise<UsageLimits> {
  return arcadeRequest<UsageLimits>("/usage/limits", {
    token,
    method: "PUT",
    body: input,
    signal,
  });
}

export function deleteUsageLimits(
  token: string,
  signal?: AbortSignal,
): Promise<void> {
  return arcadeRequest<void>("/usage/limits", {
    token,
    method: "DELETE",
    signal,
  });
}

export function listUsageEvents(
  token: string,
  query: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<UsageEventListResponse> {
  const suffix = buildQuery({
    limit: query.limit ?? 20,
    offset: query.offset ?? 0,
  });
  return arcadeRequest<UsageEventListResponse>(`/usage/events${suffix}`, {
    token,
    signal,
  });
}

export function listUsageAlerts(
  token: string,
  query: { limit?: number; unacknowledgedOnly?: boolean } = {},
  signal?: AbortSignal,
): Promise<UsageAlert[]> {
  const suffix = buildQuery({
    limit: query.limit ?? 20,
    unacknowledged_only: query.unacknowledgedOnly ? "true" : undefined,
  });
  return arcadeRequest<UsageAlert[]>(`/usage/alerts${suffix}`, { token, signal });
}

export function acknowledgeUsageAlert(
  token: string,
  alertId: string,
  signal?: AbortSignal,
): Promise<UsageAlert> {
  return arcadeRequest<UsageAlert>(
    `/usage/alerts/${encodeURIComponent(alertId)}/acknowledge`,
    { token, method: "POST", signal },
  );
}

export function getDaily(
  date?: string,
  query: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<DailyThemeResponse> {
  const path = date ? `/daily/${encodeURIComponent(date)}` : "/daily";
  const suffix = buildQuery({ limit: query.limit, offset: query.offset });
  return arcadeRequest<DailyThemeResponse>(`${path}${suffix}`, { signal });
}

export function getGallery(
  query: GalleryQuery = {},
  signal?: AbortSignal,
): Promise<GalleryResponse> {
  const suffix = buildQuery({
    page: query.page,
    page_size: query.pageSize,
    template: query.template,
    sort: query.sort,
    q: query.q,
  });
  return arcadeRequest<GalleryResponse>(`/gallery${suffix}`, { signal });
}

export function getLeaderboard(
  query: { page?: number; pageSize?: number } = {},
  signal?: AbortSignal,
): Promise<LeaderboardResponse> {
  const suffix = buildQuery({ page: query.page, page_size: query.pageSize });
  return arcadeRequest<LeaderboardResponse>(`/leaderboard${suffix}`, { signal });
}

export function submitDailyGame(
  token: string,
  date: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<DailySubmissionResponse> {
  return arcadeRequest<DailySubmissionResponse>(
    `/daily/${encodeURIComponent(date)}/submit`,
    { token, method: "POST", body: { game_id: gameId }, signal },
  );
}

export function toggleDailyVoteBySlug(
  token: string,
  date: string,
  slug: string,
  signal?: AbortSignal,
): Promise<SlugVoteToggleResponse> {
  return arcadeRequest<SlugVoteToggleResponse>(
    `/daily/${encodeURIComponent(date)}/games/by-slug/${encodeURIComponent(slug)}/vote`,
    { token, method: "POST", signal },
  );
}
