import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type { PublicGameRecord } from "../arcade-api";
import { absoluteAppUrl, fetchPublicGameServer, serverApiBaseUrl } from "../arcade-server";
import { jsonResponse, mockFetch } from "@/test/mock-fetch";

const originalApiUrl = process.env.API_URL;
const originalAuthUrl = process.env.BETTER_AUTH_URL;
let restore: (() => void) | null = null;

beforeEach(() => {
  process.env.API_URL = "http://api.internal:9000/";
  process.env.BETTER_AUTH_URL = "https://arcade.example/";
});

afterEach(() => {
  restore?.();
  restore = null;
  if (originalApiUrl === undefined) delete process.env.API_URL;
  else process.env.API_URL = originalApiUrl;
  if (originalAuthUrl === undefined) delete process.env.BETTER_AUTH_URL;
  else process.env.BETTER_AUTH_URL = originalAuthUrl;
});

describe("arcade server helpers", () => {
  test("normalises base URLs", () => {
    expect(serverApiBaseUrl()).toBe("http://api.internal:9000");
    expect(absoluteAppUrl("/g/demo/opengraph-image")).toBe(
      "https://arcade.example/g/demo/opengraph-image",
    );
    expect(absoluteAppUrl("g/demo")).toBe("https://arcade.example/g/demo");
  });

  test("fetches a public game from the configured API service", async () => {
    const game = { slug: "demo", title: "Demo" } as PublicGameRecord;
    const mock = mockFetch(() => jsonResponse(game));
    restore = mock.restore;
    const result = await fetchPublicGameServer("demo game");
    expect(result).toEqual({ status: "ok", game });
    expect(mock.requests[0]?.url).toBe(
      "http://api.internal:9000/api/share/games/demo%20game",
    );
  });

  test("maps 404 to not_found and other failures to error", async () => {
    let mock = mockFetch(() => jsonResponse({ detail: "Game not found." }, 404));
    restore = mock.restore;
    expect(await fetchPublicGameServer("missing")).toEqual({ status: "not_found" });
    mock.restore();

    mock = mockFetch(() => jsonResponse({ detail: "boom" }, 503));
    restore = mock.restore;
    expect(await fetchPublicGameServer("broken")).toEqual({ status: "error" });
    mock.restore();

    mock = mockFetch(() => {
      throw new TypeError("network down");
    });
    restore = mock.restore;
    expect(await fetchPublicGameServer("offline")).toEqual({ status: "error" });
  });
});
