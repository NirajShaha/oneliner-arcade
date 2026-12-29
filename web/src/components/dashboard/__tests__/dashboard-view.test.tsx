import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { DEMO_CATCHER_SPEC } from "@/game/demo-specs";
import type {
  GameListResponse,
  GameRecord,
  GameRecordStatus,
  UsageAlert,
  UsageEvent,
  UsageLimits,
  UsageSummary,
} from "@/lib/arcade-api";
import { jsonResponse, mockFetch, type RecordedRequest } from "@/test/mock-fetch";
import { DashboardView, limitsToForm, parseLimitForm } from "../dashboard-view";

const originalRaf = window.requestAnimationFrame;
const originalCancelRaf = window.cancelAnimationFrame;
const getToken = async (): Promise<string> => "dash-jwt";
let restoreFetch: (() => void) | null = null;

const BASE_LIMITS: UsageLimits = {
  monthly_token_limit: 10000,
  daily_generation_limit: 10,
  monthly_generation_limit: 100,
  alert_threshold: 0.8,
  updated_at: null,
};

function makeSummary(overrides: Partial<UsageSummary> = {}): UsageSummary {
  return {
    as_of: "2026-12-29T12:00:00Z",
    day_start: "2026-12-29T00:00:00Z",
    month_start: "2026-12-01T00:00:00Z",
    timezone: "UTC",
    usage: {
      daily_generations: 2,
      monthly_generations: 4,
      monthly_input_tokens: 5000,
      monthly_output_tokens: 1500,
      monthly_tokens: 6500,
    },
    limits: { ...BASE_LIMITS },
    ratios: {
      monthly_tokens: 0.65,
      daily_generations: 0.2,
      monthly_generations: 0.04,
    },
    alerting: [],
    blocked: [],
    status: "ok",
    alerts: [],
    ...overrides,
  };
}

function makeGame(
  id: string,
  title: string,
  status: GameRecordStatus,
  overrides: Partial<GameRecord> = {},
): GameRecord {
  return {
    id,
    slug: `${title.toLowerCase().replace(/\s+/g, "-")}-${id}`,
    status,
    title,
    tagline: `${title} tagline`,
    template: "catcher",
    prompt: "A cat catches falling samosas in a basket",
    spec: DEMO_CATCHER_SPEC,
    creator_name: "Asha",
    plays: 3,
    likes: 1,
    parent_game_id: null,
    parent_slug: null,
    derivation: null,
    share_path: `/g/${title.toLowerCase().replace(/\s+/g, "-")}-${id}`,
    created_at: "2026-12-29T09:00:00Z",
    updated_at: "2026-12-29T09:00:00Z",
    published_at: status === "published" ? "2026-12-29T10:00:00Z" : null,
    ...overrides,
  };
}

function makeAlert(overrides: Partial<UsageAlert> = {}): UsageAlert {
  return {
    id: "alert-1",
    metric: "monthly_tokens",
    period: "2026-12",
    threshold: 0.8,
    triggered_at: "2026-12-29T11:00:00Z",
    acknowledged_at: null,
    ...overrides,
  };
}

const EVENTS: UsageEvent[] = [
  {
    id: "event-1",
    connection_id: "conn-1",
    provider: "openai",
    model: "gpt-5.4",
    input_tokens: 2000,
    output_tokens: 500,
    total_tokens: 2500,
    estimated: false,
    latency_ms: 420,
    status: "ok",
    created_at: "2026-12-29T11:30:00Z",
  },
  {
    id: "event-2",
    connection_id: "conn-1",
    provider: "openai",
    model: "gpt-5.4",
    input_tokens: 0,
    output_tokens: 0,
    total_tokens: 0,
    estimated: true,
    latency_ms: 900,
    status: "error",
    created_at: "2026-12-29T10:30:00Z",
  },
];

function listResponse(
  items: GameRecord[],
  { page = 1, pageSize = 6, total = items.length }: { page?: number; pageSize?: number; total?: number } = {},
): GameListResponse {
  return {
    items,
    total,
    page,
    page_size: pageSize,
    pages: total > 0 ? Math.ceil(total / pageSize) : 0,
  };
}

function gameQuery(request: RecordedRequest): { page: number; status: string | null } {
  const url = new URL(request.url, "http://localhost");
  return {
    page: Number(url.searchParams.get("page") ?? "1"),
    status: url.searchParams.get("status"),
  };
}

beforeEach(() => {
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => undefined;
});

afterEach(() => {
  cleanup();
  restoreFetch?.();
  restoreFetch = null;
  window.requestAnimationFrame = originalRaf;
  window.cancelAnimationFrame = originalCancelRaf;
});

describe("usage limit form helpers", () => {
  test("limitsToForm and parseLimitForm handle values and validation", () => {
    expect(limitsToForm(BASE_LIMITS)).toEqual({
      monthlyTokens: "10000",
      dailyGenerations: "10",
      monthlyGenerations: "100",
      alertPercent: "80",
    });
    expect(
      limitsToForm({
        ...BASE_LIMITS,
        monthly_token_limit: null,
        alert_threshold: 0.625,
      }),
    ).toMatchObject({ monthlyTokens: "", alertPercent: "62.5" });

    expect(
      parseLimitForm({
        monthlyTokens: "5000",
        dailyGenerations: "2",
        monthlyGenerations: "",
        alertPercent: "60",
      }),
    ).toEqual({
      ok: true,
      value: {
        monthly_token_limit: 5000,
        daily_generation_limit: 2,
        monthly_generation_limit: null,
        alert_threshold: 0.6,
      },
    });
    expect(
      parseLimitForm({
        monthlyTokens: "0",
        dailyGenerations: "",
        monthlyGenerations: "",
        alertPercent: "80",
      }),
    ).toEqual({ ok: false, error: expect.stringContaining("Monthly token limit") });
    expect(
      parseLimitForm({
        monthlyTokens: "",
        dailyGenerations: "2.5",
        monthlyGenerations: "",
        alertPercent: "80",
      }),
    ).toEqual({ ok: false, error: expect.stringContaining("whole number") });
    expect(
      parseLimitForm({
        monthlyTokens: "",
        dailyGenerations: "",
        monthlyGenerations: "",
        alertPercent: "4",
      }),
    ).toEqual({ ok: false, error: "Alert threshold must be between 5% and 100%." });
  });
});

describe("DashboardView loading and listings", () => {
  test("loads usage, limits, alerts, events and games; paginates", async () => {
    const draft = makeGame("draft-1", "Draft Game", "draft");
    const published = makeGame("pub-1", "Published Game", "published", { plays: 9, likes: 4 });
    const mock = mockFetch((request) => {
      if (request.url === "/api/arcade/usage/summary") {
        return jsonResponse(
          makeSummary({
            status: "alert",
            alerting: ["monthly_tokens"],
            usage: {
              daily_generations: 2,
              monthly_generations: 4,
              monthly_input_tokens: 7000,
              monthly_output_tokens: 1500,
              monthly_tokens: 8500,
            },
            ratios: {
              monthly_tokens: 0.85,
              daily_generations: 0.2,
              monthly_generations: 0.04,
            },
          }),
        );
      }
      if (request.url === "/api/arcade/usage/alerts?limit=10&unacknowledged_only=true") {
        return jsonResponse([makeAlert()]);
      }
      if (request.url === "/api/arcade/usage/events?limit=5&offset=0") {
        return jsonResponse({ items: EVENTS, total: 2, limit: 5, offset: 0 });
      }
      if (request.url.startsWith("/api/arcade/games")) {
        const query = gameQuery(request);
        if (query.page === 2) {
          return jsonResponse(
            listResponse([makeGame("p2", "Second Page Game", "draft")], {
              page: 2,
              total: 7,
            }),
          );
        }
        return jsonResponse(listResponse([draft, published], { page: 1, total: 7 }));
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    restoreFetch = mock.restore;

    render(<DashboardView userName="Asha Patel" getToken={getToken} />);
    await screen.findByText("Draft Game");
    expect(screen.getByText("Welcome back, Asha.")).toBeTruthy();
    expect(screen.getByText("Near limit")).toBeTruthy();
    expect(screen.getAllByRole("progressbar")).toHaveLength(3);
    expect(screen.getByLabelText("Alert Monthly tokens")).toBeTruthy();
    expect(screen.getByText(/Crossed 80%/)).toBeTruthy();
    expect(screen.getByText(/2,500 tokens/)).toBeTruthy();
    expect(screen.getAllByText(/openai · gpt-5.4/)).toHaveLength(2);
    expect(screen.getByLabelText("Game Published Game")).toBeTruthy();
    expect(screen.getByLabelText("Publish Draft Game")).toBeTruthy();
    expect(screen.getByText("Page 1 of 2 · 7 games")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Previous" }).hasAttribute("disabled"),
    ).toBe(true);

    // Limit inputs are populated from the server summary.
    expect((screen.getByLabelText("Monthly token limit") as HTMLInputElement).value).toBe(
      "10000",
    );
    expect((screen.getByLabelText("Alert threshold (%)") as HTMLInputElement).value).toBe(
      "80",
    );

    const apis = mock.requests.filter((request) => request.url.startsWith("/api/arcade"));
    for (const request of apis) {
      expect(request.headers.get("Authorization")).toBe("Bearer dash-jwt");
    }

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Second Page Game");
    expect(screen.getByText("Page 2 of 2 · 7 games")).toBeTruthy();
    expect(screen.queryByText("Draft Game")).toBeNull();
    const page2 = mock.requests.filter((request) => request.url.startsWith("/api/arcade/games")).at(-1);
    expect(page2?.url).toBe("/api/arcade/games?page=2&page_size=6");
  });

  test("filters games by status and shows the empty state", async () => {
    const draft = makeGame("draft-1", "Draft Game", "draft");
    const mock = mockFetch((request) => {
      if (request.url === "/api/arcade/usage/summary") return jsonResponse(makeSummary());
      if (request.url.startsWith("/api/arcade/usage/alerts")) return jsonResponse([]);
      if (request.url.startsWith("/api/arcade/usage/events")) {
        return jsonResponse({ items: [], total: 0, limit: 5, offset: 0 });
      }
      if (request.url.startsWith("/api/arcade/games")) {
        const status = gameQuery(request).status;
        if (status === "published") return jsonResponse(listResponse([]));
        return jsonResponse(listResponse([draft]));
      }
      return jsonResponse({}, 404);
    });
    restoreFetch = mock.restore;

    render(<DashboardView userName="Asha" getToken={getToken} />);
    await screen.findByText("Draft Game");
    fireEvent.change(screen.getByLabelText("Game status filter"), {
      target: { value: "published" },
    });
    await screen.findByText("No games match this filter.");
    const filtered = mock.requests.filter((request) => request.url.startsWith("/api/arcade/games")).at(-1);
    expect(filtered?.url).toBe("/api/arcade/games?page=1&page_size=6&status=published");
    expect(screen.queryByText("Draft Game")).toBeNull();
    expect(screen.getByText("No unacknowledged alerts.")).toBeTruthy();
    expect(screen.getByText("No generation events yet.")).toBeTruthy();
  });

  test("shows a load error and recovers with Retry", async () => {
    let fail = true;
    const mock = mockFetch((request) => {
      if (fail) throw new TypeError("offline");
      if (request.url === "/api/arcade/usage/summary") return jsonResponse(makeSummary());
      if (request.url.startsWith("/api/arcade/usage/alerts")) return jsonResponse([]);
      if (request.url.startsWith("/api/arcade/usage/events")) {
        return jsonResponse({ items: [], total: 0, limit: 5, offset: 0 });
      }
      return jsonResponse(listResponse([]));
    });
    restoreFetch = mock.restore;

    render(<DashboardView userName="Asha" getToken={getToken} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not reach the arcade API");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("No games yet.");
    expect(screen.queryByText("Could not reach the arcade API")).toBeNull();
  });
});

describe("DashboardView games management", () => {
  test("preview, publish, unpublish and two-step delete refresh state", async () => {
    let games: GameRecord[] = [
      makeGame("draft-1", "Draft Game", "draft"),
      makeGame("pub-1", "Published Game", "published"),
      makeGame("gone-1", "Delete Me", "draft"),
    ];
    const mock = mockFetch((request) => {
      if (request.url === "/api/arcade/usage/summary") return jsonResponse(makeSummary());
      if (request.url.startsWith("/api/arcade/usage/alerts")) return jsonResponse([]);
      if (request.url.startsWith("/api/arcade/usage/events")) {
        return jsonResponse({ items: [], total: 0, limit: 5, offset: 0 });
      }
      if (request.url.startsWith("/api/arcade/games") && request.method === "GET") {
        return jsonResponse(listResponse(games));
      }
      const publishMatch = /^\/api\/arcade\/games\/([^/]+)\/publish$/.exec(request.url);
      if (publishMatch) {
        const id = decodeURIComponent(publishMatch[1]!);
        games = games.map((game) =>
          game.id === id
            ? {
                ...game,
                status: "published",
                published_at: "2026-12-29T12:00:00Z",
                share_path: `/g/${game.slug}`,
              }
            : game,
        );
        return jsonResponse(games.find((game) => game.id === id));
      }
      const unpublishMatch = /^\/api\/arcade\/games\/([^/]+)\/unpublish$/.exec(request.url);
      if (unpublishMatch) {
        const id = decodeURIComponent(unpublishMatch[1]!);
        games = games.map((game) =>
          game.id === id ? { ...game, status: "unlisted", published_at: null } : game,
        );
        return jsonResponse(games.find((game) => game.id === id));
      }
      const deleteMatch = /^\/api\/arcade\/games\/([^/]+)$/.exec(request.url);
      if (deleteMatch && request.method === "DELETE") {
        const id = decodeURIComponent(deleteMatch[1]!);
        games = games.filter((game) => game.id !== id);
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    restoreFetch = mock.restore;

    render(<DashboardView userName="Asha" getToken={getToken} />);
    await screen.findByText("Draft Game");
    expect(screen.getByLabelText("Game Delete Me")).toBeTruthy();

    // Preview plays the saved spec in GamePlayer.
    fireEvent.click(screen.getByLabelText("Preview Draft Game"));
    expect(screen.getByLabelText("Close game preview")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByLabelText("Pause game")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close game preview"));
    expect(screen.queryByLabelText("Close game preview")).toBeNull();

    // Publish a draft -> card updates after refresh.
    fireEvent.click(screen.getByLabelText("Publish Draft Game"));
    await waitFor(() => {
      const card = screen.getByLabelText("Game Draft Game");
      expect(within(card).getByText("Published")).toBeTruthy();
      expect(within(card).getByText("Share page")).toBeTruthy();
    });
    const publishCall = mock.requests.find((request) =>
      request.url.endsWith("/games/draft-1/publish"),
    );
    expect(publishCall?.method).toBe("POST");
    expect(publishCall?.headers.get("Authorization")).toBe("Bearer dash-jwt");

    // Unpublish a published game.
    fireEvent.click(screen.getByLabelText("Unpublish Published Game"));
    await waitFor(() => {
      const card = screen.getByLabelText("Game Published Game");
      expect(within(card).getByText("Unlisted")).toBeTruthy();
      expect(within(card).getByText("Publish")).toBeTruthy();
    });
    expect(
      mock.requests.some((request) => request.url.endsWith("/games/pub-1/unpublish")),
    ).toBe(true);

    // Delete uses a confirm step, and Cancel backs out safely.
    fireEvent.click(screen.getByLabelText("Delete Delete Me"));
    expect(screen.getByLabelText("Confirm delete Delete Me")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Confirm delete Delete Me")).toBeNull();
    fireEvent.click(screen.getByLabelText("Delete Delete Me"));
    fireEvent.click(screen.getByLabelText("Confirm delete Delete Me"));
    await waitFor(() => {
      expect(screen.queryByLabelText("Game Delete Me")).toBeNull();
    });
    expect(
      mock.requests.some(
        (request) =>
          request.method === "DELETE" && request.url === "/api/arcade/games/gone-1",
      ),
    ).toBe(true);
  });
});

describe("DashboardView limits and alerts", () => {
  test("validates, saves and clears limits, then acknowledges an alert", async () => {
    let summary = makeSummary({
      limits: {
        monthly_token_limit: null,
        daily_generation_limit: null,
        monthly_generation_limit: null,
        alert_threshold: 0.8,
        updated_at: null,
      },
      ratios: { monthly_tokens: null, daily_generations: null, monthly_generations: null },
      usage: {
        daily_generations: 1,
        monthly_generations: 1,
        monthly_input_tokens: 2000,
        monthly_output_tokens: 700,
        monthly_tokens: 2700,
      },
    });
    let alerts: UsageAlert[] = [makeAlert()];
    const mock = mockFetch((request) => {
      if (request.url === "/api/arcade/usage/summary") return jsonResponse(summary);
      if (request.url.startsWith("/api/arcade/usage/alerts") && request.method === "GET") {
        return jsonResponse(alerts);
      }
      if (request.url.startsWith("/api/arcade/usage/alerts") && request.method === "POST") {
        const id = request.url.split("/").at(-2);
        const found = alerts.find((alert) => alert.id === id) ?? alerts[0]!;
        alerts = alerts.filter((alert) => alert.id !== found.id);
        return jsonResponse({ ...found, acknowledged_at: "2026-12-29T12:30:00Z" });
      }
      if (request.url.startsWith("/api/arcade/usage/events")) {
        return jsonResponse({ items: [], total: 0, limit: 5, offset: 0 });
      }
      if (request.url === "/api/arcade/usage/limits" && request.method === "PUT") {
        const body = request.body as UsageLimits;
        summary = {
          ...summary,
          status: "alert",
          alerting: ["monthly_tokens"],
          limits: { ...body, updated_at: "2026-12-29T12:10:00Z" },
          ratios: {
            monthly_tokens: 2700 / 5000,
            daily_generations: 0.5,
            monthly_generations: 0.02,
          },
        };
        alerts = [makeAlert({ threshold: body.alert_threshold })];
        return jsonResponse(summary.limits);
      }
      if (request.url === "/api/arcade/usage/limits" && request.method === "DELETE") {
        summary = {
          ...summary,
          status: "ok",
          alerting: [],
          limits: {
            monthly_token_limit: null,
            daily_generation_limit: null,
            monthly_generation_limit: null,
            alert_threshold: 0.8,
            updated_at: null,
          },
          ratios: {
            monthly_tokens: null,
            daily_generations: null,
            monthly_generations: null,
          },
        };
        return new Response(null, { status: 204 });
      }
      return jsonResponse(listResponse([]));
    });
    restoreFetch = mock.restore;

    render(<DashboardView userName="Asha" getToken={getToken} />);
    await screen.findByLabelText("Alert Monthly tokens");
    expect(screen.getByLabelText("Acknowledge Monthly tokens alert")).toBeTruthy();
    expect((screen.getByLabelText("Monthly token limit") as HTMLInputElement).value).toBe("");

    // Validation errors keep the request from firing.
    fireEvent.change(screen.getByLabelText("Daily generation limit"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    expect(screen.getByRole("alert").textContent).toContain("Daily generation limit");
    expect(mock.requests.some((request) => request.url === "/api/arcade/usage/limits")).toBe(
      false,
    );

    fireEvent.change(screen.getByLabelText("Daily generation limit"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("Alert threshold (%)"), {
      target: { value: "4" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "Alert threshold must be between 5% and 100%.",
    );

    fireEvent.change(screen.getByLabelText("Monthly token limit"), {
      target: { value: "5000" },
    });
    fireEvent.change(screen.getByLabelText("Monthly generation limit"), {
      target: { value: "50" },
    });
    fireEvent.change(screen.getByLabelText("Alert threshold (%)"), {
      target: { value: "60" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));

    await waitFor(() => {
      expect(
        mock.requests.some(
          (request) =>
            request.method === "PUT" && request.url === "/api/arcade/usage/limits",
        ),
      ).toBe(true);
    });
    const put = mock.requests.find((request) => request.method === "PUT");
    expect(put?.body).toEqual({
      monthly_token_limit: 5000,
      daily_generation_limit: 2,
      monthly_generation_limit: 50,
      alert_threshold: 0.6,
    });
    await waitFor(() => {
      expect((screen.getByLabelText("Monthly token limit") as HTMLInputElement).value).toBe(
        "5000",
      );
    });
    await screen.findByText("Near limit");

    // Acknowledge removes the alert row.
    fireEvent.click(screen.getByLabelText("Acknowledge Monthly tokens alert"));
    await screen.findByText("No unacknowledged alerts.");
    expect(
      mock.requests.some(
        (request) =>
          request.method === "POST" &&
          request.url === "/api/arcade/usage/alerts/alert-1/acknowledge",
      ),
    ).toBe(true);

    // Clear limits resets the form to blank + default threshold after refresh.
    fireEvent.click(screen.getByRole("button", { name: "Clear limits" }));
    await waitFor(() => {
      expect(
        mock.requests.some(
          (request) =>
            request.method === "DELETE" && request.url === "/api/arcade/usage/limits",
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect((screen.getByLabelText("Monthly token limit") as HTMLInputElement).value).toBe("");
      expect((screen.getByLabelText("Alert threshold (%)") as HTMLInputElement).value).toBe(
        "80",
      );
    });
  });
});
