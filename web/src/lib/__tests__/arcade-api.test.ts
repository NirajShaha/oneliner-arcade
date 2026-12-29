import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
  ArcadeApiError,
  acknowledgeUsageAlert,
  createConnection,
  deleteConnection,
  deleteGame,
  deleteUsageLimits,
  generateGame,
  getDaily,
  getGallery,
  getLeaderboard,
  getPublicGame,
  getUsageSummary,
  listConnections,
  listMyGames,
  listProviders,
  listUsageAlerts,
  listUsageEvents,
  publishGame,
  putUsageLimits,
  recordGamePlay,
  remixGame,
  submitDailyGame,
  testConnection,
  toggleDailyVoteBySlug,
  toggleGameLike,
  unpublishGame,
  updateConnection,
} from "../arcade-api";

interface RecordedCall {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

const originalFetch = globalThis.fetch;
let calls: RecordedCall[] = [];

function installFetch(
  handler: (call: RecordedCall) => Response | Promise<Response>,
): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    let body: unknown = undefined;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const call: RecordedCall = { url, method, headers, body };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("arcade api requests", () => {
  test("sends bearer auth and the /api/arcade prefix for GET endpoints", async () => {
    installFetch((call) => {
      if (call.url === "/api/arcade/providers") {
        return json([
          {
            id: "openai",
            label: "OpenAI",
            family: "openai_compat",
            requires_account_id: false,
            requires_base_url: false,
            json_mode: true,
            models: ["gpt-5.4"],
          },
        ]);
      }
      if (call.url === "/api/arcade/connections") {
        return json([]);
      }
      if (call.url === "/api/arcade/usage/summary") {
        return json({ status: "ok", usage: {}, limits: {} });
      }
      return json({ detail: "not found" }, 404);
    });

    const providers = await listProviders("jwt-token");
    expect(providers[0]?.id).toBe("openai");
    expect(await listConnections("jwt-token")).toEqual([]);
    const summary = await getUsageSummary("jwt-token");
    expect(summary.status).toBe("ok");

    expect(calls.map((call) => call.url)).toEqual([
      "/api/arcade/providers",
      "/api/arcade/connections",
      "/api/arcade/usage/summary",
    ]);
    for (const call of calls) {
      expect(call.method).toBe("GET");
      expect(call.headers.get("Authorization")).toBe("Bearer jwt-token");
      expect(call.headers.get("Accept")).toBe("application/json");
      expect(call.headers.get("Content-Type")).toBeNull();
    }
  });

  test("createConnection maps camelCase to snake_case and omits optional fields", async () => {
    installFetch(() =>
      json(
        {
          id: "c1",
          provider: "openai",
          label: "Personal",
          model: "gpt-5.4",
          api_key_masked: "••••1234",
          key_last4: "1234",
          status: "untested",
        },
        201,
      ),
    );
    const created = await createConnection("tok", {
      provider: "openai",
      label: "Personal",
      model: "gpt-5.4",
      apiKey: "sk-secret-1234",
    });
    expect(created.id).toBe("c1");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/arcade/connections");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.headers.get("Content-Type")).toBe("application/json");
    expect(calls[0]?.body).toEqual({
      provider: "openai",
      label: "Personal",
      model: "gpt-5.4",
      api_key: "sk-secret-1234",
    });
    expect(JSON.stringify(created)).not.toContain("sk-secret-1234");
  });

  test("createConnection includes account_id and base_url when provided", async () => {
    installFetch(() => json({ id: "c2" }, 201));
    await createConnection("tok", {
      provider: "cloudflare",
      label: "CF",
      model: "@cf/meta/llama",
      apiKey: "cf-secret-key",
      accountId: "acct-1",
      baseUrl: "https://example.test/v1",
    });
    expect(calls[0]?.body).toEqual({
      provider: "cloudflare",
      label: "CF",
      model: "@cf/meta/llama",
      api_key: "cf-secret-key",
      account_id: "acct-1",
      base_url: "https://example.test/v1",
    });
  });

  test("updateConnection builds a PATCH body from defined fields only", async () => {
    installFetch(() => json({ id: "c/1" }));
    await updateConnection("tok", "c/1", { model: "gpt-5.4-mini", apiKey: "new-key-1234", accountId: null });
    expect(calls[0]?.url).toBe("/api/arcade/connections/c%2F1");
    expect(calls[0]?.method).toBe("PATCH");
    expect(calls[0]?.body).toEqual({
      model: "gpt-5.4-mini",
      api_key: "new-key-1234",
      account_id: null,
    });
  });

  test("deleteConnection handles 204 with no body", async () => {
    installFetch(() => new Response(null, { status: 204 }));
    await expect(deleteConnection("tok", "conn-1")).resolves.toBeUndefined();
    expect(calls[0]?.url).toBe("/api/arcade/connections/conn-1");
    expect(calls[0]?.method).toBe("DELETE");
  });

  test("testConnection posts to /test and returns the result", async () => {
    installFetch(() =>
      json({
        ok: true,
        status: "ok",
        provider: "openai",
        model: "gpt-5.4",
        latency_ms: 42,
        error_code: null,
        message: "OpenAI connection works.",
        tested_at: "2026-12-29T10:00:00Z",
      }),
    );
    const result = await testConnection("tok", "conn-1");
    expect(result.ok).toBe(true);
    expect(result.latency_ms).toBe(42);
    expect(calls[0]?.url).toBe("/api/arcade/connections/conn-1/test");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.body).toBeUndefined();
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer tok");
  });

  test("generateGame sends only provided optional fields", async () => {
    installFetch(() => json({ id: "g1", title: "Game" }, 201));
    await generateGame("tok", { connectionId: "conn-1", prompt: "Catch samosas" });
    expect(calls[0]?.url).toBe("/api/arcade/games/generate");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.body).toEqual({
      connection_id: "conn-1",
      prompt: "Catch samosas",
    });

    await generateGame("tok", {
      connectionId: "conn-2",
      prompt: "Whack bugs",
      templateHint: "whack",
      model: "gpt-5.4-mini",
    });
    expect(calls[1]?.body).toEqual({
      connection_id: "conn-2",
      prompt: "Whack bugs",
      template_hint: "whack",
      model: "gpt-5.4-mini",
    });
  });
});

describe("arcade api errors", () => {
  test("maps 429 usage_limit_reached detail to an ArcadeApiError", async () => {
    installFetch(() =>
      json(
        {
          detail: {
            code: "usage_limit_reached",
            message: "Daily generation limit reached (2/2).",
            blocked: ["daily_generations"],
          },
        },
        429,
      ),
    );
    let caught: unknown;
    try {
      await generateGame("tok", { connectionId: "c1", prompt: "A game" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ArcadeApiError);
    const apiError = caught as ArcadeApiError;
    expect(apiError.status).toBe(429);
    expect(apiError.code).toBe("usage_limit_reached");
    expect(apiError.message).toBe("Daily generation limit reached (2/2).");
    expect(apiError.blocked).toEqual(["daily_generations"]);
  });

  test("maps provider error objects from 502 responses", async () => {
    installFetch(() =>
      json(
        {
          detail: {
            code: "upstream_unavailable",
            message: "The provider is unavailable right now.",
            retryable: true,
          },
        },
        502,
      ),
    );
    let caught: unknown;
    try {
      await generateGame("tok", { connectionId: "c1", prompt: "A game" });
    } catch (error) {
      caught = error;
    }
    const apiError = caught as ArcadeApiError;
    expect(apiError.status).toBe(502);
    expect(apiError.code).toBe("upstream_unavailable");
    expect(apiError.message).toBe("The provider is unavailable right now.");
  });

  test("maps generation_failed errors and keeps validation error details", async () => {
    installFetch(() =>
      json(
        {
          detail: {
            code: "generation_failed",
            message: "The model did not return a playable game.",
            errors: ["spec.title: String should have at most 40 characters"],
          },
        },
        422,
      ),
    );
    let caught: unknown;
    try {
      await generateGame("tok", { connectionId: "c1", prompt: "A game" });
    } catch (error) {
      caught = error;
    }
    const apiError = caught as ArcadeApiError;
    expect(apiError.code).toBe("generation_failed");
    expect(apiError.errors).toEqual([
      "spec.title: String should have at most 40 characters",
    ]);
  });

  test("maps 422 validation arrays and strips Value error prefixes", async () => {
    installFetch(() =>
      json(
        {
          detail: [
            { msg: "Value error, API key must be 8-512 characters." },
            { msg: "Field required" },
          ],
        },
        422,
      ),
    );
    let caught: unknown;
    try {
      await createConnection("tok", {
        provider: "openai",
        label: "Test",
        model: "gpt-5.4",
        apiKey: "short",
      });
    } catch (error) {
      caught = error;
    }
    const apiError = caught as ArcadeApiError;
    expect(apiError.status).toBe(422);
    expect(apiError.message).toBe("API key must be 8-512 characters.");
    expect(apiError.errors).toEqual(["API key must be 8-512 characters.", "Field required"]);
  });

  test("maps 401 to a session-expired message and handles string details", async () => {
    installFetch(() => json({ detail: "Invalid or expired token." }, 401));
    await expect(listConnections("bad")).rejects.toMatchObject({
      name: "ArcadeApiError",
      status: 401,
      message: "Your session expired. Refresh the page and sign in again.",
    });

    installFetch(() => json({ detail: "Connection not found." }, 404));
    await expect(listConnections("tok")).rejects.toMatchObject({
      status: 404,
      message: "Connection not found.",
    });
  });

  test("handles non-JSON error bodies, malformed JSON success and network failures safely", async () => {
    installFetch(() => new Response("gateway exploded", { status: 502 }));
    let caught: unknown;
    try {
      await listConnections("tok");
    } catch (error) {
      caught = error;
    }
    expect((caught as ArcadeApiError).status).toBe(502);
    expect((caught as ArcadeApiError).message).toBe("gateway exploded");

    installFetch(() => new Response(null, { status: 500 }));
    await expect(listConnections("tok")).rejects.toMatchObject({
      status: 500,
      message: "Request failed. Please try again.",
    });

    globalThis.fetch = (async () => {
      throw new TypeError("network down");
    }) as unknown as typeof fetch;
    await expect(listConnections("tok")).rejects.toMatchObject({
      status: 0,
      message: "Could not reach the arcade API. Check your connection and try again.",
    });
  });

  test("rethrows AbortError instead of turning it into an API error", async () => {
    installFetch(() => {
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(listConnections("tok", new AbortController().signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("public share, games and dashboard endpoints", () => {
  test("public share endpoints do not send an Authorization header", async () => {
    installFetch((call) => {
      if (call.url === "/api/arcade/share/games/my-game") {
        return json({ slug: "my-game", title: "My Game" });
      }
      if (call.url === "/api/arcade/share/games/my-game/play") {
        return json({ slug: "my-game", plays: 8 });
      }
      return json({}, 404);
    });
    const game = await getPublicGame("my-game");
    expect(game.title).toBe("My Game");
    const played = await recordGamePlay("my-game");
    expect(played.plays).toBe(8);
    expect(calls[0]?.method).toBe("GET");
    expect(calls[1]?.method).toBe("POST");
    for (const call of calls) {
      expect(call.headers.get("Authorization")).toBeNull();
    }
  });

  test("like and remix send the bearer token to the slug routes", async () => {
    installFetch((call) => {
      if (call.url.endsWith("/like")) {
        return json({ slug: "game-1", liked: true, likes: 3 });
      }
      return json({ id: "draft-1", slug: "game-1-copy", status: "draft" }, 201);
    });
    const like = await toggleGameLike("jwt", "game-1");
    expect(like).toEqual({ slug: "game-1", liked: true, likes: 3 });
    const remix = await remixGame("jwt", "game-1");
    expect(remix.slug).toBe("game-1-copy");
    expect(calls[0]?.url).toBe("/api/arcade/share/games/game-1/like");
    expect(calls[1]?.url).toBe("/api/arcade/share/games/game-1/remix");
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer jwt");
    expect(calls[1]?.headers.get("Authorization")).toBe("Bearer jwt");
  });

  test("listMyGames builds query parameters and omits empty status", async () => {
    installFetch(() => json({ items: [], total: 0, page: 1, page_size: 6, pages: 0 }));
    await listMyGames("tok");
    await listMyGames("tok", { page: 2, pageSize: 6, status: "published" });
    expect(calls[0]?.url).toBe("/api/arcade/games?page=1&page_size=12");
    expect(calls[1]?.url).toBe(
      "/api/arcade/games?page=2&page_size=6&status=published",
    );
  });

  test("publish, unpublish and delete game use the expected routes", async () => {
    installFetch((call) => {
      if (call.method === "DELETE") return new Response(null, { status: 204 });
      return json({ id: "g 1", status: call.method === "POST" ? "published" : "unlisted" });
    });
    await publishGame("tok", "g 1");
    await unpublishGame("tok", "g 1");
    await expect(deleteGame("tok", "g 1")).resolves.toBeUndefined();
    expect(calls[0]?.url).toBe("/api/arcade/games/g%201/publish");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[1]?.url).toBe("/api/arcade/games/g%201/unpublish");
    expect(calls[2]?.url).toBe("/api/arcade/games/g%201");
    expect(calls[2]?.method).toBe("DELETE");
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer tok");
  });

  test("usage limits put sends all fields and delete handles 204", async () => {
    installFetch((call) => {
      if (call.method === "PUT") {
        return json({
          monthly_token_limit: 5000,
          daily_generation_limit: 2,
          monthly_generation_limit: null,
          alert_threshold: 0.6,
          updated_at: "2026-12-29T12:00:00Z",
        });
      }
      return new Response(null, { status: 204 });
    });
    const saved = await putUsageLimits("tok", {
      monthly_token_limit: 5000,
      daily_generation_limit: 2,
      monthly_generation_limit: null,
      alert_threshold: 0.6,
    });
    expect(saved.alert_threshold).toBe(0.6);
    expect(calls[0]?.method).toBe("PUT");
    expect(calls[0]?.url).toBe("/api/arcade/usage/limits");
    expect(calls[0]?.body).toEqual({
      monthly_token_limit: 5000,
      daily_generation_limit: 2,
      monthly_generation_limit: null,
      alert_threshold: 0.6,
    });
    await expect(deleteUsageLimits("tok")).resolves.toBeUndefined();
    expect(calls[1]?.method).toBe("DELETE");
    expect(calls[1]?.url).toBe("/api/arcade/usage/limits");
  });

  test("usage events, alerts and acknowledge use expected query/route", async () => {
    installFetch((call) => {
      if (call.url.startsWith("/api/arcade/usage/events")) {
        return json({ items: [], total: 0, limit: 5, offset: 0 });
      }
      if (call.url.startsWith("/api/arcade/usage/alerts")) {
        return json([{ id: "a1", metric: "monthly_tokens" }]);
      }
      return json({
        id: "a1",
        metric: "monthly_tokens",
        acknowledged_at: "2026-12-29T12:00:00Z",
      });
    });
    await listUsageEvents("tok", { limit: 5, offset: 10 });
    await listUsageAlerts("tok", { limit: 10, unacknowledgedOnly: true });
    await acknowledgeUsageAlert("tok", "a1");
    expect(calls[0]?.url).toBe("/api/arcade/usage/events?limit=5&offset=10");
    expect(calls[1]?.url).toBe(
      "/api/arcade/usage/alerts?limit=10&unacknowledged_only=true",
    );
    expect(calls[2]?.url).toBe("/api/arcade/usage/alerts/a1/acknowledge");
    expect(calls[2]?.method).toBe("POST");
  });
});

describe("daily, gallery and leaderboard endpoints", () => {
  test("public daily, gallery and leaderboard reads omit auth and build queries", async () => {
    installFetch((call) => {
      if (call.url.startsWith("/api/arcade/gallery")) {
        return json({
          items: [],
          total: 0,
          page: 1,
          page_size: 12,
          pages: 0,
          template: null,
          sort: "newest",
          q: null,
        });
      }
      if (call.url.startsWith("/api/arcade/leaderboard")) {
        return json({ items: [], total: 0, page: 1, page_size: 5, pages: 0 });
      }
      return json({
        date: "2026-12-29",
        theme: "Chai chaos",
        description: "Make a tiny chai game.",
        active: true,
        voting_open: true,
        entries: [],
        total: 0,
        limit: 50,
        offset: 0,
      });
    });

    await getDaily();
    await getDaily("2026-12-29", { limit: 10, offset: 20 });
    await getGallery({ template: "runner", q: "chai", sort: "top", page: 2, pageSize: 24 });
    await getLeaderboard({ page: 3, pageSize: 5 });

    expect(calls.map((call) => call.url)).toEqual([
      "/api/arcade/daily",
      "/api/arcade/daily/2026-12-29?limit=10&offset=20",
      "/api/arcade/gallery?page=2&page_size=24&template=runner&sort=top&q=chai",
      "/api/arcade/leaderboard?page=3&page_size=5",
    ]);
    for (const call of calls) {
      expect(call.method).toBe("GET");
      expect(call.headers.get("Authorization")).toBeNull();
    }
  });

  test("daily submit and slug vote send bearer auth and snake_case body", async () => {
    installFetch((call) => {
      if (call.url.endsWith("/submit")) {
        return json(
          {
            theme_date: "2026-12-29",
            theme: "Chai chaos",
            game_id: "game-1",
            created_at: "2026-12-29T12:00:00Z",
          },
          201,
        );
      }
      return json({
        theme_date: "2026-12-29",
        slug: "chai-runner 1",
        voted: true,
        votes: 4,
      });
    });

    const submitted = await submitDailyGame("jwt-token", "2026-12-29", "game-1");
    expect(submitted.game_id).toBe("game-1");
    const voted = await toggleDailyVoteBySlug("jwt-token", "2026-12-29", "chai-runner 1");
    expect(voted.voted).toBe(true);
    expect(voted.votes).toBe(4);

    expect(calls[0]?.url).toBe("/api/arcade/daily/2026-12-29/submit");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.body).toEqual({ game_id: "game-1" });
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer jwt-token");
    expect(calls[1]?.url).toBe(
      "/api/arcade/daily/2026-12-29/games/by-slug/chai-runner%201/vote",
    );
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.headers.get("Authorization")).toBe("Bearer jwt-token");
  });

  test("daily submit surfaces conflict details", async () => {
    installFetch(() =>
      json({ detail: "You already submitted a game for this daily theme." }, 409),
    );
    await expect(submitDailyGame("tok", "2026-12-29", "game-1")).rejects.toMatchObject({
      name: "ArcadeApiError",
      status: 409,
      message: "You already submitted a game for this daily theme.",
    });
  });
});
