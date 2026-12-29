import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { createFakeCanvasContext, type FakeCanvasContext } from "@/test/fake-canvas";
import {
  DEMO_CATCHER_SPEC,
  DEMO_MATCH_SPEC,
  DEMO_RUNNER_SPEC,
  DEMO_WHACK_SPEC,
} from "@/game/demo-specs";
import {
  GROUND_Y,
  createMatchState,
  createSeededRandom,
  matchCardRect,
} from "@/game/simulation";
import type {
  CatcherGameSpec,
  GameSpec,
  MatchGameSpec,
  RunnerGameSpec,
  WhackGameSpec,
} from "@/game/spec";
import { GamePlayer } from "../game-player";

interface FrameHarness {
  pending: Map<number, FrameRequestCallback>;
  cancelled: number[];
  timestamp: number;
  nextId: number;
}

let frames: FrameHarness;
let contexts: WeakMap<HTMLCanvasElement, FakeCanvasContext>;
let originalRequestAnimationFrame: typeof window.requestAnimationFrame;
let originalCancelAnimationFrame: typeof window.cancelAnimationFrame;
let originalGetContext: typeof HTMLCanvasElement.prototype.getContext;

function runFrame(stepMs: number): void {
  frames.timestamp += stepMs;
  const callbacks = Array.from(frames.pending.values());
  frames.pending.clear();
  for (const callback of callbacks) callback(frames.timestamp);
}

/** Advance the controlled rAF loop inside act() until `ms` elapses or the loop stops. */
function advanceGame(ms: number, stepMs = 50): void {
  act(() => {
    runFrame(0);
  });
  const start = frames.timestamp;
  while (frames.timestamp - start < ms) {
    if (frames.pending.size === 0) break;
    const remaining = ms - (frames.timestamp - start);
    const step = Math.min(stepMs, remaining);
    act(() => {
      runFrame(step);
    });
  }
}

function fakeFor(label: string): FakeCanvasContext {
  const canvas = screen.getByLabelText(label) as HTMLCanvasElement;
  const fake = contexts.get(canvas);
  if (!fake) throw new Error(`No fake canvas context for ${label}`);
  return fake;
}

beforeEach(() => {
  frames = { pending: new Map(), cancelled: [], timestamp: 0, nextId: 1 };
  contexts = new WeakMap();

  originalRequestAnimationFrame = window.requestAnimationFrame;
  originalCancelAnimationFrame = window.cancelAnimationFrame;
  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    const id = frames.nextId;
    frames.nextId += 1;
    frames.pending.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id: number): void => {
    frames.cancelled.push(id);
    frames.pending.delete(id);
  };

  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext(
    this: HTMLCanvasElement,
    contextId: string,
  ) {
    if (contextId !== "2d") return null;
    let fake = contexts.get(this);
    if (!fake) {
      fake = createFakeCanvasContext();
      contexts.set(this, fake);
    }
    return fake.ctx;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

afterEach(() => {
  cleanup();
  window.requestAnimationFrame = originalRequestAnimationFrame;
  window.cancelAnimationFrame = originalCancelAnimationFrame;
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

function renderCatcher(
  overrides: Partial<CatcherGameSpec> = {},
  options: {
    random?: () => number;
    onGameEnd?: (result: { status: "won" | "lost"; score: number }) => void;
  } = {},
) {
  const spec: CatcherGameSpec = { ...DEMO_CATCHER_SPEC, ...overrides };
  const view = render(
    <GamePlayer spec={spec} random={options.random} onGameEnd={options.onGameEnd} />,
  );
  return { spec, view };
}

function renderRunner(
  overrides: Partial<RunnerGameSpec> = {},
  options: {
    random?: () => number;
    onGameEnd?: (result: { status: "won" | "lost"; score: number }) => void;
  } = {},
) {
  const spec: RunnerGameSpec = { ...DEMO_RUNNER_SPEC, ...overrides };
  const view = render(
    <GamePlayer spec={spec} random={options.random} onGameEnd={options.onGameEnd} />,
  );
  return { spec, view };
}

function renderWhack(
  overrides: Partial<WhackGameSpec> = {},
  options: {
    random?: () => number;
    onGameEnd?: (result: { status: "won" | "lost"; score: number }) => void;
  } = {},
) {
  const spec: WhackGameSpec = { ...DEMO_WHACK_SPEC, ...overrides };
  const view = render(
    <GamePlayer spec={spec} random={options.random} onGameEnd={options.onGameEnd} />,
  );
  return { spec, view };
}

function renderMatch(
  overrides: Partial<MatchGameSpec> = {},
  options: {
    random?: () => number;
    onGameEnd?: (result: { status: "won" | "lost"; score: number }) => void;
  } = {},
) {
  const spec: MatchGameSpec = { ...DEMO_MATCH_SPEC, ...overrides };
  const view = render(
    <GamePlayer spec={spec} random={options.random} onGameEnd={options.onGameEnd} />,
  );
  return { spec, view };
}

function sequenceRandom(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[Math.min(index, values.length - 1)] ?? 0.5;
    index += 1;
    return value;
  };
}

/** Give a canvas a 480x360 CSS box so pointer coordinates map 1:1 to world units. */
function useWorldRect(canvas: HTMLCanvasElement): void {
  canvas.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 480,
      height: 360,
      right: 480,
      bottom: 360,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

function clickCanvasAt(canvas: HTMLCanvasElement, x: number, y: number): void {
  fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerId: 1 });
}

describe("GamePlayer ready screens", () => {
  test("Catcher ready screen shows HUD, instructions, controls and initial canvas draw", () => {
    renderCatcher();
    expect(screen.getAllByText("Samosas in the Sky").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Catcher · canvas engine")).toBeTruthy();
    expect(screen.getByText(DEMO_CATCHER_SPEC.instructions)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
    expect(screen.getByLabelText("Samosas in the Sky game canvas")).toBeTruthy();
    expect(screen.getByLabelText("3 lives")).toBeTruthy();
    expect(screen.getByLabelText("Move basket left")).toBeTruthy();
    expect(screen.getByLabelText("Move basket right")).toBeTruthy();
    expect(screen.getByLabelText("Mute game sounds")).toBeTruthy();
    expect(screen.queryByLabelText("Pause game")).toBeNull();
    expect(screen.getByText("SCORE 0000")).toBeTruthy();
    expect(screen.getByText("TIME 0:30")).toBeTruthy();
    expect(screen.getByText(/Catch good items · dodge bad ones · 3 lives/)).toBeTruthy();

    const fake = fakeFor("Samosas in the Sky game canvas");
    expect(fake.calls.some((call) => call.name === "clearRect")).toBe(true);
    expect(fake.calls.some((call) => call.name === "fill")).toBe(true);
    expect(frames.pending.size).toBe(0);
  });

  test("Runner ready screen shows jump/slide controls and runner hint", () => {
    renderRunner();
    expect(screen.getByText("Runner · canvas engine")).toBeTruthy();
    expect(screen.getByText(DEMO_RUNNER_SPEC.instructions)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
    expect(screen.getByLabelText("Jump")).toBeTruthy();
    expect(screen.getByLabelText("Slide")).toBeTruthy();
    expect(screen.queryByLabelText("Move basket left")).toBeNull();
    expect(screen.getByLabelText("3 lives")).toBeTruthy();
    expect(screen.getByText("TIME 0:30")).toBeTruthy();
    expect(
      screen.getByText(/Jump ground obstacles · slide under flying ones · 3 lives/),
    ).toBeTruthy();
  });

  test("unknown templates show the fallback card instead of a canvas", () => {
    const spec = {
      ...DEMO_CATCHER_SPEC,
      template: "mystery",
      title: "Mystery Game",
    } as unknown as GameSpec;
    render(<GamePlayer spec={spec} />);
    expect(screen.getByText("Mystery Game")).toBeTruthy();
    expect(screen.getByText("Canvas engine")).toBeTruthy();
    expect(
      screen.getByText("This game template is not supported by the engine."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play now" })).toBeNull();
    expect(screen.queryByLabelText(/game canvas/)).toBeNull();
  });
});

describe("Catcher gameplay", () => {
  test("Play starts the loop, keyboard moves the basket, p/Escape pause and resume, restart resets", () => {
    renderCatcher({}, { random: createSeededRandom(3) });
    const fake = fakeFor("Samosas in the Sky game canvas");

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.queryByRole("button", { name: "Play now" })).toBeNull();
    expect(screen.getByLabelText("Pause game")).toBeTruthy();
    expect(frames.pending.size).toBe(1);
    expect(fake.calls.filter((call) => call.name === "fill").length).toBeGreaterThan(0);

    advanceGame(1100);
    expect(screen.getByText("TIME 0:29")).toBeTruthy();

    fake.reset();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    advanceGame(300);
    fireEvent.keyUp(window, { key: "ArrowLeft" });
    const movedLeft = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(movedLeft).toBeLessThan(160);
    expect(movedLeft).toBeGreaterThanOrEqual(46);

    fake.reset();
    fireEvent.keyDown(window, { key: "d" });
    advanceGame(300);
    fireEvent.keyUp(window, { key: "d" });
    const movedRight = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(movedRight).toBeGreaterThan(movedLeft + 80);

    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("Take a breath.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restart" })).toBeTruthy();
    expect(frames.pending.size).toBe(0);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Paused")).toBeNull();
    expect(frames.pending.size).toBe(1);

    fireEvent.click(screen.getByLabelText("Pause game"));
    expect(screen.getByText("Paused")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(screen.queryByText("Paused")).toBeNull();
    expect(screen.getByLabelText("Pause game")).toBeTruthy();
    expect(screen.getByText("SCORE 0000")).toBeTruthy();
    expect(screen.getByText("TIME 0:30")).toBeTruthy();
    expect(frames.pending.size).toBe(1);
  });

  test("button holds and canvas drag move the basket", () => {
    renderCatcher({}, { random: createSeededRandom(4) });
    const canvas = screen.getByLabelText("Samosas in the Sky game canvas") as HTMLCanvasElement;
    const fake = fakeFor("Samosas in the Sky game canvas");
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));

    fake.reset();
    const rightButton = screen.getByLabelText("Move basket right");
    fireEvent.pointerDown(rightButton);
    advanceGame(200);
    fireEvent.pointerUp(rightButton);
    const afterRight = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(afterRight).toBeGreaterThan(280);

    fake.reset();
    const leftButton = screen.getByLabelText("Move basket left");
    fireEvent.pointerDown(leftButton);
    advanceGame(200);
    fireEvent.pointerLeave(leftButton);
    const afterLeft = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(afterLeft).toBeLessThan(afterRight - 40);

    fireEvent.pointerDown(leftButton);
    advanceGame(100);
    fireEvent.pointerCancel(leftButton);
    const afterCancel = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(afterCancel).toBeLessThan(afterLeft);

    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 480,
        height: 360,
        right: 480,
        bottom: 360,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    fireEvent.pointerDown(canvas, { clientX: 120, pointerId: 5 });
    fireEvent.pointerMove(canvas, { clientX: 400, pointerId: 5 });
    advanceGame(300);
    const dragged = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(dragged).toBeGreaterThan(300);
    fireEvent.pointerUp(canvas, { pointerId: 5 });
  });

  test("ignores movement keys while typing in an input", () => {
    renderCatcher({}, { random: createSeededRandom(5) });
    const fake = fakeFor("Samosas in the Sky game canvas");
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(100);
    fake.reset();

    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "ArrowLeft" });
    advanceGame(200);
    const x = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(x).toBe(240);
    input.remove();
  });

  test("winning shows the win overlay, reports the result once and supports play again", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    const { spec } = renderCatcher(
      {
        duration_seconds: 1,
        spawn_interval_ms: 5000,
        fall_speed: 1,
        bad_items: [],
      },
      {
        random: createSeededRandom(11),
        onGameEnd: (result) => results.push(result),
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(1300);
    expect(screen.getByText("Round cleared")).toBeTruthy();
    expect(screen.getByText(spec.win_message)).toBeTruthy();
    expect(screen.getByText(/Final score/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(frames.pending.size).toBe(0);
    expect(results).toEqual([{ status: "won", score: 0 }]);

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.queryByText("Round cleared")).toBeNull();
    expect(screen.getByText("TIME 0:01")).toBeTruthy();
    expect(screen.getByText("SCORE 0000")).toBeTruthy();
    expect(frames.pending.size).toBe(1);

    advanceGame(1300);
    expect(results).toEqual([
      { status: "won", score: 0 },
      { status: "won", score: 0 },
    ]);
  });

  test("losing all lives shows the lose overlay and reports the loss", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    const { spec } = renderCatcher(
      {
        lives: 1,
        duration_seconds: 10,
        spawn_interval_ms: 500,
        fall_speed: 8,
        bad_items: [DEMO_CATCHER_SPEC.bad_items[0]!],
      },
      {
        random: () => 0,
        onGameEnd: (result) => results.push(result),
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    advanceGame(2500);
    fireEvent.keyUp(window, { key: "ArrowLeft" });

    expect(screen.getByText("Out of lives")).toBeTruthy();
    expect(screen.getByText(spec.lose_message)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(frames.pending.size).toBe(0);
    expect(results).toEqual([{ status: "lost", score: 0 }]);
  });
});

describe("Runner gameplay", () => {
  test("keyboard jump and slide move the sprite and land/settle again", () => {
    renderRunner(
      { obstacle_interval_ms: 5000, collectibles: [] },
      { random: createSeededRandom(9) },
    );
    const fake = fakeFor("Rooftop Rickshaw Run game canvas");
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByLabelText("Pause game")).toBeTruthy();

    advanceGame(50);
    const groundedY = fake.translateCalls.at(-1)?.[1] ?? 0;
    expect(groundedY).toBeCloseTo(GROUND_Y - 23, 5);

    fake.reset();
    fireEvent.keyDown(window, { key: " " });
    advanceGame(150);
    fireEvent.keyUp(window, { key: " " });
    const jumpY = fake.translateCalls.at(-1)?.[1] ?? groundedY;
    expect(jumpY).toBeLessThan(groundedY - 30);
    expect(screen.getByText("TIME 0:30")).toBeTruthy();

    advanceGame(900);
    expect(fake.translateCalls.at(-1)?.[1]).toBeCloseTo(groundedY, 5);

    fake.reset();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    advanceGame(50);
    fireEvent.keyUp(window, { key: "ArrowDown" });
    expect(fake.translateCalls.at(-1)?.[1]).toBeCloseTo(GROUND_Y - 17, 5);

    advanceGame(700);
    expect(fake.translateCalls.at(-1)?.[1]).toBeCloseTo(groundedY, 5);
  });

  test("touch buttons trigger jump and slide", () => {
    renderRunner(
      { obstacle_interval_ms: 5000, collectibles: [] },
      { random: createSeededRandom(13) },
    );
    const fake = fakeFor("Rooftop Rickshaw Run game canvas");
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);
    const groundedY = fake.translateCalls.at(-1)?.[1] ?? 0;

    fake.reset();
    const jumpButton = screen.getByLabelText("Jump");
    fireEvent.pointerDown(jumpButton);
    advanceGame(100);
    fireEvent.pointerUp(jumpButton);
    expect(fake.translateCalls.at(-1)?.[1]).toBeLessThan(groundedY - 20);
    advanceGame(900);
    expect(fake.translateCalls.at(-1)?.[1]).toBeCloseTo(groundedY, 5);

    fake.reset();
    const slideButton = screen.getByLabelText("Slide");
    fireEvent.pointerDown(slideButton);
    advanceGame(50);
    fireEvent.pointerUp(slideButton);
    expect(fake.translateCalls.at(-1)?.[1]).toBeCloseTo(GROUND_Y - 17, 5);
  });

  test("canvas tap jumps in Runner", () => {
    renderRunner(
      { obstacle_interval_ms: 5000, collectibles: [] },
      { random: createSeededRandom(15) },
    );
    const canvas = screen.getByLabelText("Rooftop Rickshaw Run game canvas");
    const fake = fakeFor("Rooftop Rickshaw Run game canvas");
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);
    const groundedY = fake.translateCalls.at(-1)?.[1] ?? 0;

    fake.reset();
    fireEvent.pointerDown(canvas, { pointerId: 8 });
    advanceGame(100);
    fireEvent.pointerUp(canvas, { pointerId: 8 });
    expect(fake.translateCalls.at(-1)?.[1]).toBeLessThan(groundedY - 20);
  });

  test("runner win overlay reports result and resets on Play again", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    const { spec } = renderRunner(
      {
        duration_seconds: 1,
        obstacle_interval_ms: 5000,
        collectibles: [],
      },
      {
        random: createSeededRandom(12),
        onGameEnd: (result) => results.push(result),
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(1300);
    expect(screen.getByText("Round cleared")).toBeTruthy();
    expect(screen.getByText(spec.win_message)).toBeTruthy();
    expect(results).toEqual([{ status: "won", score: 0 }]);

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(screen.queryByText("Round cleared")).toBeNull();
    expect(frames.pending.size).toBe(1);
  });
});

describe("Whack gameplay", () => {
  test("ready screen shows timer, lives and whack controls", () => {
    renderWhack();
    expect(screen.getByText("Whack · canvas engine")).toBeTruthy();
    expect(screen.getByText(DEMO_WHACK_SPEC.instructions)).toBeTruthy();
    expect(
      screen.getByText("Arrows move + Space whacks · 1–9 jumps straight to a slot"),
    ).toBeTruthy();
    expect(screen.getByText("SCORE 0000")).toBeTruthy();
    expect(screen.getByText("TIME 0:30")).toBeTruthy();
    expect(screen.getByLabelText("3 lives")).toBeTruthy();
    expect(screen.getByText("Tap a pop-up · arrows + Space · 1–9")).toBeTruthy();
    expect(screen.getByText("Whack targets · avoid bombs · 3 lives")).toBeTruthy();
    expect(screen.queryByLabelText("Jump")).toBeNull();
    expect(screen.queryByLabelText("Slide")).toBeNull();
    expect(screen.getByLabelText("Download share card")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
  });

  test("tapping a spawned target scores and tapping an empty slot is a whiff", () => {
    const { view } = renderWhack(
      { bombs: [], spawn_interval_ms: 5000, target_lifetime_ms: 2000 },
      { random: () => 0 },
    );
    const canvas = screen.getByLabelText(
      "Whack the Monday Blues game canvas",
    ) as HTMLCanvasElement;
    useWorldRect(canvas);
    const fake = fakeFor("Whack the Monday Blues game canvas");

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);
    expect(fake.textCalls.some((call) => call.text === "Email")).toBe(true);
    expect(screen.getByText("SCORE 0000")).toBeTruthy();

    fake.reset();
    clickCanvasAt(canvas, 108, 100);
    expect(screen.getByText("SCORE 0010")).toBeTruthy();
    expect(fake.textCalls.some((call) => call.text === "Email")).toBe(false);
    expect(screen.getByLabelText("3 lives")).toBeTruthy();

    clickCanvasAt(canvas, 240, 100);
    expect(screen.getByText("SCORE 0010")).toBeTruthy();
    view.unmount();
  });

  test("tapping the bomb costs the last life and shows the lose overlay", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    renderWhack(
      { lives: 1, spawn_interval_ms: 5000, target_lifetime_ms: 2000 },
      { random: () => 0, onGameEnd: (result) => results.push(result) },
    );
    const canvas = screen.getByLabelText(
      "Whack the Monday Blues game canvas",
    ) as HTMLCanvasElement;
    useWorldRect(canvas);
    const fake = fakeFor("Whack the Monday Blues game canvas");

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);
    expect(fake.textCalls.some((call) => call.text === "Blues Bomb")).toBe(true);

    clickCanvasAt(canvas, 108, 100);
    expect(screen.getByText("Out of lives")).toBeTruthy();
    expect(screen.getByText(DEMO_WHACK_SPEC.lose_message)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share card" })).toBeTruthy();
    expect(results).toEqual([{ status: "lost", score: 0 }]);
    expect(frames.pending.size).toBe(0);
  });

  test("keyboard 1-9 whacks directly; arrows move the cursor and Space whacks it", () => {
    renderWhack(
      { bombs: [], spawn_interval_ms: 5000, target_lifetime_ms: 2000 },
      { random: () => 0 },
    );
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);
    fireEvent.keyDown(window, { key: "1" });
    expect(screen.getByText("SCORE 0010")).toBeTruthy();
  });

  test("arrow keys move the cursor ring and Space whacks the selected slot", () => {
    renderWhack(
      { bombs: [], spawn_interval_ms: 5000, target_lifetime_ms: 2000 },
      // With no bombs the spawn rolls are: slot = floor(0.12 * 9) = 1, wobble, target 0.
      { random: sequenceRandom([0.12, 0.5, 0]) },
    );
    const canvas = screen.getByLabelText(
      "Whack the Monday Blues game canvas",
    ) as HTMLCanvasElement;
    useWorldRect(canvas);
    const fake = fakeFor("Whack the Monday Blues game canvas");

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);
    expect(fake.textCalls.some((call) => call.text === "Email")).toBe(true);

    fireEvent.keyDown(window, { key: "ArrowUp" });
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByText("SCORE 0010")).toBeTruthy();
  });

  test("Whack round timer win shows the win overlay and share button", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    renderWhack(
      { round_duration_seconds: 1, spawn_interval_ms: 5000, bombs: [] },
      { random: () => 0, onGameEnd: (result) => results.push(result) },
    );
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByText("TIME 0:01")).toBeTruthy();
    advanceGame(1200);
    expect(screen.getByText("Round cleared")).toBeTruthy();
    expect(screen.getByText(DEMO_WHACK_SPEC.win_message)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share card" })).toBeTruthy();
    expect(results).toEqual([{ status: "won", score: 0 }]);
  });
});

describe("Match gameplay", () => {
  test("ready screen shows the match timer, pairs counter and controls", () => {
    renderMatch();
    expect(screen.getByText("Match · canvas engine")).toBeTruthy();
    expect(screen.getByText(DEMO_MATCH_SPEC.instructions)).toBeTruthy();
    expect(
      screen.getByText("Arrows move · Space / Enter flips the selected card"),
    ).toBeTruthy();
    expect(screen.getByText("SCORE 0000")).toBeTruthy();
    expect(screen.getByText("TIME 1:00")).toBeTruthy();
    expect(screen.getByText("PAIRS 0/4")).toBeTruthy();
    expect(screen.getByLabelText("0 of 4 pairs matched")).toBeTruthy();
    expect(screen.queryByText("PEEK")).toBeNull();
    expect(screen.queryByLabelText("3 lives")).toBeNull();
    expect(screen.getByText("Tap two cards · arrows + Space")).toBeTruthy();
    expect(screen.getByText("Find all matching pairs · 4 pairs")).toBeTruthy();
    expect(screen.getByLabelText("Download share card")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
  });

  test("peek reveals cards, clicks flip/match/mismatch and all pairs win", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    const { spec } = renderMatch(
      { peek_ms: 300 },
      { random: createSeededRandom(21), onGameEnd: (result) => results.push(result) },
    );
    const fake = fakeFor("Chai Memory Match game canvas");
    const canvas = screen.getByLabelText("Chai Memory Match game canvas") as HTMLCanvasElement;
    useWorldRect(canvas);

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByText("PEEK")).toBeTruthy();
    expect(screen.getByText("TIME 1:00")).toBeTruthy();
    const revealed = fake.textCalls
      .filter((call) => call.name === "fillText" && call.text !== "1L")
      .map((call) => call.text);
    expect(revealed).toHaveLength(8);
    const groups = new Map<string, number[]>();
    revealed.forEach((name, index) => {
      const list = groups.get(name) ?? [];
      list.push(index);
      groups.set(name, list);
    });
    expect(groups.size).toBe(4);
    for (const indices of groups.values()) expect(indices).toHaveLength(2);

    advanceGame(350);
    expect(screen.queryByText("PEEK")).toBeNull();
    fake.reset();

    const clickCard = (index: number) => {
      const rect = matchCardRect(spec, index);
      clickCanvasAt(canvas, rect.x + rect.w / 2, rect.y + rect.h / 2);
    };
    const pairs = [...groups.entries()];
    const firstPair = pairs[0]!;
    clickCard(firstPair[1][0]!);
    expect(screen.getByText("SCORE 0000")).toBeTruthy();
    expect(fake.textCalls.some((call) => call.text === firstPair[0])).toBe(true);
    clickCard(firstPair[1][1]!);
    expect(screen.getByText("SCORE 0100")).toBeTruthy();
    expect(screen.getByLabelText("1 of 4 pairs matched")).toBeTruthy();

    const remaining = pairs.slice(1);
    const mismatchFirst = remaining[0]!;
    const mismatchSecond = remaining[1]!;
    fake.reset();
    clickCard(mismatchFirst[1][0]!);
    clickCard(mismatchSecond[1][0]!);
    expect(screen.getByText("SCORE 0100")).toBeTruthy();
    expect(screen.getByLabelText("1 of 4 pairs matched")).toBeTruthy();

    const blockedPair = remaining[2]!;
    clickCard(blockedPair[1][0]!);
    expect(fake.textCalls.some((call) => call.text === blockedPair[0])).toBe(false);

    advanceGame(800);
    for (const entry of remaining) {
      clickCard(entry[1][0]!);
      clickCard(entry[1][1]!);
    }
    expect(screen.getByText("SCORE 0400")).toBeTruthy();
    expect(screen.getByText("Round cleared")).toBeTruthy();
    expect(screen.getByText(DEMO_MATCH_SPEC.win_message)).toBeTruthy();
    expect(screen.getByText(/Final score/).textContent).toContain("400");
    expect(screen.getByRole("button", { name: "Share card" })).toBeTruthy();
    expect(frames.pending.size).toBe(0);
    expect(results).toEqual([{ status: "won", score: 400 }]);
  });

  test("keyboard arrows move the cursor and Space/Enter flip cards", () => {
    const overrides = { peek_ms: 0 };
    const spec: MatchGameSpec = { ...DEMO_MATCH_SPEC, ...overrides };
    const expectedDeck = createMatchState(spec, () => 0.5);
    renderMatch(overrides, { random: () => 0.5 });
    const canvas = screen.getByLabelText("Chai Memory Match game canvas") as HTMLCanvasElement;
    useWorldRect(canvas);
    const fake = fakeFor("Chai Memory Match game canvas");

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    fake.reset();
    fireEvent.keyDown(window, { key: " " });
    const firstCard = expectedDeck.cards[0]!;
    const firstName = DEMO_MATCH_SPEC.card_items[firstCard.itemIndex]!.name;
    expect(fake.textCalls.some((call) => call.text === firstName)).toBe(true);
    expect(screen.getByText("SCORE 0000")).toBeTruthy();

    const matchIndex = expectedDeck.cards.findIndex(
      (card, index) => index !== 0 && card.itemIndex === firstCard.itemIndex,
    );
    expect(matchIndex).toBeGreaterThan(0);
    const targetRow = Math.floor(matchIndex / 4);
    const targetCol = matchIndex % 4;
    for (let step = 0; step < targetCol; step += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
    }
    for (let step = 0; step < targetRow; step += 1) {
      fireEvent.keyDown(window, { key: "ArrowDown" });
    }
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("SCORE 0100")).toBeTruthy();
    expect(screen.getByLabelText("1 of 4 pairs matched")).toBeTruthy();
  });

  test("Match timeout shows Time's up and reports the loss", () => {
    const results: Array<{ status: "won" | "lost"; score: number }> = [];
    renderMatch(
      { peek_ms: 0, time_limit_seconds: 1 },
      { random: () => 0.5, onGameEnd: (result) => results.push(result) },
    );
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByText("TIME 0:01")).toBeTruthy();
    advanceGame(1200);
    expect(screen.getByText("Time's up")).toBeTruthy();
    expect(screen.getByText(DEMO_MATCH_SPEC.lose_message)).toBeTruthy();
    expect(screen.getByText(/Final score/).textContent).toContain("0");
    expect(results).toEqual([{ status: "lost", score: 0 }]);
    expect(frames.pending.size).toBe(0);
  });
});

describe("Share card download button", () => {
  test("renders a share card canvas and triggers a PNG download", async () => {
    renderCatcher();
    const downloads: Array<{ download: string; href: string }> = [];
    const oldToBlob = HTMLCanvasElement.prototype.toBlob;
    const oldCreate = URL.createObjectURL;
    const oldRevoke = URL.revokeObjectURL;
    const oldClick = HTMLAnchorElement.prototype.click;
    const seen = { blobType: null as string | null };
    HTMLCanvasElement.prototype.toBlob = function toBlob(
      callback: BlobCallback,
      type?: string,
    ) {
      seen.blobType = type ?? null;
      callback(new Blob(["card"], { type: "image/png" }));
    };
    URL.createObjectURL = () => "blob:component-share-card";
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      downloads.push({ download: this.download, href: this.href });
    };
    try {
      fireEvent.click(screen.getByLabelText("Download share card"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(seen.blobType).toBe("image/png");
      expect(downloads).toEqual([
        {
          download: "samosas-in-the-sky-oneliner-arcade-card.png",
          href: "blob:component-share-card",
        },
      ]);
    } finally {
      HTMLCanvasElement.prototype.toBlob = oldToBlob;
      URL.createObjectURL = oldCreate;
      URL.revokeObjectURL = oldRevoke;
      HTMLAnchorElement.prototype.click = oldClick;
    }
  });
});

describe("GamePlayer lifecycle and controls", () => {
  test("mute button toggles its accessible label and icon state", () => {
    renderCatcher();
    const mute = screen.getByLabelText("Mute game sounds");
    fireEvent.click(mute);
    expect(screen.getByLabelText("Unmute game sounds")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Unmute game sounds"));
    expect(screen.getByLabelText("Mute game sounds")).toBeTruthy();
  });

  test("changing the spec remounts into a fresh ready state", () => {
    const view = render(
      <GamePlayer spec={DEMO_CATCHER_SPEC} random={createSeededRandom(2)} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(screen.getByLabelText("Pause game")).toBeTruthy();
    expect(frames.pending.size).toBe(1);

    view.rerender(<GamePlayer spec={DEMO_RUNNER_SPEC} random={createSeededRandom(2)} />);
    expect(screen.getByText("Runner · canvas engine")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
    expect(screen.queryByLabelText("Pause game")).toBeNull();
    expect(frames.pending.size).toBe(0);
    expect(frames.cancelled.length).toBeGreaterThan(0);
  });

  test("unmounting while playing cancels the animation frame loop", () => {
    const { view } = renderCatcher();
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    expect(frames.pending.size).toBe(1);
    view.unmount();
    expect(frames.pending.size).toBe(0);
    expect(frames.cancelled.length).toBe(1);
    expect(() => advanceGame(100)).not.toThrow();
  });

  test("Space starts a ready Runner round, then a fresh Space jumps", () => {
    renderRunner(
      { obstacle_interval_ms: 5000, collectibles: [] },
      { random: createSeededRandom(17) },
    );
    const fake = fakeFor("Rooftop Rickshaw Run game canvas");

    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByLabelText("Pause game")).toBeTruthy();
    expect(frames.pending.size).toBe(1);
    fireEvent.keyUp(window, { key: " " });
    advanceGame(50);
    const groundedY = fake.translateCalls.at(-1)?.[1] ?? 0;
    expect(groundedY).toBeCloseTo(GROUND_Y - 23, 5);

    fireEvent.keyDown(window, { key: " " });
    advanceGame(150);
    fireEvent.keyUp(window, { key: " " });
    const jumpY = fake.translateCalls.at(-1)?.[1] ?? groundedY;
    expect(jumpY).toBeLessThan(groundedY - 30);
  });

  test("window blur clears held inputs so the basket stops moving", () => {
    renderCatcher({}, { random: createSeededRandom(6) });
    const fake = fakeFor("Samosas in the Sky game canvas");
    fireEvent.click(screen.getByRole("button", { name: "Play now" }));
    advanceGame(50);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.blur(window);
    fake.reset();
    advanceGame(200);
    const x = fake.translateCalls.at(-1)?.[0] ?? 0;
    expect(x).toBe(240);
  });
});
