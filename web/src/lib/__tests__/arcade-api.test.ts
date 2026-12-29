import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
  ArcadeApiError,
  createConnection,
  deleteConnection,
  generateGame,
  getUsageSummary,
  listConnections,
  listProviders,
  testConnection,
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
