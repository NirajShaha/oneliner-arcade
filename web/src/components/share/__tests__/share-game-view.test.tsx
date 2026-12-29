import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DEMO_RUNNER_SPEC } from "@/game/demo-specs";
import type { PublicGameRecord } from "@/lib/arcade-api";
import { jsonResponse, mockFetch } from "@/test/mock-fetch";
import { ShareGameView } from "../share-game-view";

const originalRaf = window.requestAnimationFrame;
const originalCancelRaf = window.cancelAnimationFrame;
let restoreFetch: (() => void) | null = null;
const getToken = async (): Promise<string> => "share-jwt";

function makeGame(overrides: Partial<PublicGameRecord> = {}): PublicGameRecord {
  return {
    slug: "rooftop-rickshaw-run-1234abcd",
    title: "Rooftop Rickshaw Run",
    tagline: "Jump crates and pigeons. Grab chai on the way.",
    template: "runner",
    spec: DEMO_RUNNER_SPEC,
    creator_name: "Asha",
    plays: 12,
    likes: 3,
    parent_slug: null,
    derivation: null,
    published_at: "2026-12-29T10:00:00Z",
    created_at: "2026-12-29T09:00:00Z",
    ...overrides,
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

describe("ShareGameView public page", () => {
  test("renders cabinet details, signed-out actions and records the first play once", async () => {
    const mock = mockFetch((request) => {
      if (request.url.endsWith("/play")) {
        return jsonResponse({ slug: "rooftop-rickshaw-run-1234abcd", plays: 13 });
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    restoreFetch = mock.restore;
    render(<ShareGameView game={makeGame()} signedIn={false} getToken={getToken} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Rooftop Rickshaw Run" }),
    ).toBeTruthy();
    expect(screen.getByText("Jump crates and pigeons. Grab chai on the way.")).toBeTruthy();
    expect(screen.getByText("Runner")).toBeTruthy();
    expect(screen.getByText("Asha")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText(/Free · no login to play/)).toBeTruthy();

    const likeLink = screen.getByLabelText("Sign in to like this game");
    expect(likeLink.getAttribute("href")).toBe(
      "/login?next=%2Fg%2Frooftop-rickshaw-run-1234abcd",
    );
    const remixLink = screen.getByLabelText("Sign in to remix this game");
    expect(remixLink.getAttribute("href")).toBe(
      "/login?next=%2Fg%2Frooftop-rickshaw-run-1234abcd",
    );
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
    expect(screen.getByRole("link", { name: "Create a game" }).getAttribute("href")).toBe(
      "/register",
    );
    expect(screen.getByText(/Sign in to like, remix and save games/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    await screen.findByText("13");
    expect(mock.requests).toHaveLength(1);
    expect(mock.requests[0]?.method).toBe("POST");
    expect(mock.requests[0]?.url).toBe(
      "/api/arcade/share/games/rooftop-rickshaw-run-1234abcd/play",
    );
    expect(mock.requests[0]?.headers.get("Authorization")).toBeNull();

    // Pause + Restart starts a new round but does not record another play.
    fireEvent.click(screen.getByLabelText("Pause game"));
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    await waitFor(() => {
      expect(screen.queryByText("Paused")).toBeNull();
    });
    expect(mock.requests).toHaveLength(1);
  });

  test("signed-in user can like and unlike with live counts", async () => {
    let liked = false;
    const mock = mockFetch((request) => {
      if (request.url.endsWith("/like")) {
        liked = !liked;
        return jsonResponse({
          slug: "rooftop-rickshaw-run-1234abcd",
          liked,
          likes: liked ? 4 : 3,
        });
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    restoreFetch = mock.restore;
    render(<ShareGameView game={makeGame()} signedIn getToken={getToken} />);

    const likeButton = screen.getByRole("button", { name: "Like" });
    expect(likeButton.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(likeButton);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Liked" }).getAttribute("aria-pressed")).toBe(
        "true",
      );
    });
    expect(screen.getByText("4")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open play studio" }).getAttribute("href")).toBe(
      "/play",
    );
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe(
      "/dashboard",
    );

    fireEvent.click(screen.getByRole("button", { name: "Liked" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Like" }).getAttribute("aria-pressed")).toBe(
        "false",
      );
    });
    expect(screen.getByText("3")).toBeTruthy();
    expect(mock.requests).toHaveLength(2);
    expect(mock.requests[0]?.headers.get("Authorization")).toBe("Bearer share-jwt");
    expect(mock.requests[0]?.url).toBe(
      "/api/arcade/share/games/rooftop-rickshaw-run-1234abcd/like",
    );
  });

  test("signed-in user can remix and sees parent lineage links", async () => {
    const mock = mockFetch((request) => {
      if (request.url.endsWith("/remix")) {
        return jsonResponse(
          {
            id: "copy-1",
            slug: "rooftop-rickshaw-run-copy",
            status: "draft",
            title: "Rooftop Rickshaw Run Remix",
          },
          201,
        );
      }
      return jsonResponse({ detail: "not found" }, 404);
    });
    restoreFetch = mock.restore;
    render(
      <ShareGameView
        game={makeGame({
          slug: "remix-slug-9999",
          parent_slug: "original-parent",
          derivation: "remix",
        })}
        signedIn
        getToken={getToken}
      />,
    );

    expect(screen.getByText("remix")).toBeTruthy();
    const lineage = screen.getByRole("link", { name: "the original cabinet" });
    expect(lineage.getAttribute("href")).toBe("/g/original-parent");
    expect(screen.getByText(/Remixed from/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await screen.findByText("Remix saved to your drafts: Rooftop Rickshaw Run Remix");
    expect(mock.requests).toHaveLength(1);
    expect(mock.requests[0]?.method).toBe("POST");
    expect(mock.requests[0]?.url).toBe(
      "/api/arcade/share/games/remix-slug-9999/remix",
    );
    expect(mock.requests[0]?.headers.get("Authorization")).toBe("Bearer share-jwt");
  });

  test("shows action errors as alerts instead of crashing", async () => {
    const mock = mockFetch(() =>
      jsonResponse({ detail: "Remix failed for now." }, 500),
    );
    restoreFetch = mock.restore;
    render(<ShareGameView game={makeGame()} signedIn getToken={getToken} />);
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Remix failed for now.");
  });

  test("tweak lineage label and record-play failure can retry on next start", async () => {
    let playCalls = 0;
    const mock = mockFetch(() => {
      playCalls += 1;
      if (playCalls === 1) {
        return jsonResponse({ detail: "temporary outage" }, 503);
      }
      return jsonResponse({ slug: "rooftop-rickshaw-run-1234abcd", plays: 14 });
    });
    restoreFetch = mock.restore;
    render(
      <ShareGameView
        game={makeGame({ parent_slug: "parent-two", derivation: "tweak" })}
        signedIn={false}
      />,
    );
    expect(screen.getByText(/Tweaked from/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    await waitFor(() => {
      expect(playCalls).toBe(1);
    });
    fireEvent.click(screen.getByLabelText("Pause game"));
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    await waitFor(() => {
      expect(playCalls).toBe(2);
    });
    await screen.findByText("14");
  });
});
