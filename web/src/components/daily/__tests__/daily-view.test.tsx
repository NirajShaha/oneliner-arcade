import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { DEMO_CATCHER_SPEC, DEMO_RUNNER_SPEC } from "@/game/demo-specs";
import type {
  DailyThemeResponse,
  GameRecord,
  PublicGameRecord,
} from "@/lib/arcade-api";
import { jsonResponse, mockFetch } from "@/test/mock-fetch";
import { DailyView } from "../daily-view";

const getToken = async (): Promise<string> => "daily-jwt";
let restoreFetch: (() => void) | null = null;

afterEach(() => {
  cleanup();
  restoreFetch?.();
  restoreFetch = null;
});

function makePublicGame(overrides: Partial<PublicGameRecord> = {}): PublicGameRecord {
  return {
    slug: "samosas-catcher-1234abcd",
    title: "Samosas Catcher",
    tagline: "Catch hot samosas, dodge the chilli.",
    template: "catcher",
    spec: DEMO_CATCHER_SPEC,
    creator_name: "Asha",
    plays: 4,
    likes: 2,
    parent_slug: null,
    derivation: null,
    published_at: "2026-12-29T10:00:00Z",
    created_at: "2026-12-29T09:00:00Z",
    ...overrides,
  };
}

function makeOwnedGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    ...makePublicGame({ title: "Samosas Catcher" }),
    id: "game-1",
    status: "published",
    prompt: "A cat catches falling samosas",
    parent_game_id: null,
    share_path: "/g/samosas-catcher-1234abcd",
    updated_at: "2026-12-29T10:00:00Z",
    ...overrides,
  };
}

function makeBoard(overrides: Partial<DailyThemeResponse> = {}): DailyThemeResponse {
  return {
    date: "2026-12-29",
    theme: "Samosas at midnight",
    description: "Build a tiny game about late-night samosas.",
    active: true,
    voting_open: true,
    entries: [
      {
        rank: 1,
        votes: 2,
        submitted_at: "2026-12-29T10:00:00Z",
        game: makePublicGame(),
      },
      {
        rank: 2,
        votes: 1,
        submitted_at: "2026-12-29T10:05:00Z",
        game: makePublicGame({
          slug: "chai-runner-5678efgh",
          title: "Chai Runner",
          tagline: "Sprint past the tea stall.",
          template: "runner",
          spec: DEMO_RUNNER_SPEC,
          creator_name: "Ravi",
          plays: 7,
          likes: 5,
        }),
      },
    ],
    total: 2,
    limit: 50,
    offset: 0,
    ...overrides,
  };
}

function publishedGamesResponse(items: GameRecord[]) {
  return jsonResponse({
    items,
    total: items.length,
    page: 1,
    page_size: 24,
    pages: items.length > 0 ? 1 : 0,
  });
}

describe("DailyView", () => {
  test("signed-out visitor sees the board, login links and sign-in submit panel", () => {
    const mock = mockFetch(() => jsonResponse({ detail: "unexpected" }, 500));
    restoreFetch = mock.restore;
    render(
      <DailyView
        board={makeBoard()}
        signedIn={false}
        today="2026-12-29"
        getToken={getToken}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Samosas at midnight" }),
    ).toBeTruthy();
    expect(screen.getByText("Build a tiny game about late-night samosas.")).toBeTruthy();
    expect(screen.getByText("Voting open until 00:00 UTC")).toBeTruthy();
    expect(screen.getByText("2 entries")).toBeTruthy();

    const firstEntry = screen.getByRole("listitem", { name: "Daily entry Samosas Catcher" });
    expect(
      within(firstEntry).getByRole("link", { name: "Samosas Catcher" }).getAttribute("href"),
    ).toBe("/g/samosas-catcher-1234abcd");
    expect(within(firstEntry).getByText("2")).toBeTruthy();
    expect(
      screen.getByRole("listitem", { name: "Daily entry Chai Runner" }),
    ).toBeTruthy();

    const voteLink = screen.getByLabelText("Sign in to vote for Samosas Catcher");
    expect(voteLink.getAttribute("href")).toBe("/login?next=%2Fdaily");
    expect(screen.getByLabelText("Sign in to vote for Chai Runner")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Vote for/ })).toBeNull();

    expect(screen.getByRole("link", { name: "Previous day" }).getAttribute("href")).toBe(
      "/daily?date=2026-12-28",
    );
    expect(screen.queryByRole("link", { name: "Next day" })).toBeNull();
    expect(screen.getByText(/Sign in to submit a published game/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(
      "/login?next=%2Fdaily",
    );
    expect(screen.getByRole("link", { name: "Create account" }).getAttribute("href")).toBe(
      "/register",
    );
    expect(screen.queryByRole("button", { name: "Submit to daily drop" })).toBeNull();
    expect(mock.requests).toHaveLength(0);
  });

  test("signed-in user can vote and remove a vote with live counts", async () => {
    let voteCalls = 0;
    const mock = mockFetch((request) => {
      if (request.url.startsWith("/api/arcade/games?")) {
        return publishedGamesResponse([makeOwnedGame()]);
      }
      if (request.url.endsWith("/games/by-slug/samosas-catcher-1234abcd/vote")) {
        voteCalls += 1;
        return jsonResponse({
          theme_date: "2026-12-29",
          slug: "samosas-catcher-1234abcd",
          voted: voteCalls === 1,
          votes: voteCalls === 1 ? 3 : 2,
        });
      }
      return jsonResponse({ detail: "unexpected" }, 404);
    });
    restoreFetch = mock.restore;

    render(
      <DailyView board={makeBoard()} signedIn today="2026-12-29" getToken={getToken} />,
    );
    await screen.findByRole("option", { name: "Samosas Catcher · Catcher" });

    const firstEntry = screen.getByRole("listitem", { name: "Daily entry Samosas Catcher" });
    const voteButton = screen.getByRole("button", { name: "Vote for Samosas Catcher" });
    expect(voteButton.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(voteButton);

    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Voted for Samosas Catcher" })
          .getAttribute("aria-pressed"),
      ).toBe("true");
    });
    expect(within(firstEntry).getByText("3")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Voted for Samosas Catcher" }));
    await waitFor(() => {
      expect(
        screen
          .getByRole("button", { name: "Vote for Samosas Catcher" })
          .getAttribute("aria-pressed"),
      ).toBe("false");
    });
    expect(within(firstEntry).getByText("2")).toBeTruthy();

    const voteRequests = mock.requests.filter((request) => request.url.includes("/vote"));
    expect(voteRequests).toHaveLength(2);
    expect(voteRequests[0]?.method).toBe("POST");
    expect(voteRequests[0]?.url).toBe(
      "/api/arcade/daily/2026-12-29/games/by-slug/samosas-catcher-1234abcd/vote",
    );
    expect(voteRequests[0]?.headers.get("Authorization")).toBe("Bearer daily-jwt");
  });

  test("signed-in user submits a published game and the board refreshes", async () => {
    let submitted = false;
    const refreshedBoard = makeBoard({
      entries: [
        ...makeBoard().entries,
        {
          rank: 3,
          votes: 0,
          submitted_at: "2026-12-29T12:00:00Z",
          game: makePublicGame({
            slug: "late-night-samosas-9999",
            title: "Late Night Samosas",
          }),
        },
      ],
      total: 3,
    });
    const mock = mockFetch((request) => {
      if (request.url.startsWith("/api/arcade/games?")) {
        return publishedGamesResponse([makeOwnedGame()]);
      }
      if (request.url === "/api/arcade/daily/2026-12-29/submit") {
        submitted = true;
        return jsonResponse(
          {
            theme_date: "2026-12-29",
            theme: "Samosas at midnight",
            game_id: "game-1",
            created_at: "2026-12-29T12:00:00Z",
          },
          201,
        );
      }
      if (request.url === "/api/arcade/daily/2026-12-29" && submitted) {
        return jsonResponse(refreshedBoard);
      }
      return jsonResponse({ detail: "unexpected" }, 404);
    });
    restoreFetch = mock.restore;

    render(
      <DailyView board={makeBoard()} signedIn today="2026-12-29" getToken={getToken} />,
    );
    const select = await screen.findByLabelText("Choose a published game");
    const submitButton = screen.getByRole("button", { name: "Submit to daily drop" });
    expect(submitButton.hasAttribute("disabled")).toBe(true);

    fireEvent.change(select, { target: { value: "game-1" } });
    expect(submitButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(submitButton);

    await screen.findByText(/Submitted "Samosas Catcher" to today's theme\./);
    await screen.findByText("Late Night Samosas");
    expect(screen.getByText("3 entries")).toBeTruthy();

    const submitRequest = mock.requests.find((request) =>
      request.url.endsWith("/submit"),
    );
    expect(submitRequest?.method).toBe("POST");
    expect(submitRequest?.body).toEqual({ game_id: "game-1" });
    expect(submitRequest?.headers.get("Authorization")).toBe("Bearer daily-jwt");
    expect(
      mock.requests.some(
        (request) =>
          request.method === "GET" && request.url === "/api/arcade/daily/2026-12-29",
      ),
    ).toBe(true);
  });

  test("signed-in user with no published games sees guidance links", async () => {
    const mock = mockFetch(() => publishedGamesResponse([]));
    restoreFetch = mock.restore;

    render(
      <DailyView board={makeBoard()} signedIn today="2026-12-29" getToken={getToken} />,
    );
    await screen.findByText("No published games yet.");
    expect(screen.getByRole("link", { name: "Go to dashboard" }).getAttribute("href")).toBe(
      "/dashboard",
    );
    const studioLinks = screen.getAllByRole("link", { name: /Open play studio/ });
    expect(studioLinks.some((link) => link.getAttribute("href") === "/play")).toBe(true);
  });

  test("past dates show closed voting and submissions with date navigation", () => {
    const mock = mockFetch(() => jsonResponse({ detail: "unexpected" }, 500));
    restoreFetch = mock.restore;
    render(
      <DailyView
        board={makeBoard({ date: "2026-12-28", voting_open: false })}
        signedIn
        today="2026-12-29"
        getToken={getToken}
      />,
    );

    expect(screen.getByText("Voting closed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Vote for/ })).toBeNull();
    expect(screen.getByText(/Submissions and voting are closed for this date/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open today's board" }).getAttribute("href")).toBe(
      "/daily",
    );
    expect(screen.getByRole("link", { name: "Today's theme" }).getAttribute("href")).toBe(
      "/daily",
    );
    expect(screen.getByRole("link", { name: "Next day" }).getAttribute("href")).toBe(
      "/daily?date=2026-12-29",
    );
    expect(screen.getByRole("link", { name: "Previous day" }).getAttribute("href")).toBe(
      "/daily?date=2026-12-27",
    );
    expect(mock.requests).toHaveLength(0);
  });

  test("vote conflicts surface as an alert", async () => {
    const mock = mockFetch((request) => {
      if (request.url.startsWith("/api/arcade/games?")) {
        return publishedGamesResponse([makeOwnedGame()]);
      }
      return jsonResponse({ detail: "You cannot vote for your own game." }, 400);
    });
    restoreFetch = mock.restore;

    render(
      <DailyView board={makeBoard()} signedIn today="2026-12-29" getToken={getToken} />,
    );
    await screen.findByRole("option", { name: "Samosas Catcher · Catcher" });
    fireEvent.click(screen.getByRole("button", { name: "Vote for Samosas Catcher" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("You cannot vote for your own game.");
  });

  test("submit conflicts surface as an alert", async () => {
    const mock = mockFetch((request) => {
      if (request.url.startsWith("/api/arcade/games?")) {
        return publishedGamesResponse([makeOwnedGame()]);
      }
      return jsonResponse(
        { detail: "You already submitted a game for this daily theme." },
        409,
      );
    });
    restoreFetch = mock.restore;

    render(
      <DailyView board={makeBoard()} signedIn today="2026-12-29" getToken={getToken} />,
    );
    const select = await screen.findByLabelText("Choose a published game");
    fireEvent.change(select, { target: { value: "game-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit to daily drop" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "You already submitted a game for this daily theme.",
    );
  });
});
