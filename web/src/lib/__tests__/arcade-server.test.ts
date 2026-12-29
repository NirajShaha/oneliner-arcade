import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type {
  DailyThemeResponse,
  GalleryResponse,
  LeaderboardResponse,
  PublicGameRecord,
} from "../arcade-api";
import {
  absoluteAppUrl,
  fetchDailyServer,
  fetchGalleryServer,
  fetchLeaderboardServer,
  fetchPublicGameServer,
  serverApiBaseUrl,
} from "../arcade-server";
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

  test("fetches gallery with filters and leaderboard with pagination", async () => {
    const gallery = {
      items: [],
      total: 0,
      page: 2,
      page_size: 12,
      pages: 0,
      template: "catcher",
      sort: "top",
      q: "chai",
    } as GalleryResponse;
    const leaderboard = {
      items: [],
      total: 0,
      page: 1,
      page_size: 5,
      pages: 0,
    } as LeaderboardResponse;
    const mock = mockFetch((request) => {
      if (request.url.startsWith("http://api.internal:9000/api/gallery")) {
        return jsonResponse(gallery);
      }
      return jsonResponse(leaderboard);
    });
    restore = mock.restore;

    expect(
      await fetchGalleryServer({
        template: "catcher",
        q: "chai",
        sort: "top",
        page: 2,
        pageSize: 12,
      }),
    ).toEqual({ status: "ok", data: gallery });
    expect(await fetchLeaderboardServer({ page: 1, pageSize: 5 })).toEqual({
      status: "ok",
      data: leaderboard,
    });
    expect(mock.requests[0]?.url).toBe(
      "http://api.internal:9000/api/gallery?page=2&page_size=12&template=catcher&sort=top&q=chai",
    );
    expect(mock.requests[1]?.url).toBe(
      "http://api.internal:9000/api/leaderboard?page=1&page_size=5",
    );
    expect(mock.requests[0]?.cache).toBe("no-store");
  });

  test("gallery and leaderboard map HTTP and network failures to error", async () => {
    let mock = mockFetch(() => jsonResponse({ detail: "boom" }, 503));
    restore = mock.restore;
    expect(await fetchGalleryServer()).toEqual({ status: "error" });
    mock.restore();

    mock = mockFetch(() => {
      throw new TypeError("network down");
    });
    restore = mock.restore;
    expect(await fetchLeaderboardServer()).toEqual({ status: "error" });
  });

  test("fetches daily board for today or a date and maps 404/422/errors", async () => {
    const board = {
      date: "2026-12-29",
      theme: "Chai chaos",
      description: "Make a tiny chai game.",
      active: true,
      voting_open: true,
      entries: [],
      total: 0,
      limit: 50,
      offset: 0,
    } as DailyThemeResponse;
    let mock = mockFetch(() => jsonResponse(board));
    restore = mock.restore;
    expect(await fetchDailyServer()).toEqual({ status: "ok", board });
    expect(await fetchDailyServer("2026-12-29")).toEqual({ status: "ok", board });
    expect(mock.requests[0]?.url).toBe("http://api.internal:9000/api/daily");
    expect(mock.requests[1]?.url).toBe(
      "http://api.internal:9000/api/daily/2026-12-29",
    );
    mock.restore();

    mock = mockFetch(() => jsonResponse({ detail: "Daily theme not found." }, 404));
    restore = mock.restore;
    expect(await fetchDailyServer("2099-01-01")).toEqual({ status: "not_found" });
    mock.restore();

    mock = mockFetch(() => jsonResponse({ detail: "validation" }, 422));
    restore = mock.restore;
    expect(await fetchDailyServer("not-a-date")).toEqual({ status: "not_found" });
    mock.restore();

    mock = mockFetch(() => jsonResponse({ detail: "boom" }, 500));
    restore = mock.restore;
    expect(await fetchDailyServer()).toEqual({ status: "error" });
    mock.restore();

    mock = mockFetch(() => {
      throw new TypeError("network down");
    });
    restore = mock.restore;
    expect(await fetchDailyServer()).toEqual({ status: "error" });
  });
});
