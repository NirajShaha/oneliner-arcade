import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { DEMO_CATCHER_SPEC } from "@/game/demo-specs";
import type {
  ConnectionRecord,
  GameRecord,
  ProviderPreset,
  UsageSummary,
} from "@/lib/arcade-api";
import { PlayStudio } from "../play-studio";

interface RecordedRequest {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
  rawBody: string | null;
}

const originalFetch = globalThis.fetch;
const originalRaf = window.requestAnimationFrame;
const originalCancelRaf = window.cancelAnimationFrame;
let requests: RecordedRequest[] = [];

const getToken = async (): Promise<string> => "test-jwt";

function installFetch(
  handler: (request: RecordedRequest) => Response | Promise<Response>,
): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    const rawBody = typeof init?.body === "string" ? init.body : null;
    let body: unknown = undefined;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    const request: RecordedRequest = { url, method, headers, body, rawBody };
    requests.push(request);
    return handler(request);
  }) as typeof fetch;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const PROVIDERS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    family: "openai_compat",
    requires_account_id: false,
    requires_base_url: false,
    json_mode: true,
    models: ["gpt-5.4", "gpt-5.4-mini"],
  },
  {
    id: "opencode",
    label: "OpenCode",
    family: "openai_compat",
    requires_account_id: false,
    requires_base_url: false,
    json_mode: true,
    models: [],
  },
  {
    id: "cloudflare",
    label: "Cloudflare Workers AI",
    family: "openai_compat",
    requires_account_id: true,
    requires_base_url: false,
    json_mode: false,
    models: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast"],
  },
  {
    id: "custom",
    label: "Custom OpenAI-compatible",
    family: "openai_compat",
    requires_account_id: false,
    requires_base_url: true,
    json_mode: false,
    models: [],
  },
];

function makeConnection(overrides: Partial<ConnectionRecord> = {}): ConnectionRecord {
  return {
    id: "conn-1",
    provider: "openai",
    label: "Personal OpenAI",
    model: "gpt-5.4",
    account_id: null,
    base_url: null,
    api_key_masked: "••••1234",
    key_last4: "1234",
    status: "ok",
    last_tested_at: "2026-12-29T10:00:00Z",
    last_test_error: null,
    created_at: "2026-12-29T09:00:00Z",
    updated_at: "2026-12-29T10:00:00Z",
    ...overrides,
  };
}

function makeUsage(overrides: Partial<UsageSummary> = {}): UsageSummary {
  return {
    as_of: "2026-12-29T12:00:00Z",
    day_start: "2026-12-29T00:00:00Z",
    month_start: "2026-12-01T00:00:00Z",
    timezone: "UTC",
    usage: {
      daily_generations: 1,
      monthly_generations: 1,
      monthly_input_tokens: 1000,
      monthly_output_tokens: 500,
      monthly_tokens: 1500,
    },
    limits: {
      monthly_token_limit: 10000,
      daily_generation_limit: 10,
      monthly_generation_limit: 100,
      alert_threshold: 0.8,
      updated_at: null,
    },
    ratios: {
      monthly_tokens: 0.15,
      daily_generations: 0.1,
      monthly_generations: 0.01,
    },
    alerting: [],
    blocked: [],
    status: "ok",
    alerts: [],
    ...overrides,
  };
}

function makeGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: "game-1",
    slug: "samosas-in-the-sky-1234abcd",
    status: "draft",
    title: DEMO_CATCHER_SPEC.title,
    tagline: DEMO_CATCHER_SPEC.tagline,
    template: "catcher",
    prompt: "A cat catches falling samosas in a basket",
    spec: DEMO_CATCHER_SPEC,
    creator_name: "Asha",
    plays: 0,
    likes: 0,
    parent_game_id: null,
    parent_slug: null,
    derivation: null,
    share_path: "/g/samosas-in-the-sky-1234abcd",
    created_at: "2026-12-29T12:00:00Z",
    updated_at: "2026-12-29T12:00:00Z",
    published_at: null,
    ...overrides,
  };
}

function apiRequests() {
  return requests.filter((request) => request.url.startsWith("/api/arcade"));
}

beforeEach(() => {
  requests = [];
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => undefined;
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.requestAnimationFrame = originalRaf;
  window.cancelAnimationFrame = originalCancelRaf;
});

describe("PlayStudio loading and empty state", () => {
  test("loads providers, connections and usage with the bearer JWT and shows empty state", async () => {
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([]);
      if (request.url === "/api/arcade/usage/summary") return json(makeUsage());
      return json({ detail: "not found" }, 404);
    });

    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByText(/No AI connection yet/);

    const apis = apiRequests();
    expect(apis.map((request) => request.url)).toEqual([
      "/api/arcade/providers",
      "/api/arcade/connections",
      "/api/arcade/usage/summary",
    ]);
    for (const request of apis) {
      expect(request.headers.get("Authorization")).toBe("Bearer test-jwt");
      expect(request.method).toBe("GET");
    }

    expect(screen.getByText("Make a tiny game.")).toBeTruthy();
    expect(screen.getByLabelText("Game prompt")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Auto" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "Generate game" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.getByText("Your game will appear here")).toBeTruthy();
    expect(screen.getByText(/No AI connection yet/)).toBeTruthy();
    expect(screen.getByText("Within limits")).toBeTruthy();
    expect(screen.getByText(/Signed in as Asha/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "AI connections" }));
    const dialog = screen.getByRole("dialog", { name: "Bring your own AI key" });
    expect(within(dialog).getByText("Usage this period")).toBeTruthy();
    expect(within(dialog).getByText(/No connections yet\. Add one above/)).toBeTruthy();

    const provider = within(dialog).getByLabelText("Provider") as HTMLSelectElement;
    expect(provider.value).toBe("openai");
    expect((within(dialog).getByLabelText("Model") as HTMLSelectElement).value).toBe(
      "gpt-5.4",
    );

    fireEvent.change(provider, { target: { value: "cloudflare" } });
    expect(within(dialog).getByLabelText("Account ID")).toBeTruthy();
    expect(within(dialog).queryByLabelText("Base URL")).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Provider"), {
      target: { value: "custom" },
    });
    expect(within(dialog).getByLabelText("Base URL")).toBeTruthy();
    expect(within(dialog).queryByLabelText("Account ID")).toBeNull();
    // No preset models for custom -> plain Model input.
    expect((within(dialog).getByLabelText("Model") as HTMLInputElement).tagName).toBe("INPUT");

    fireEvent.change(within(dialog).getByLabelText("Provider"), {
      target: { value: "openai" },
    });
    const modelSelect = within(dialog).getByLabelText("Model") as HTMLSelectElement;
    expect(modelSelect.tagName).toBe("SELECT");
    fireEvent.change(modelSelect, { target: { value: "__custom__" } });
    expect(within(dialog).getByLabelText("Custom model")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("supports initialPrompt and closes the modal with the close button", async () => {
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([]);
      return json(makeUsage());
    });
    render(
      <PlayStudio userName="Asha" getToken={getToken} initialPrompt="Preloaded game idea" />,
    );
    await screen.findByText(/No AI connection yet/);
    expect((screen.getByLabelText("Game prompt") as HTMLTextAreaElement).value).toBe(
      "Preloaded game idea",
    );
    fireEvent.click(screen.getByRole("button", { name: "AI connections" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close AI connections"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("traps keyboard focus inside the connections dialog and restores it on close", async () => {
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([]);
      return json(makeUsage());
    });
    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByText(/No AI connection yet/);
    const trigger = screen.getByRole("button", { name: "AI connections" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog");
    const closeButton = within(dialog).getByLabelText("Close AI connections");
    expect(document.activeElement).toBe(closeButton);

    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    const saveButton = within(dialog).getByRole("button", { name: "Save connection" });
    expect(document.activeElement).toBe(saveButton);

    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(closeButton);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test("shows a load error and recovers with Retry", async () => {
    let fail = true;
    installFetch((request) => {
      if (fail) throw new TypeError("network down");
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([]);
      return json(makeUsage());
    });
    render(<PlayStudio userName="Asha" getToken={getToken} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not reach the arcade API");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText(/No AI connection yet/);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Connections modal CRUD", () => {
  test("validates and creates a connection, masks the key and selects it", async () => {
    let connections: ConnectionRecord[] = [];
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections" && request.method === "GET") {
        return json(connections);
      }
      if (request.url === "/api/arcade/connections" && request.method === "POST") {
        const body = request.body as Record<string, string>;
        const created = makeConnection({
          id: "conn-new",
          label: body.label ?? "",
          model: body.model ?? "",
          provider: body.provider ?? "openai",
          api_key_masked: "••••9876",
          key_last4: "9876",
          status: "untested",
          last_tested_at: null,
          last_test_error: null,
        });
        connections = [created];
        return json(created, 201);
      }
      return json(makeUsage());
    });

    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByText(/No AI connection yet/);
    fireEvent.click(screen.getByRole("button", { name: "AI connections" }));
    const dialog = screen.getByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "Give this connection a label",
    );

    fireEvent.change(within(dialog).getByLabelText("Connection label"), {
      target: { value: "Work key" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "API key must be at least 8 characters",
    );

    fireEvent.change(within(dialog).getByLabelText("API key"), {
      target: { value: "sk-test-secret-9876" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));

    await within(dialog).findByText("Work key");
    const create = requests.find(
      (request) => request.method === "POST" && request.url === "/api/arcade/connections",
    );
    expect(create?.body).toEqual({
      provider: "openai",
      label: "Work key",
      model: "gpt-5.4",
      api_key: "sk-test-secret-9876",
    });
    expect(create?.headers.get("Authorization")).toBe("Bearer test-jwt");
    expect(document.body.textContent).not.toContain("sk-test-secret-9876");
    expect(within(dialog).getAllByText("••••9876").length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText("Untested")).toBeTruthy();
    expect(
      requests.filter((request) => request.url === "/api/arcade/usage/summary").length,
    ).toBeGreaterThanOrEqual(2);

    const studioSelect = screen.getByLabelText("AI connection") as HTMLSelectElement;
    expect(studioSelect.value).toBe("conn-new");
    expect(screen.getByRole("button", { name: /Manage connections/i })).toBeTruthy();
    expect(screen.getAllByText("Work key").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("••••9876").length).toBeGreaterThanOrEqual(1);
  });

  test("handles Cloudflare account_id and custom base_url + custom model", async () => {
    let connections: ConnectionRecord[] = [];
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections" && request.method === "GET") {
        return json(connections);
      }
      if (request.url === "/api/arcade/connections" && request.method === "POST") {
        const body = request.body as Record<string, string | undefined>;
        const created = makeConnection({
          id: `conn-${connections.length + 1}`,
          provider: body.provider ?? "openai",
          label: body.label ?? "",
          model: body.model ?? "",
          account_id: body.account_id ?? null,
          base_url: body.base_url ?? null,
          api_key_masked: `••••${(body.api_key ?? "").slice(-4)}`,
          key_last4: (body.api_key ?? "").slice(-4),
          status: "untested",
          last_tested_at: null,
          last_test_error: null,
        });
        connections = [...connections, created];
        return json(created, 201);
      }
      return json(makeUsage());
    });

    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByText(/No AI connection yet/);
    fireEvent.click(screen.getByRole("button", { name: "AI connections" }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText("Provider"), {
      target: { value: "cloudflare" },
    });
    fireEvent.change(within(dialog).getByLabelText("Connection label"), {
      target: { value: "CF workers" },
    });
    fireEvent.change(within(dialog).getByLabelText("API key"), {
      target: { value: "cf-secret-1111" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "Cloudflare Workers AI requires an Account ID.",
    );

    fireEvent.change(within(dialog).getByLabelText("Account ID"), {
      target: { value: "acct-123" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));
    await within(dialog).findByText("CF workers");
    const cloudflareCreate = requests.find(
      (request) =>
        request.method === "POST" &&
        (request.body as { provider?: string }).provider === "cloudflare",
    );
    expect(cloudflareCreate?.body).toEqual({
      provider: "cloudflare",
      label: "CF workers",
      model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      api_key: "cf-secret-1111",
      account_id: "acct-123",
    });

    fireEvent.change(within(dialog).getByLabelText("Provider"), {
      target: { value: "custom" },
    });
    fireEvent.change(within(dialog).getByLabelText("Connection label"), {
      target: { value: "Local gateway" },
    });
    fireEvent.change(within(dialog).getByLabelText("API key"), {
      target: { value: "custom-secret-2222" },
    });
    fireEvent.change(within(dialog).getByLabelText("Model"), {
      target: { value: "my-custom-model" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "base URL is required",
    );
    fireEvent.change(within(dialog).getByLabelText("Base URL"), {
      target: { value: "https://example.test/v1" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save connection" }));
    await within(dialog).findByText("Local gateway");
    const customCreate = requests.find(
      (request) =>
        request.method === "POST" &&
        (request.body as { provider?: string }).provider === "custom",
    );
    expect(customCreate?.body).toEqual({
      provider: "custom",
      label: "Local gateway",
      model: "my-custom-model",
      api_key: "custom-secret-2222",
      base_url: "https://example.test/v1",
    });
    expect(screen.getAllByText("Local gateway").length).toBeGreaterThanOrEqual(1);
  });

  test("tests, fails, selects and deletes connections with confirmation", async () => {
    let connections: ConnectionRecord[] = [
      makeConnection({ id: "conn-1", label: "Personal", status: "untested", last_tested_at: null }),
      makeConnection({
        id: "conn-2",
        label: "Work",
        provider: "opencode",
        model: "deepseek/deepseek-v4-flash",
        api_key_masked: "••••2222",
        key_last4: "2222",
        status: "untested",
        last_tested_at: null,
      }),
    ];
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections" && request.method === "GET") {
        return json(connections);
      }
      if (
        request.method === "POST" &&
        request.url === "/api/arcade/connections/conn-1/test"
      ) {
        connections = connections.map((item) =>
          item.id === "conn-1"
            ? { ...item, status: "ok", last_tested_at: "2026-12-29T12:01:00Z", last_test_error: null }
            : item,
        );
        return json({
          ok: true,
          status: "ok",
          provider: "openai",
          model: "gpt-5.4",
          latency_ms: 35,
          error_code: null,
          message: "OpenAI connection works.",
          tested_at: "2026-12-29T12:01:00Z",
        });
      }
      if (
        request.method === "POST" &&
        request.url === "/api/arcade/connections/conn-2/test"
      ) {
        connections = connections.map((item) =>
          item.id === "conn-2"
            ? {
                ...item,
                status: "failed",
                last_tested_at: "2026-12-29T12:01:00Z",
                last_test_error: "The provider rejected the API key.",
              }
            : item,
        );
        return json({
          ok: false,
          status: "failed",
          provider: "opencode",
          model: "deepseek/deepseek-v4-flash",
          latency_ms: 12,
          error_code: "auth_error",
          message: "The provider rejected the API key.",
          tested_at: "2026-12-29T12:01:00Z",
        });
      }
      if (
        request.method === "DELETE" &&
        request.url === "/api/arcade/connections/conn-1"
      ) {
        connections = connections.filter((item) => item.id !== "conn-1");
        return new Response(null, { status: 204 });
      }
      if (
        request.method === "DELETE" &&
        request.url === "/api/arcade/connections/conn-2"
      ) {
        connections = connections.filter((item) => item.id !== "conn-2");
        return new Response(null, { status: 204 });
      }
      return json(makeUsage());
    });

    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByRole("button", { name: /Manage connections/i });
    fireEvent.click(screen.getByRole("button", { name: /Manage connections/i }));
    const dialog = screen.getByRole("dialog");

    const personalRow = within(dialog).getByLabelText("Connection Personal");
    expect(within(personalRow).getByText("Untested")).toBeTruthy();

    fireEvent.click(within(dialog).getByLabelText("Test Personal"));
    await waitFor(() => {
      expect(
        within(within(dialog).getByLabelText("Connection Personal")).getByText("Works"),
      ).toBeTruthy();
    });
    expect(
      requests.some(
        (request) =>
          request.method === "POST" &&
          request.url === "/api/arcade/connections/conn-1/test",
      ),
    ).toBe(true);

    fireEvent.click(within(dialog).getByLabelText("Test Work"));
    await waitFor(() => {
      const row = within(dialog).getByLabelText("Connection Work");
      expect(within(row).getByText("Failed")).toBeTruthy();
      expect(within(row).getByText("The provider rejected the API key.")).toBeTruthy();
    });

    fireEvent.click(within(dialog).getByLabelText("Use Work"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((screen.getByLabelText("AI connection") as HTMLSelectElement).value).toBe("conn-2");
    expect(screen.getAllByText("Work").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("••••2222").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: /Manage connections/i }));
    const reopen = screen.getByRole("dialog");
    fireEvent.click(within(reopen).getByLabelText("Delete Personal"));
    expect(within(reopen).getByLabelText("Confirm delete Personal")).toBeTruthy();
    fireEvent.click(within(reopen).getByRole("button", { name: "Cancel" }));
    expect(within(reopen).queryByLabelText("Confirm delete Personal")).toBeNull();
    fireEvent.click(within(reopen).getByLabelText("Delete Personal"));
    fireEvent.click(within(reopen).getByLabelText("Confirm delete Personal"));
    await waitFor(() => {
      expect(within(reopen).queryByLabelText("Connection Personal")).toBeNull();
    });
    expect(
      requests.some(
        (request) =>
          request.method === "DELETE" &&
          request.url === "/api/arcade/connections/conn-1",
      ),
    ).toBe(true);
    expect(connections.map((item) => item.id)).toEqual(["conn-2"]);

    fireEvent.click(within(reopen).getByLabelText("Delete Work"));
    fireEvent.click(within(reopen).getByLabelText("Confirm delete Work"));
    await waitFor(() => {
      expect(within(reopen).getByText(/No connections yet\. Add one above/)).toBeTruthy();
    });
    expect((screen.getByLabelText("AI connection") as HTMLSelectElement).value).toBe("");
    expect(screen.getAllByText(/No AI connection yet/).length).toBeGreaterThanOrEqual(1);
  });
});

describe("PlayStudio generation flow", () => {
  test("generates a game with the chosen connection/model/template, plays it and refreshes usage", async () => {
    const connection = makeConnection();
    let usage = makeUsage();
    let usageCalls = 0;
    let releaseGenerate: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseGenerate = resolve;
    });
    const generated = makeGame();
    installFetch(async (request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([connection]);
      if (request.url === "/api/arcade/usage/summary") {
        usageCalls += 1;
        return json(usage);
      }
      if (request.url === "/api/arcade/games/generate" && request.method === "POST") {
        await gate;
        usage = makeUsage({
          usage: {
            daily_generations: 2,
            monthly_generations: 2,
            monthly_input_tokens: 2000,
            monthly_output_tokens: 1100,
            monthly_tokens: 3100,
          },
          ratios: {
            monthly_tokens: 0.31,
            daily_generations: 0.2,
            monthly_generations: 0.02,
          },
        });
        return json(generated, 201);
      }
      return json({ detail: "not found" }, 404);
    });

    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByRole("button", { name: /Manage connections/i });
    expect(usageCalls).toBe(1);

    const generateButton = screen.getByRole("button", { name: "Generate game" });
    expect(generateButton.hasAttribute("disabled")).toBe(true);

    fireEvent.change(screen.getByLabelText("Game prompt"), {
      target: { value: "A cat catches falling samosas in a basket" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Catcher" }));
    expect(screen.getByRole("button", { name: "Catcher" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.change(screen.getByLabelText("Model"), {
      target: { value: "gpt-5.4-mini" },
    });
    expect(generateButton.hasAttribute("disabled")).toBe(false);

    fireEvent.click(generateButton);
    await waitFor(() => {
      expect(screen.getByText("Drawing your one-line game…")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Generating…" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.queryByText("Your game will appear here")).toBeNull();

    await act(async () => {
      releaseGenerate?.();
    });

    await screen.findAllByText(DEMO_CATCHER_SPEC.title);
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
    expect(screen.getByText(/Saved slug · samosas-in-the-sky-1234abcd/)).toBeTruthy();

    const generate = requests.find(
      (request) =>
        request.method === "POST" && request.url === "/api/arcade/games/generate",
    );
    expect(generate?.headers.get("Authorization")).toBe("Bearer test-jwt");
    expect(generate?.body).toEqual({
      connection_id: "conn-1",
      prompt: "A cat catches falling samosas in a basket",
      template_hint: "catcher",
      model: "gpt-5.4-mini",
    });
    await waitFor(() => {
      expect(usageCalls).toBeGreaterThanOrEqual(2);
    });

    // The generated game is playable right in the studio.
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByLabelText("Pause game")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play now" })).toBeNull();
  });

  test("disables generation and explains why when usage is blocked", async () => {
    const blockedUsage = makeUsage({
      status: "blocked",
      blocked: ["daily_generations"],
      alerting: [],
      usage: {
        daily_generations: 10,
        monthly_generations: 10,
        monthly_input_tokens: 1000,
        monthly_output_tokens: 500,
        monthly_tokens: 1500,
      },
      ratios: {
        monthly_tokens: 0.15,
        daily_generations: 1,
        monthly_generations: 0.1,
      },
    });
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([makeConnection()]);
      return json(blockedUsage);
    });
    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByRole("button", { name: /Manage connections/i });
    fireEvent.change(screen.getByLabelText("Game prompt"), {
      target: { value: "A cat catches falling samosas in a basket" },
    });
    expect(screen.getByRole("button", { name: "Generate game" }).hasAttribute("disabled")).toBe(
      true,
    );
    const alerts = screen.getAllByRole("alert");
    expect(
      alerts.some((alert) =>
        alert.textContent?.includes(
          "Generation is paused because a usage limit is reached (Daily generations)",
        ),
      ),
    ).toBe(true);
    expect(screen.getAllByText("Blocked").length).toBeGreaterThanOrEqual(1);
  });

  test("shows a 429 usage_limit_reached error with blocked metrics and re-enables the button", async () => {
    let generateCalls = 0;
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([makeConnection()]);
      if (request.url === "/api/arcade/usage/summary") return json(makeUsage());
      if (request.url === "/api/arcade/games/generate") {
        generateCalls += 1;
        return json(
          {
            detail: {
              code: "usage_limit_reached",
              message: "Daily generation limit reached (1/1).",
              blocked: ["daily_generations"],
            },
          },
          429,
        );
      }
      return json({ detail: "not found" }, 404);
    });
    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByRole("button", { name: /Manage connections/i });
    fireEvent.change(screen.getByLabelText("Game prompt"), {
      target: { value: "A cat catches falling samosas in a basket" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate game" }));
    await waitFor(() => {
      expect(screen.getByText("Daily generation limit reached (1/1).")).toBeTruthy();
    });
    expect(screen.getByText("Blocked metrics: Daily generations")).toBeTruthy();
    expect(generateCalls).toBe(1);
    const button = screen.getByRole("button", { name: "Generate game" });
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  test("shows provider generation errors and keeps the previous game visible", async () => {
    installFetch((request) => {
      if (request.url === "/api/arcade/providers") return json(PROVIDERS);
      if (request.url === "/api/arcade/connections") return json([makeConnection()]);
      if (request.url === "/api/arcade/usage/summary") return json(makeUsage());
      if (request.url === "/api/arcade/games/generate") {
        const prompt = (request.body as { prompt?: string }).prompt ?? "";
        if (prompt.includes("second")) {
          return json(
            {
              detail: {
                code: "generation_failed",
                message: "The model did not return a playable game.",
                errors: ["spec.title: String should have at most 40 characters"],
              },
            },
            422,
          );
        }
        return json(makeGame(), 201);
      }
      return json({ detail: "not found" }, 404);
    });
    render(<PlayStudio userName="Asha" getToken={getToken} />);
    await screen.findByRole("button", { name: /Manage connections/i });
    const textarea = screen.getByLabelText("Game prompt");
    fireEvent.change(textarea, { target: { value: "First game idea" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate game" }));
    await screen.findAllByText(DEMO_CATCHER_SPEC.title);

    fireEvent.change(screen.getByLabelText("Game prompt"), {
      target: { value: "A second game idea" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate game" }));
    await waitFor(() => {
      expect(screen.getByText("The model did not return a playable game.")).toBeTruthy();
    });
    expect(
      screen.getByText("spec.title: String should have at most 40 characters"),
    ).toBeTruthy();
    expect(screen.getAllByText(DEMO_CATCHER_SPEC.title).length).toBeGreaterThanOrEqual(1);
  });
});
