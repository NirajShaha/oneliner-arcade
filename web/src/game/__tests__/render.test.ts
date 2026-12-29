import { describe, expect, test } from "bun:test";

import { createFakeCanvasContext } from "@/test/fake-canvas";
import {
  DEMO_CATCHER_SPEC,
  DEMO_MATCH_SPEC,
  DEMO_RUNNER_SPEC,
  DEMO_WHACK_SPEC,
} from "../demo-specs";
import {
  renderCatcher,
  renderGame,
  renderMatch,
  renderRunner,
  renderWhack,
  withAlpha,
} from "../render";
import {
  GROUND_Y,
  PLAYER_X,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  createCatcherState,
  createMatchState,
  createRunnerState,
  createWhackState,
  whackSlotCenter,
} from "../simulation";
import type {
  SpriteAccessory,
  SpriteExpression,
  SpriteShape,
  SpriteSpec,
} from "../spec";
import { drawSprite } from "../sprites";

const SHAPES: SpriteShape[] = ["circle", "square", "triangle", "diamond", "star", "blob"];
const ACCESSORIES: SpriteAccessory[] = [
  "none",
  "hat",
  "crown",
  "sunglasses",
  "antenna",
  "scarf",
  "fin",
];
const EXPRESSIONS: SpriteExpression[] = [
  "happy",
  "determined",
  "sleepy",
  "surprised",
  "grin",
];

function sprite(overrides: Partial<SpriteSpec> = {}): SpriteSpec {
  return {
    shape: "circle",
    color: "#112233",
    accent_color: "#445566",
    accessory: "none",
    expression: "happy",
    label: null,
    ...overrides,
  };
}

function callNames(calls: Array<{ name: string }>): string[] {
  return calls.map((call) => call.name);
}

describe("withAlpha", () => {
  test("converts 6-digit hex to rgba and passes through other formats", () => {
    expect(withAlpha("#D4FF3F", 0.5)).toBe("rgba(212, 255, 63, 0.5)");
    expect(withAlpha("#000000", 1)).toBe("rgba(0, 0, 0, 1)");
    expect(withAlpha("d4ff3f", 0.2)).toBe("rgba(212, 255, 63, 0.2)");
    expect(withAlpha("#fff", 0.5)).toBe("#fff");
    expect(withAlpha("red", 0.5)).toBe("red");
    expect(withAlpha("rgba(1,2,3,1)", 0.5)).toBe("rgba(1,2,3,1)");
  });
});

describe("drawSprite", () => {
  test("draws every shape with fill, stroke and a closed path", () => {
    for (const shape of SHAPES) {
      const fake = createFakeCanvasContext();
      drawSprite(fake.ctx, sprite({ shape }), 100, 120, 30);
      const names = callNames(fake.calls);
      expect(names).toContain("beginPath");
      expect(names).toContain("closePath");
      expect(names).toContain("fill");
      expect(names).toContain("stroke");
      expect(fake.translateCalls).toEqual([[100, 120]]);
      expect(fake.calls.filter((call) => call.name === "save")).toHaveLength(1);
      expect(fake.calls.filter((call) => call.name === "restore")).toHaveLength(1);
      if (shape === "circle") expect(names).toContain("arc");
      if (shape === "square") expect(names).toContain("rect");
      if (shape === "triangle" || shape === "diamond") expect(names).toContain("lineTo");
      if (shape === "star" || shape === "blob") {
        expect(fake.calls.filter((call) => call.name === "lineTo").length).toBeGreaterThan(5);
      }
    }
  });

  test("draws every accessory and expression without throwing", () => {
    for (const accessory of ACCESSORIES) {
      for (const expression of EXPRESSIONS) {
        const fake = createFakeCanvasContext();
        drawSprite(fake.ctx, sprite({ accessory, expression }), 50, 60, 36);
        expect(callNames(fake.calls)).toContain("fill");
        expect(callNames(fake.calls)).toContain("stroke");
      }
    }
  });

  test("specific accessories use their expected primitives", () => {
    const hat = createFakeCanvasContext();
    drawSprite(hat.ctx, sprite({ accessory: "hat" }), 0, 0, 30);
    expect(callNames(hat.calls)).toContain("strokeRect");

    const sunglasses = createFakeCanvasContext();
    drawSprite(sunglasses.ctx, sprite({ accessory: "sunglasses" }), 0, 0, 30);
    expect(
      sunglasses.calls.filter((call) => call.name === "strokeRect").length,
    ).toBe(2);

    const crown = createFakeCanvasContext();
    drawSprite(crown.ctx, sprite({ accessory: "crown" }), 0, 0, 30);
    expect(callNames(crown.calls)).toContain("closePath");

    const antenna = createFakeCanvasContext();
    drawSprite(antenna.ctx, sprite({ accessory: "antenna" }), 0, 0, 30);
    expect(antenna.calls.filter((call) => call.name === "arc").length).toBeGreaterThan(0);

    const scarf = createFakeCanvasContext();
    drawSprite(scarf.ctx, sprite({ accessory: "scarf" }), 0, 0, 30);
    expect(scarf.calls.filter((call) => call.name === "fillRect").length).toBe(1);

    const fin = createFakeCanvasContext();
    drawSprite(fin.ctx, sprite({ accessory: "fin" }), 0, 0, 30);
    expect(callNames(fin.calls)).toContain("stroke");
  });

  test("different expressions produce different face paths", () => {
    const recordings = EXPRESSIONS.map((expression) => {
      const fake = createFakeCanvasContext();
      drawSprite(fake.ctx, sprite({ expression }), 0, 0, 30);
      return fake.calls
        .filter((call) => call.name !== "save" && call.name !== "restore")
        .map((call) => `${call.name}:${JSON.stringify(call.args)}`)
        .join("|");
    });
    expect(new Set(recordings).size).toBe(EXPRESSIONS.length);
  });

  test("applies rotation and alpha, and resets defaults", () => {
    const rotated = createFakeCanvasContext();
    drawSprite(rotated.ctx, sprite(), 10, 20, 30, { rotation: 0.5, alpha: 0.4 });
    expect(rotated.calls).toContainEqual({ name: "rotate", args: [0.5] });
    expect(rotated.ctx.globalAlpha).toBe(0.4);

    const plain = createFakeCanvasContext();
    drawSprite(plain.ctx, sprite(), 10, 20, 30);
    expect(callNames(plain.calls)).not.toContain("rotate");
    expect(plain.ctx.globalAlpha).toBe(1);
  });

  test("draws labels only when requested", () => {
    const hidden = createFakeCanvasContext();
    drawSprite(hidden.ctx, sprite({ label: "Milo" }), 0, 0, 30);
    expect(hidden.textCalls).toHaveLength(0);

    const visible = createFakeCanvasContext();
    drawSprite(visible.ctx, sprite({ label: "Milo" }), 40, 50, 30, {
      showLabel: true,
      labelColor: "#abcdef",
    });
    expect(visible.textCalls).toHaveLength(2);
    expect(visible.textCalls[0]).toEqual({
      name: "strokeText",
      text: "Milo",
      x: 40,
      y: 50 + 15 + 4.2,
    });
    expect(visible.textCalls[1]?.name).toBe("fillText");
    expect(visible.ctx.fillStyle).toBe("#abcdef");
    expect(visible.ctx.font).toContain("600 9px");
    expect(visible.ctx.textAlign).toBe("center");

    const override = createFakeCanvasContext();
    drawSprite(override.ctx, sprite({ label: "Milo" }), 0, 0, 30, {
      showLabel: true,
      labelText: "Leader",
    });
    expect(override.textCalls.map((call) => call.text)).toEqual(["Leader", "Leader"]);

    const noLabel = createFakeCanvasContext();
    drawSprite(noLabel.ctx, sprite({ label: null }), 0, 0, 30, { showLabel: true });
    expect(noLabel.textCalls).toHaveLength(0);
  });
});

describe("renderCatcher", () => {
  function makeState() {
    const state = createCatcherState(DEMO_CATCHER_SPEC, () => 0.5);
    state.status = "playing";
    state.elapsedMs = 1200;
    state.playerX = 250;
    state.score = 20;
    state.items = [
      {
        id: 1,
        kind: "good",
        goodIndex: 0,
        badIndex: 0,
        x: 120,
        y: 90,
        vy: 100,
        wobble: 0,
        rotation: 0.2,
      },
      {
        id: 2,
        kind: "bad",
        goodIndex: 0,
        badIndex: 0,
        x: 360,
        y: 150,
        vy: 100,
        wobble: 1,
        rotation: -0.3,
      },
    ];
    return state;
  }

  test("draws sky, items with labels, basket and player without mutating state", () => {
    const state = makeState();
    const before = JSON.stringify(state);
    const fake = createFakeCanvasContext();
    renderCatcher(fake.ctx, DEMO_CATCHER_SPEC, state);

    expect(JSON.stringify(state)).toBe(before);
    expect(fake.calls.some((call) => call.name === "createLinearGradient")).toBe(true);
    expect(fake.gradientStops.map((stop) => stop.color)).toEqual([
      withAlpha(DEMO_CATCHER_SPEC.palette.background, 0),
      withAlpha(DEMO_CATCHER_SPEC.palette.primary, 0.16),
    ]);
    expect(fake.calls.filter((call) => call.name === "fillRect")[0]).toEqual({
      name: "fillRect",
      args: [0, 0, WORLD_WIDTH, WORLD_HEIGHT],
    });
    expect(fake.calls.filter((call) => call.name === "createLinearGradient")).toHaveLength(1);

    const labels = fake.textCalls.map((call) => call.text);
    expect(labels).toContain("Samosa");
    expect(labels).toContain("Chilli Bomb");

    // Items and player are drawn with translate.
    expect(fake.translateCalls).toContainEqual([120, 90]);
    expect(fake.translateCalls).toContainEqual([360, 150]);
    expect(fake.translateCalls.at(-1)).toEqual([250, WORLD_HEIGHT - 38 - 28]);
    expect(fake.calls.filter((call) => call.name === "rotate").map((call) => call.args[0])).toEqual([
      0.2,
      -0.3,
    ]);
  });

  test("slow effect adds a full-screen tint overlay", () => {
    const normal = makeState();
    const normalFake = createFakeCanvasContext();
    renderCatcher(normalFake.ctx, DEMO_CATCHER_SPEC, normal);
    const normalRects = normalFake.calls.filter((call) => call.name === "fillRect").length;

    const slowed = makeState();
    slowed.slowMs = 1000;
    const slowedFake = createFakeCanvasContext();
    renderCatcher(slowedFake.ctx, DEMO_CATCHER_SPEC, slowed);
    const slowedRects = slowedFake.calls.filter((call) => call.name === "fillRect");

    expect(slowedRects.length).toBe(normalRects + 1);
    expect(slowedRects.some((call) => call.args.join(",") === `0,0,${WORLD_WIDTH},${WORLD_HEIGHT}`)).toBe(
      true,
    );
  });

  test("draws an empty sky when no items are active", () => {
    const state = createCatcherState(DEMO_CATCHER_SPEC, () => 0.5);
    const fake = createFakeCanvasContext();
    renderCatcher(fake.ctx, DEMO_CATCHER_SPEC, state);
    expect(fake.textCalls).toHaveLength(0);
    expect(fake.translateCalls).toHaveLength(1);
    expect(fake.translateCalls[0]?.[0]).toBe(WORLD_WIDTH / 2);
  });
});

describe("renderRunner", () => {
  function makeState() {
    const state = createRunnerState(DEMO_RUNNER_SPEC, () => 0.5);
    state.status = "playing";
    state.elapsedMs = 1000;
    state.jumpOffset = 30;
    state.obstacles = [
      { id: 1, obstacleIndex: 0, kind: "ground", x: 300 },
      { id: 2, obstacleIndex: 1, kind: "flying", x: 380 },
    ];
    state.collectibles = [{ id: 3, collectibleIndex: 0, x: 200, bob: 0.5 }];
    return state;
  }

  test("draws parallax skyline, ground, obstacles, collectible and player", () => {
    const state = makeState();
    const before = JSON.stringify(state);
    const fake = createFakeCanvasContext();
    renderRunner(fake.ctx, DEMO_RUNNER_SPEC, state);
    expect(JSON.stringify(state)).toBe(before);

    expect(fake.gradientStops.map((stop) => stop.color)).toEqual([
      withAlpha(DEMO_RUNNER_SPEC.palette.background, 0),
      withAlpha(DEMO_RUNNER_SPEC.palette.accent, 0.14),
    ]);

    // Collectible, two obstacles, then the player.
    expect(fake.translateCalls).toHaveLength(4);
    const xs = fake.translateCalls.map(([x]) => x);
    expect(xs).toContain(200);
    expect(xs).toContain(300);
    expect(xs).toContain(380);
    expect(fake.translateCalls.at(-1)).toEqual([
      PLAYER_X,
      GROUND_Y - 23 - state.jumpOffset,
    ]);
    expect(fake.calls.filter((call) => call.name === "ellipse")).toHaveLength(2);
    expect(fake.textCalls).toHaveLength(0);
  });

  test("sliding lowers the sprite and shortens its size", () => {
    const state = makeState();
    state.slideMs = 200;
    state.jumpOffset = 0;
    const fake = createFakeCanvasContext();
    renderRunner(fake.ctx, DEMO_RUNNER_SPEC, state);
    expect(fake.translateCalls.at(-1)).toEqual([PLAYER_X, GROUND_Y - 17]);
    const rotateCall = fake.calls.find((call) => call.name === "rotate");
    expect(rotateCall?.args[0]).toBeCloseTo(-0.2, 5);
  });

  test("invulnerability blinks the player alpha", () => {
    const state = makeState();
    state.invulnMs = 90;
    const fake = createFakeCanvasContext();
    renderRunner(fake.ctx, DEMO_RUNNER_SPEC, state);
    expect(fake.ctx.globalAlpha).toBe(0.35);

    const stateVisible = makeState();
    stateVisible.invulnMs = 80;
    const visible = createFakeCanvasContext();
    renderRunner(visible.ctx, DEMO_RUNNER_SPEC, stateVisible);
    expect(visible.ctx.globalAlpha).toBe(1);
  });

  test("parallax offsets change as time advances", () => {
    const early = makeState();
    early.elapsedMs = 0;
    early.obstacles = [];
    early.collectibles = [];
    const earlyFake = createFakeCanvasContext();
    renderRunner(earlyFake.ctx, DEMO_RUNNER_SPEC, early);

    const later = makeState();
    later.elapsedMs = 2500;
    later.obstacles = [];
    later.collectibles = [];
    const laterFake = createFakeCanvasContext();
    renderRunner(laterFake.ctx, DEMO_RUNNER_SPEC, later);

    const earlyRects = earlyFake.calls
      .filter((call) => call.name === "fillRect")
      .map((call) => call.args.join(","));
    const laterRects = laterFake.calls
      .filter((call) => call.name === "fillRect")
      .map((call) => call.args.join(","));
    expect(laterRects).not.toEqual(earlyRects);
  });
});

describe("renderWhack", () => {
  function makeState() {
    const state = createWhackState(DEMO_WHACK_SPEC, () => 0.5);
    state.status = "playing";
    state.elapsedMs = 0;
    state.cursor = 4;
    state.entities = [
      {
        id: 1,
        slot: 0,
        kind: "target",
        targetIndex: 0,
        bombIndex: 0,
        remainingMs: 550,
        wobble: 0,
      },
      {
        id: 2,
        slot: 4,
        kind: "bomb",
        targetIndex: 0,
        bombIndex: 0,
        remainingMs: 275,
        wobble: 0,
      },
    ];
    return state;
  }

  test("draws grid holes, slot numbers, cursor, entities with labels and mascot", () => {
    const state = makeState();
    const before = JSON.stringify(state);
    const fake = createFakeCanvasContext();
    renderWhack(fake.ctx, DEMO_WHACK_SPEC, state);
    expect(JSON.stringify(state)).toBe(before);

    expect(fake.gradientStops.map((stop) => stop.color)).toEqual([
      withAlpha(DEMO_WHACK_SPEC.palette.background, 0),
      withAlpha(DEMO_WHACK_SPEC.palette.accent, 0.16),
    ]);
    expect(fake.calls.filter((call) => call.name === "ellipse")).toHaveLength(9);
    expect(fake.calls.filter((call) => call.name === "quadraticCurveTo").length).toBeGreaterThan(0);

    const labels = fake.textCalls.map((call) => call.text);
    for (let slot = 1; slot <= 9; slot += 1) expect(labels).toContain(String(slot));
    expect(labels).toContain("Email");
    expect(labels).toContain("Blues Bomb");

    const slot0 = whackSlotCenter(0);
    expect(fake.translateCalls).toContainEqual([slot0.x, slot0.y - 6]);
    expect(fake.translateCalls).toContainEqual([28, 336]);
    // Remaining time bars: one backing bar + one fill per entity.
    expect(fake.calls.filter((call) => call.name === "fillRect").length).toBeGreaterThanOrEqual(4);
  });

  test("draws an empty grid without active entities", () => {
    const state = createWhackState(DEMO_WHACK_SPEC, () => 0.5);
    const fake = createFakeCanvasContext();
    renderWhack(fake.ctx, DEMO_WHACK_SPEC, state);
    expect(fake.calls.filter((call) => call.name === "ellipse")).toHaveLength(9);
    expect(fake.textCalls.some((call) => call.text === "Email")).toBe(false);
    expect(fake.translateCalls).toHaveLength(1);
  });
});

describe("renderMatch", () => {
  test("draws face-down card backs with 1L monograms when ready", () => {
    const state = createMatchState(DEMO_MATCH_SPEC, () => 0.5);
    const before = JSON.stringify(state);
    const fake = createFakeCanvasContext();
    renderMatch(fake.ctx, DEMO_MATCH_SPEC, state);
    expect(JSON.stringify(state)).toBe(before);

    const backCalls = fake.textCalls.filter((call) => call.text === "1L");
    expect(backCalls).toHaveLength(8);
    for (const name of DEMO_MATCH_SPEC.card_items) {
      expect(fake.textCalls.some((call) => call.text === name.name)).toBe(false);
    }
    expect(fake.calls.filter((call) => call.name === "quadraticCurveTo").length).toBeGreaterThan(0);
  });

  test("peek reveals every card face with its sprite and name", () => {
    const state = createMatchState(DEMO_MATCH_SPEC, () => 0.5);
    state.status = "playing";
    state.peekRemainingMs = 1200;
    const before = JSON.stringify(state);
    const fake = createFakeCanvasContext();
    renderMatch(fake.ctx, DEMO_MATCH_SPEC, state);
    expect(JSON.stringify(state)).toBe(before);

    expect(fake.textCalls.some((call) => call.text === "1L")).toBe(false);
    for (const item of DEMO_MATCH_SPEC.card_items) {
      expect(fake.textCalls.filter((call) => call.text === item.name).length).toBe(2);
    }
    // 8 card sprites + mascot sprite translate calls (glows use arcs).
    expect(fake.translateCalls).toHaveLength(9);
  });

  test("matched cards stay face up with a check mark while others stay hidden", () => {
    const state = createMatchState(DEMO_MATCH_SPEC, () => 0.5);
    state.status = "playing";
    state.peekRemainingMs = 0;
    state.cursor = 1;
    const first = state.cards.find((card) => card.itemIndex === 0)!;
    const second = state.cards.filter((card) => card.itemIndex === 0)[1]!;
    first.matched = true;
    first.faceUp = true;
    second.matched = true;
    second.faceUp = true;
    const matchedName = DEMO_MATCH_SPEC.card_items[0]!.name;

    const fake = createFakeCanvasContext();
    renderMatch(fake.ctx, DEMO_MATCH_SPEC, state);
    expect(fake.textCalls.filter((call) => call.text === matchedName)).toHaveLength(2);
    expect(fake.textCalls.filter((call) => call.text === "1L")).toHaveLength(6);
    // Matched cards draw a check mark circle on top of the ring/sprites.
    const arcCount = fake.calls.filter((call) => call.name === "arc").length;
    expect(arcCount).toBeGreaterThan(10);
    expect(fake.translateCalls.at(-1)).toEqual([24, 340]);
  });

  test("renders all 16 cards for eight pairs without leaving the playfield", () => {
    const spec = { ...DEMO_MATCH_SPEC, card_pairs: 8, card_items: Array.from({ length: 8 }, (_, index) => ({
      name: `Card ${index + 1}`,
      sprite: DEMO_MATCH_SPEC.card_items[0]!.sprite,
    })) };
    const state = createMatchState(spec, () => 0.5);
    state.status = "playing";
    state.peekRemainingMs = 1000;
    const fake = createFakeCanvasContext();
    expect(() => renderMatch(fake.ctx, spec, state)).not.toThrow();
    expect(fake.textCalls.some((call) => call.text === "Card 8")).toBe(true);
    expect(fake.calls.filter((call) => call.name === "ellipse")).toHaveLength(0);
  });
});

describe("renderGame", () => {
  test("clears the frame and dispatches to the matching renderer", () => {
    const catcherState = createCatcherState(DEMO_CATCHER_SPEC, () => 0.5);
    const catcherFake = createFakeCanvasContext();
    renderGame(catcherFake.ctx, DEMO_CATCHER_SPEC, catcherState);
    expect(catcherFake.calls[0]).toEqual({
      name: "clearRect",
      args: [0, 0, WORLD_WIDTH, WORLD_HEIGHT],
    });
    expect(catcherFake.gradientStops[0]?.color).toBe(
      withAlpha(DEMO_CATCHER_SPEC.palette.background, 0),
    );

    const runnerState = createRunnerState(DEMO_RUNNER_SPEC, () => 0.5);
    const runnerFake = createFakeCanvasContext();
    renderGame(runnerFake.ctx, DEMO_RUNNER_SPEC, runnerState);
    expect(runnerFake.calls[0]?.name).toBe("clearRect");
    expect(runnerFake.gradientStops[0]?.color).toBe(
      withAlpha(DEMO_RUNNER_SPEC.palette.background, 0),
    );

    const whackState = createWhackState(DEMO_WHACK_SPEC, () => 0.5);
    const whackFake = createFakeCanvasContext();
    renderGame(whackFake.ctx, DEMO_WHACK_SPEC, whackState);
    expect(whackFake.calls[0]?.name).toBe("clearRect");
    expect(whackFake.gradientStops[0]?.color).toBe(
      withAlpha(DEMO_WHACK_SPEC.palette.background, 0),
    );

    const matchState = createMatchState(DEMO_MATCH_SPEC, () => 0.5);
    const matchFake = createFakeCanvasContext();
    renderGame(matchFake.ctx, DEMO_MATCH_SPEC, matchState);
    expect(matchFake.calls[0]?.name).toBe("clearRect");
    expect(matchFake.gradientStops[0]?.color).toBe(
      withAlpha(DEMO_MATCH_SPEC.palette.background, 0),
    );
  });

  test("mismatched spec and state falls back to a plain background", () => {
    const catcherState = createCatcherState(DEMO_CATCHER_SPEC, () => 0.5);
    const fake = createFakeCanvasContext();
    renderGame(fake.ctx, DEMO_RUNNER_SPEC, catcherState);
    expect(fake.calls[0]?.name).toBe("clearRect");
    expect(fake.calls).toContainEqual({
      name: "fillRect",
      args: [0, 0, WORLD_WIDTH, WORLD_HEIGHT],
    });
    expect(fake.gradientStops).toHaveLength(0);
  });
});
