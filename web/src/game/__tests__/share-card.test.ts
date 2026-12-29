import { afterEach, describe, expect, test } from "bun:test";

import { createFakeCanvasContext, type FakeCanvasContext } from "@/test/fake-canvas";
import {
  DEMO_CATCHER_SPEC,
  DEMO_MATCH_SPEC,
  DEMO_RUNNER_SPEC,
  DEMO_WHACK_SPEC,
} from "../demo-specs";
import {
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  createShareCardCanvas,
  downloadShareCard,
  renderShareCard,
  shareCardFilename,
  wrapShareCardText,
} from "../share-card";
import type { GameSpec } from "../spec";

const ALL_SPECS: GameSpec[] = [
  DEMO_CATCHER_SPEC,
  DEMO_RUNNER_SPEC,
  DEMO_WHACK_SPEC,
  DEMO_MATCH_SPEC,
];

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const originalToBlob = HTMLCanvasElement.prototype.toBlob;
const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const originalAnchorClick = HTMLAnchorElement.prototype.click;

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  HTMLCanvasElement.prototype.toBlob = originalToBlob;
  HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  HTMLAnchorElement.prototype.click = originalAnchorClick;
});

function installFakeCanvasContext(): { current: () => FakeCanvasContext | null } {
  let fake: FakeCanvasContext | null = null;
  HTMLCanvasElement.prototype.getContext = function getContext(
    this: HTMLCanvasElement,
    contextId: string,
  ) {
    if (contextId !== "2d") return null;
    fake = createFakeCanvasContext();
    return fake.ctx;
  } as typeof HTMLCanvasElement.prototype.getContext;
  return { current: () => fake };
}

describe("shareCardFilename", () => {
  test("slugifies titles into a readable PNG filename", () => {
    expect(shareCardFilename(DEMO_CATCHER_SPEC)).toBe(
      "samosas-in-the-sky-oneliner-arcade-card.png",
    );
    expect(shareCardFilename(DEMO_MATCH_SPEC)).toBe(
      "chai-memory-match-oneliner-arcade-card.png",
    );
    expect(
      shareCardFilename({
        ...DEMO_WHACK_SPEC,
        title: "Café Chaos & Co!!!",
      }),
    ).toBe("cafe-chaos-co-oneliner-arcade-card.png");
    expect(shareCardFilename({ ...DEMO_WHACK_SPEC, title: "***" })).toBe(
      "game-oneliner-arcade-card.png",
    );
    const long = shareCardFilename({
      ...DEMO_WHACK_SPEC,
      title: "A Very Long Game Title That Goes On And On Forever",
    });
    expect(long.endsWith("-oneliner-arcade-card.png")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(48 + "-oneliner-arcade-card.png".length);
    expect(long).not.toContain("--");
  });
});

describe("wrapShareCardText", () => {
  test("keeps short lines intact and wraps at word boundaries", () => {
    const fake = createFakeCanvasContext();
    fake.ctx.font = "600 20px monospace";
    expect(wrapShareCardText(fake.ctx, "", 300, 2)).toEqual([]);
    expect(wrapShareCardText(fake.ctx, "Short title", 300, 2)).toEqual(["Short title"]);
    const lines = wrapShareCardText(
      fake.ctx,
      "This is a much longer tagline that cannot fit on one single line",
      240,
      3,
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.length).toBeLessThanOrEqual(3);
    for (const line of lines) expect(line.length).toBeGreaterThan(0);
  });

  test("adds an ellipsis when the text overflows the line budget", () => {
    const fake = createFakeCanvasContext();
    fake.ctx.font = "600 20px monospace";
    const lines = wrapShareCardText(
      fake.ctx,
      "one two three four five six seven eight nine ten eleven twelve",
      120,
      2,
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]?.endsWith("...")).toBe(true);
  });
});

describe("renderShareCard", () => {
  test("exports a 1200x630 canvas", () => {
    expect(SHARE_CARD_WIDTH).toBe(1200);
    expect(SHARE_CARD_HEIGHT).toBe(630);
  });

  test("draws brand, title, tagline, template badge, footer and sprites for all four templates", () => {
    for (const spec of ALL_SPECS) {
      const before = JSON.stringify(spec);
      const fake = createFakeCanvasContext();
      renderShareCard(fake.ctx, spec, { score: 120, status: "won" });
      expect(JSON.stringify(spec)).toBe(before);

      expect(fake.calls.some((call) => call.name === "clearRect")).toBe(false);
      expect(fake.calls[0]).toEqual({
        name: "fillRect",
        args: [0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT],
      });
      const texts = fake.textCalls.map((call) => call.text);
      const joined = texts.join(" ");
      expect(texts).toContain("ONE LINE ARCADE");
      expect(texts).toContain("PLAYABLE PROMPT GAME");
      expect(texts).toContain("ROUND CLEARED · 120 PTS");
      expect(texts).toContain("TYPE IT. PLAY IT. SHARE IT.");
      expect(texts).toContain("FIXED CANVAS 2D · NO GENERATED CODE");
      expect(joined).toContain(
        `${spec.template.toUpperCase()} · 480×360 CANVAS`,
      );
      expect(joined).toContain(spec.title.split(" ")[0]);
      expect(fake.translateCalls.length).toBeGreaterThanOrEqual(3);
      expect(fake.calls.filter((call) => call.name === "quadraticCurveTo").length).toBeGreaterThan(0);
      expect(fake.gradientStops).toHaveLength(0);
    }
  });

  test("pill copy reflects ready, playing, paused and lost states", () => {
    const cases: Array<{ options: { score?: number; status?: "ready" | "playing" | "paused" | "lost" }; expected: string }> = [
      { options: {}, expected: "PLAYABLE IN YOUR BROWSER" },
      { options: { status: "ready" }, expected: "PLAYABLE IN YOUR BROWSER" },
      { options: { status: "playing", score: 40 }, expected: "SCORE 40 PTS" },
      { options: { status: "paused", score: 75 }, expected: "SCORE 75 PTS" },
      { options: { status: "lost", score: 0 }, expected: "ROUND OVER · 0 PTS" },
    ];
    for (const item of cases) {
      const fake = createFakeCanvasContext();
      renderShareCard(fake.ctx, DEMO_RUNNER_SPEC, item.options);
      expect(fake.textCalls.some((call) => call.text === item.expected)).toBe(true);
    }
  });

  test("handles optional arrays missing (no bombs, no collectibles)", () => {
    const noBombs: GameSpec = { ...DEMO_WHACK_SPEC, bombs: [] };
    const noCollectibles: GameSpec = { ...DEMO_RUNNER_SPEC, collectibles: [] };
    const shortMatch: GameSpec = {
      ...DEMO_MATCH_SPEC,
      card_pairs: 4,
      card_items: DEMO_MATCH_SPEC.card_items.slice(0, 1),
    };
    for (const spec of [noBombs, noCollectibles, shortMatch]) {
      const fake = createFakeCanvasContext();
      expect(() => renderShareCard(fake.ctx, spec)).not.toThrow();
      expect(fake.translateCalls.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("createShareCardCanvas and downloadShareCard", () => {
  test("creates a 1200x630 canvas and renders into it", () => {
    const fake = installFakeCanvasContext();
    const canvas = createShareCardCanvas(
      DEMO_CATCHER_SPEC,
      { score: 50, status: "playing" },
      document,
    );
    expect(canvas.width).toBe(1200);
    expect(canvas.height).toBe(630);
    expect(fake.current()?.textCalls.some((call) => call.text === "ONE LINE ARCADE")).toBe(true);
    expect(fake.current()?.textCalls.some((call) => call.text === "SCORE 50 PTS")).toBe(true);
  });

  test("throws a clear error when Canvas 2D is unavailable", () => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    expect(() => createShareCardCanvas(DEMO_CATCHER_SPEC, {}, document)).toThrow(
      "Canvas 2D is not available",
    );
  });

  test("downloads a blob PNG via a temporary anchor and returns the filename", async () => {
    installFakeCanvasContext();
    const blob = new Blob(["png-bytes"], { type: "image/png" });
    HTMLCanvasElement.prototype.toBlob = function toBlob(
      callback: BlobCallback,
      type?: string,
    ) {
      expect(type).toBe("image/png");
      callback(blob);
    };
    const created = { url: "" };
    URL.createObjectURL = () => {
      created.url = "blob:share-card-test";
      return created.url;
    };
    URL.revokeObjectURL = () => undefined;
    const downloads: Array<{ download: string; href: string; rel: string; inDom: boolean }> = [];
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      downloads.push({
        download: this.download,
        href: this.href,
        rel: this.rel,
        inDom: this.isConnected,
      });
    };

    const filename = await downloadShareCard(
      DEMO_RUNNER_SPEC,
      { score: 90, status: "playing" },
      document,
    );
    expect(filename).toBe("rooftop-rickshaw-run-oneliner-arcade-card.png");
    expect(created.url).toBe("blob:share-card-test");
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toEqual({
      download: filename,
      href: "blob:share-card-test",
      rel: "noopener",
      inDom: true,
    });
    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
  });

  test("falls back to a data URL when toBlob is missing or throws", async () => {
    installFakeCanvasContext();
    HTMLCanvasElement.prototype.toBlob = undefined as unknown as typeof HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
      return "data:image/png;base64,ZmFrZQ==";
    };
    URL.createObjectURL = () => {
      throw new Error("createObjectURL should not be used without a blob");
    };
    const downloads: string[] = [];
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      downloads.push(this.href);
    };
    const filename = await downloadShareCard(DEMO_WHACK_SPEC, {}, document);
    expect(filename).toBe("whack-the-monday-blues-oneliner-arcade-card.png");
    expect(downloads).toEqual(["data:image/png;base64,ZmFrZQ=="]);

    // toBlob throwing also falls back cleanly.
    downloads.length = 0;
    HTMLCanvasElement.prototype.toBlob = function toBlob() {
      throw new Error("blob failed");
    } as unknown as typeof HTMLCanvasElement.prototype.toBlob;
    const second = await downloadShareCard(DEMO_WHACK_SPEC, {}, document);
    expect(second).toBe(filename);
    expect(downloads).toEqual(["data:image/png;base64,ZmFrZQ=="]);
  });
});
