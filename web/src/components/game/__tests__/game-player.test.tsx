import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { createFakeCanvasContext, type FakeCanvasContext } from "@/test/fake-canvas";
import { DEMO_CATCHER_SPEC, DEMO_RUNNER_SPEC } from "@/game/demo-specs";
import {
  GROUND_Y,
  createSeededRandom,
} from "@/game/simulation";
import type {
  CatcherGameSpec,
  GameSpec,
  RunnerGameSpec,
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

  test("Whack and Match show the next-build placeholder instead of a canvas", () => {
    for (const template of ["whack", "match"] as const) {
      const spec = {
        ...DEMO_CATCHER_SPEC,
        template,
        title: `${template} teaser`,
      } as unknown as GameSpec;
      const view = render(<GamePlayer spec={spec} />);
      expect(screen.getByText(`${template} teaser`)).toBeTruthy();
      expect(screen.getByText("Canvas engine")).toBeTruthy();
      expect(
        screen.getByText(
          `The ${template} template arrives in the next build. Catcher and Runner are playable now.`,
        ),
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Play now" })).toBeNull();
      expect(screen.queryByLabelText(/game canvas/)).toBeNull();
      view.unmount();
    }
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
