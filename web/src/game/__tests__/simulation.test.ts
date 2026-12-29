import { describe, expect, test } from "bun:test";

import { DEMO_CATCHER_SPEC, DEMO_RUNNER_SPEC } from "../demo-specs";
import {
  GROUND_Y,
  PLAYER_X,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  createCatcherState,
  createGameState,
  createInput,
  createRunnerState,
  createSeededRandom,
  getHud,
  isPlayableSpec,
  pauseGame,
  resumeGame,
  runnerSpeedFor,
  startGame,
  stepCatcher,
  stepGame,
  stepRunner,
  type CatcherItemState,
  type CatcherState,
  type GameInput,
  type RunnerState,
} from "../simulation";
import type { CatcherGameSpec, GameSpec, RunnerGameSpec } from "../spec";

function catcherSpec(overrides: Partial<CatcherGameSpec> = {}): CatcherGameSpec {
  return { ...DEMO_CATCHER_SPEC, ...overrides };
}

function runnerSpec(overrides: Partial<RunnerGameSpec> = {}): RunnerGameSpec {
  return { ...DEMO_RUNNER_SPEC, ...overrides };
}

function fixedSequence(values: number[], fallback = 0.5): () => number {
  let index = 0;
  return () => {
    if (index < values.length) {
      const value = values[index] ?? fallback;
      index += 1;
      return value;
    }
    return fallback;
  };
}

function playingCatcher(spec: CatcherGameSpec): CatcherState {
  const state = createCatcherState(spec, createSeededRandom(7));
  startGame(state);
  state.spawnTimerMs = 999_999;
  state.items = [];
  return state;
}

function playingRunner(spec: RunnerGameSpec): RunnerState {
  const state = createRunnerState(spec, createSeededRandom(7));
  startGame(state);
  state.spawnTimerMs = 999_999;
  state.collectibleTimerMs = 999_999;
  state.obstacles = [];
  state.collectibles = [];
  return state;
}

function catcherItem(
  kind: CatcherItemState["kind"],
  overrides: Partial<CatcherItemState> = {},
): CatcherItemState {
  return {
    id: 99,
    kind,
    goodIndex: 0,
    badIndex: 0,
    x: WORLD_WIDTH / 2,
    y: 322,
    vy: 0,
    wobble: 0,
    rotation: 0,
    ...overrides,
  };
}

const noInput = createInput();

describe("input, RNG and lifecycle", () => {
  test("createInput starts neutral", () => {
    expect(createInput()).toEqual({
      left: false,
      right: false,
      jump: false,
      slide: false,
      pointerX: null,
    });
  });

  test("seeded random is deterministic and stays in [0, 1)", () => {
    const first = createSeededRandom(1234);
    const second = createSeededRandom(1234);
    const a = [first(), first(), first(), first()];
    const b = [second(), second(), second(), second()];
    expect(a).toEqual(b);
    for (const value of a) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(a[0]).not.toBe(a[1]);
  });

  test("only catcher and runner are playable in this session", () => {
    expect(isPlayableSpec(DEMO_CATCHER_SPEC)).toBe(true);
    expect(isPlayableSpec(DEMO_RUNNER_SPEC)).toBe(true);
    const whack = { ...DEMO_CATCHER_SPEC, template: "whack" } as unknown as GameSpec;
    const match = { ...DEMO_CATCHER_SPEC, template: "match" } as unknown as GameSpec;
    expect(isPlayableSpec(whack)).toBe(false);
    expect(isPlayableSpec(match)).toBe(false);
  });

  test("createGameState chooses state by template", () => {
    expect(createGameState(DEMO_CATCHER_SPEC).template).toBe("catcher");
    expect(createGameState(DEMO_RUNNER_SPEC).template).toBe("runner");
  });

  test("ready/paused states ignore simulation steps until started", () => {
    const spec = catcherSpec();
    const state = createCatcherState(spec, createSeededRandom(1));
    expect(state.status).toBe("ready");
    expect(stepCatcher(state, spec, noInput, 50)).toEqual([]);
    expect(state.elapsedMs).toBe(0);

    expect(pauseGame(state)).toBe(false);
    startGame(state);
    expect(state.status).toBe("playing");
    expect(resumeGame(state)).toBe(false);

    expect(pauseGame(state)).toBe(true);
    expect(state.status).toBe("paused");
    expect(stepCatcher(state, spec, noInput, 50)).toEqual([]);
    expect(pauseGame(state)).toBe(false);
    expect(resumeGame(state)).toBe(true);
    expect(state.status).toBe("playing");

    state.status = "won";
    expect(pauseGame(state)).toBe(false);
    expect(resumeGame(state)).toBe(false);
    startGame(state);
    expect(state.status).toBe("won");
  });

  test("non-positive dt and oversized dt are handled safely", () => {
    const spec = catcherSpec();
    const state = playingCatcher(spec);
    expect(stepCatcher(state, spec, noInput, 0)).toEqual([]);
    expect(stepCatcher(state, spec, noInput, -10)).toEqual([]);
    expect(state.elapsedMs).toBe(0);
    stepCatcher(state, spec, noInput, 5000);
    expect(state.elapsedMs).toBeCloseTo(100, 5);
  });

  test("stepGame dispatches only matching template pairs", () => {
    const catcher = playingCatcher(catcherSpec());
    const runner = playingRunner(runnerSpec());
    stepGame(catcher, catcherSpec(), noInput, 50);
    stepGame(runner, runnerSpec(), noInput, 50);
    expect(catcher.elapsedMs).toBeCloseTo(50, 5);
    expect(runner.elapsedMs).toBeCloseTo(50, 5);

    const wrongCatcher = playingCatcher(catcherSpec());
    expect(stepGame(wrongCatcher, runnerSpec(), noInput, 50)).toEqual([]);
    expect(wrongCatcher.elapsedMs).toBe(0);

    const wrongRunner = playingRunner(runnerSpec());
    expect(stepGame(wrongRunner, catcherSpec(), noInput, 50)).toEqual([]);
    expect(wrongRunner.elapsedMs).toBe(0);
  });
});

describe("catcher simulation", () => {
  test("initial state matches spec", () => {
    const spec = catcherSpec({ lives: 4 });
    const state = createCatcherState(spec, createSeededRandom(3));
    expect(state.template).toBe("catcher");
    expect(state.status).toBe("ready");
    expect(state.score).toBe(0);
    expect(state.lives).toBe(4);
    expect(state.maxLives).toBe(4);
    expect(state.playerX).toBe(WORLD_WIDTH / 2);
    expect(state.items).toEqual([]);
  });

  test("keyboard movement moves the basket and clamps to the playfield", () => {
    const spec = catcherSpec();
    const state = playingCatcher(spec);

    const input: GameInput = { ...createInput(), left: true };
    stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBeCloseTo(240 - 31, 5);

    input.left = false;
    input.right = true;
    stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBeCloseTo(240, 5);

    for (let i = 0; i < 30; i += 1) stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBe(WORLD_WIDTH - 46);

    input.right = false;
    input.left = true;
    for (let i = 0; i < 30; i += 1) stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBe(46);
  });

  test("pointer target moves toward the requested x and wins over keys", () => {
    const spec = catcherSpec();
    const state = playingCatcher(spec);
    const input: GameInput = { ...createInput(), pointerX: 100, left: true };
    stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBeCloseTo(240 - 46, 5);

    for (let i = 0; i < 4; i += 1) stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBe(100);

    input.pointerX = 400;
    input.left = true;
    for (let i = 0; i < 9; i += 1) stepCatcher(state, spec, input, 100);
    expect(state.playerX).toBe(400);
  });

  test("spawns good and bad items at the interval and keeps them in bounds", () => {
    const spec = catcherSpec({ spawn_interval_ms: 800 });
    const state = createCatcherState(spec, fixedSequence([0.9, 0.5, 0.5, 0.5, 0]));
    startGame(state);
    state.spawnTimerMs = 0;
    stepCatcher(state, spec, noInput, 16);
    expect(state.items).toHaveLength(1);
    const good = state.items[0];
    expect(good?.kind).toBe("good");
    expect(good?.goodIndex).toBe(0);
    expect(good?.x).toBeCloseTo(240, 0);
    expect(good?.y).toBeGreaterThan(-24);
    expect(good?.y).toBeLessThan(0);
    expect(state.spawnTimerMs).toBeCloseTo(800 - 16, 5);

    const badState = createCatcherState(
      spec,
      fixedSequence([0.1, 0.25, 0.5, 0.5, 0.99]),
    );
    startGame(badState);
    badState.spawnTimerMs = 0;
    stepCatcher(badState, spec, noInput, 16);
    expect(badState.items).toHaveLength(1);
    expect(badState.items[0]?.kind).toBe("bad");
    expect(badState.items[0]?.badIndex).toBe(spec.bad_items.length - 1);
    expect(badState.items[0]?.x).toBeCloseTo(44 + 0.25 * (WORLD_WIDTH - 88), 0);
  });

  test("does not spawn more than four items in one large step", () => {
    const spec = catcherSpec({ spawn_interval_ms: 10 });
    const state = createCatcherState(spec, createSeededRandom(5));
    startGame(state);
    state.spawnTimerMs = 0;
    stepCatcher(state, spec, noInput, 100);
    expect(state.items.length).toBe(4);
  });

  test("catches a good item, scores, and removes it", () => {
    const spec = catcherSpec({ lives: 2 });
    const state = playingCatcher(spec);
    state.items = [catcherItem("good", { goodIndex: 0 })];
    const events = stepCatcher(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "catch", item: spec.good_items[0] }]);
    expect(state.score).toBe(spec.good_items[0]?.points ?? 0);
    expect(state.lives).toBe(2);
    expect(state.items).toEqual([]);
  });

  test("missed items fall past the basket and leave the state", () => {
    const spec = catcherSpec();
    const state = playingCatcher(spec);
    state.playerX = 46;
    state.items = [catcherItem("good", { x: 430, y: WORLD_HEIGHT + 30, vy: 100 })];
    const events = stepCatcher(state, spec, noInput, 100);
    expect(events).toEqual([]);
    expect(state.items).toEqual([]);
    expect(state.score).toBe(0);
  });

  test("bad items cost lives and end the round at zero", () => {
    const spec = catcherSpec({ lives: 2 });
    const state = playingCatcher(spec);
    state.items = [catcherItem("bad", { badIndex: 0 })];
    let events = stepCatcher(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "catch-bad", item: spec.bad_items[0], damage: 1 }]);
    expect(state.lives).toBe(1);
    expect(state.status).toBe("playing");

    state.items = [catcherItem("bad", { badIndex: 1 })];
    events = stepCatcher(state, spec, noInput, 16);
    expect(events).toEqual([
      { type: "catch-bad", item: spec.bad_items[1], damage: 1 },
      { type: "lose" },
    ]);
    expect(state.lives).toBe(0);
    expect(state.status).toBe("lost");
    expect(state.items).toEqual([]);
    expect(stepCatcher(state, spec, noInput, 16)).toEqual([]);
  });

  test("respects multi-damage bad items", () => {
    const spec = catcherSpec({
      lives: 3,
      bad_items: [{ ...DEMO_CATCHER_SPEC.bad_items[0]!, damage: 2 }],
    });
    const state = playingCatcher(spec);
    state.items = [catcherItem("bad")];
    const events = stepCatcher(state, spec, noInput, 16);
    expect(events[0]).toMatchObject({ type: "catch-bad", damage: 2 });
    expect(state.lives).toBe(1);
    expect(state.status).toBe("playing");
  });

  test("life effect heals up to maxLives only", () => {
    const spec = catcherSpec({
      lives: 2,
      good_items: [{ ...DEMO_CATCHER_SPEC.good_items[0]!, effect: "life", points: 5 }],
    });
    const state = playingCatcher(spec);
    state.items = [catcherItem("good")];
    let events = stepCatcher(state, spec, noInput, 16);
    expect(events.map((event) => event.type)).toEqual(["catch"]);
    expect(state.lives).toBe(2);
    expect(state.score).toBe(5);

    state.lives = 1;
    state.items = [catcherItem("good")];
    events = stepCatcher(state, spec, noInput, 16);
    expect(events.map((event) => event.type)).toEqual(["catch", "life"]);
    expect(state.lives).toBe(2);
  });

  test("slow effect slows falling items for its duration", () => {
    const spec = catcherSpec({
      good_items: [{ ...DEMO_CATCHER_SPEC.good_items[0]!, effect: "slow", points: 5 }],
    });
    const state = playingCatcher(spec);
    state.playerX = 46;
    state.items = [catcherItem("good", { x: 46, y: 322, vy: 0 })];
    const events = stepCatcher(state, spec, noInput, 100);
    expect(events.map((event) => event.type)).toEqual(["catch", "slow"]);
    expect(state.slowMs).toBe(3200);
    expect(state.items).toEqual([]);

    state.items = [catcherItem("good", { id: 100, x: 430, y: 100, vy: 100 })];
    state.slowMs = 1000;
    state.elapsedMs = 500;
    stepCatcher(state, spec, noInput, 100);
    const slowed = state.items[0];
    expect(slowed?.y).toBeCloseTo(100 + 100 * 0.55 * 0.1, 5);
    expect(state.slowMs).toBeCloseTo(900, 5);

    state.slowMs = 0;
    state.items = [catcherItem("good", { id: 101, x: 430, y: 100, vy: 100 })];
    stepCatcher(state, spec, noInput, 100);
    expect(state.items[0]?.y).toBeCloseTo(110, 5);
  });

  test("bonus effect adds extra points on top of item points", () => {
    const spec = catcherSpec({
      good_items: [{ ...DEMO_CATCHER_SPEC.good_items[0]!, effect: "bonus", points: 15 }],
    });
    const state = playingCatcher(spec);
    state.items = [catcherItem("good")];
    const events = stepCatcher(state, spec, noInput, 16);
    expect(events.map((event) => event.type)).toEqual(["catch"]);
    expect(state.score).toBe(15 + 25);
  });

  test("wins at duration and clears remaining items", () => {
    const spec = catcherSpec({ duration_seconds: 1, spawn_interval_ms: 9999 });
    const state = playingCatcher(spec);
    state.elapsedMs = 995;
    state.items = [catcherItem("good", { x: 430, y: 40 })];
    const events = stepCatcher(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "win" }]);
    expect(state.elapsedMs).toBe(1000);
    expect(state.status).toBe("won");
    expect(state.items).toEqual([]);
    expect(stepCatcher(state, spec, noInput, 16)).toEqual([]);
  });

  test("HUD reports catcher score, lives, time, progress and slow state", () => {
    const spec = catcherSpec({ duration_seconds: 10, lives: 3 });
    const state = playingCatcher(spec);
    state.score = 40;
    state.lives = 2;
    state.elapsedMs = 2500;
    state.slowMs = 500;
    const hud = getHud(state, spec);
    expect(hud).toEqual({
      status: "playing",
      score: 40,
      lives: 2,
      maxLives: 3,
      timeLeftMs: 7500,
      elapsedMs: 2500,
      progress: 0.25,
      template: "catcher",
      slowMs: 500,
    });
  });
});

describe("runner simulation", () => {
  test("initial state and speed scale with base_speed", () => {
    expect(runnerSpeedFor(1)).toBe(185);
    expect(runnerSpeedFor(4)).toBe(290);
    const spec = runnerSpec({ base_speed: 4, lives: 3 });
    const state = createRunnerState(spec, createSeededRandom(2));
    expect(state.template).toBe("runner");
    expect(state.status).toBe("ready");
    expect(state.speedPx).toBe(290);
    expect(state.lives).toBe(3);
    expect(state.maxLives).toBe(3);
    expect(state.jumpOffset).toBe(0);
    expect(state.obstacles).toEqual([]);
    expect(state.collectibles).toEqual([]);
  });

  test("jump launches, rises, lands and needs a fresh press", () => {
    const spec = runnerSpec();
    const state = playingRunner(spec);
    const input: GameInput = { ...createInput(), jump: true };

    let events = stepRunner(state, spec, input, 100);
    expect(events).toEqual([{ type: "jump" }]);
    expect(state.jumpOffset).toBeGreaterThan(30);
    expect(state.vy).toBeGreaterThan(0);

    // Holding the button must not trigger another jump.
    stepRunner(state, spec, input, 100);
    expect(state.jumpOffset).toBeGreaterThan(60);
    expect(events.filter((event) => event.type === "jump")).toHaveLength(1);

    for (let i = 0; i < 20; i += 1) stepRunner(state, spec, input, 50);
    expect(state.jumpOffset).toBe(0);
    expect(state.vy).toBe(0);

    const heldEvents = stepRunner(state, spec, input, 50);
    expect(heldEvents).toEqual([]);

    input.jump = false;
    stepRunner(state, spec, input, 16);
    input.jump = true;
    events = stepRunner(state, spec, input, 16);
    expect(events).toEqual([{ type: "jump" }]);
    expect(state.jumpOffset).toBeGreaterThan(0);
  });

  test("slide lasts RUNNER_SLIDE_MS and blocks jumping while active", () => {
    const spec = runnerSpec();
    const state = playingRunner(spec);
    const input: GameInput = { ...createInput(), slide: true };
    let events = stepRunner(state, spec, input, 16);
    expect(events).toEqual([{ type: "slide" }]);
    expect(state.slideMs).toBeGreaterThan(600);

    input.jump = true;
    events = stepRunner(state, spec, input, 16);
    expect(events).toEqual([]);
    expect(state.jumpOffset).toBe(0);

    input.slide = false;
    input.jump = false;
    stepRunner(state, spec, input, 16);
    for (let i = 0; i < 10; i += 1) stepRunner(state, spec, input, 100);
    expect(state.slideMs).toBe(0);

    input.slide = true;
    events = stepRunner(state, spec, input, 16);
    expect(events).toEqual([{ type: "slide" }]);
  });

  test("spawns obstacles and collectibles, then scrolls them left", () => {
    const spec = runnerSpec({ base_speed: 4 });
    const state = createRunnerState(spec, fixedSequence([0, 0.5, 0.5, 0.5, 0.5]));
    startGame(state);
    state.spawnTimerMs = 0;
    state.collectibleTimerMs = 0;
    stepRunner(state, spec, noInput, 100);
    expect(state.obstacles).toHaveLength(1);
    expect(state.obstacles[0]?.obstacleIndex).toBe(0);
    expect(state.obstacles[0]?.kind).toBe("ground");
    expect(state.obstacles[0]?.x).toBeCloseTo(WORLD_WIDTH + 44 - 29, 5);
    expect(state.collectibles).toHaveLength(1);
    expect(state.collectibles[0]?.x).toBeCloseTo(WORLD_WIDTH + 30 - 29, 5);
    expect(state.spawnTimerMs).toBeCloseTo(spec.obstacle_interval_ms - 100, 5);
    expect(state.collectibleTimerMs).toBeCloseTo(
      Math.max(1300, spec.obstacle_interval_ms * 1.8) - 100,
      5,
    );

    state.obstacles.push({
      id: 50,
      obstacleIndex: 0,
      kind: "ground",
      x: 50,
    });
    stepRunner(state, spec, noInput, 100);
    const scrolled = state.obstacles.find((obstacle) => obstacle.id === 50);
    expect(scrolled?.x).toBeCloseTo(21, 5);
  });

  test("removes obstacles and collectibles once they leave the screen", () => {
    const spec = runnerSpec();
    const state = playingRunner(spec);
    // speed 290 * 0.1 s = 29 px of scroll.
    state.obstacles = [
      { id: 1, obstacleIndex: 0, kind: "ground", x: -19 },
      { id: 2, obstacleIndex: 0, kind: "ground", x: -20 },
    ];
    state.collectibles = [{ id: 3, collectibleIndex: 0, x: -8, bob: 0 }];
    stepRunner(state, spec, noInput, 100);
    expect(state.obstacles.map((obstacle) => obstacle.id)).toEqual([1]);
    expect(state.collectibles).toEqual([]);
  });

  test("ground obstacle hits standing player, costs a life and grants invulnerability", () => {
    const spec = runnerSpec({ lives: 2 });
    const state = playingRunner(spec);
    state.obstacles = [
      { id: 1, obstacleIndex: 0, kind: "ground", x: PLAYER_X },
      { id: 2, obstacleIndex: 2, kind: "ground", x: PLAYER_X },
    ];
    let events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "hit", damage: 1 }]);
    expect(state.lives).toBe(1);
    expect(state.invulnMs).toBeGreaterThan(800);
    expect(state.obstacles.some((obstacle) => obstacle.id === 2)).toBe(true);

    // While invulnerable, the second obstacle passes through without damage.
    events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([]);
    expect(state.lives).toBe(1);
  });

  test("jumping clears ground obstacles but not flying ones", () => {
    const spec = runnerSpec();
    const state = playingRunner(spec);
    state.jumpOffset = 41;
    state.vy = 100;
    state.obstacles = [{ id: 1, obstacleIndex: 0, kind: "ground", x: PLAYER_X }];
    let events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([]);
    expect(state.lives).toBe(spec.lives);
    expect(state.obstacles).toHaveLength(1);

    state.obstacles = [{ id: 2, obstacleIndex: 1, kind: "flying", x: PLAYER_X }];
    events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "hit", damage: 1 }]);
    expect(state.lives).toBe(spec.lives - 1);
  });

  test("sliding clears flying obstacles but not ground ones", () => {
    const spec = runnerSpec();
    const state = playingRunner(spec);
    state.slideMs = 300;
    state.obstacles = [{ id: 1, obstacleIndex: 1, kind: "flying", x: PLAYER_X }];
    let events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([]);
    expect(state.obstacles).toHaveLength(1);

    state.invulnMs = 0;
    state.obstacles = [{ id: 2, obstacleIndex: 0, kind: "ground", x: PLAYER_X }];
    events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "hit", damage: 1 }]);
  });

  test("invulnerability expires after RUNNER_INVULN_MS", () => {
    const spec = runnerSpec({ lives: 3 });
    const state = playingRunner(spec);
    state.obstacles = [{ id: 1, obstacleIndex: 0, kind: "ground", x: PLAYER_X }];
    stepRunner(state, spec, noInput, 16);
    expect(state.lives).toBe(2);
    state.invulnMs = 10;
    state.obstacles = [{ id: 2, obstacleIndex: 0, kind: "ground", x: PLAYER_X }];
    const events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "hit", damage: 1 }]);
    expect(state.lives).toBe(1);
  });

  test("losing the last life ends the runner round and clears entities", () => {
    const spec = runnerSpec({ lives: 1 });
    const state = playingRunner(spec);
    state.obstacles = [{ id: 1, obstacleIndex: 0, kind: "ground", x: PLAYER_X }];
    state.collectibles = [{ id: 2, collectibleIndex: 0, x: 300, bob: 0 }];
    const events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "hit", damage: 1 }, { type: "lose" }]);
    expect(state.lives).toBe(0);
    expect(state.status).toBe("lost");
    expect(state.obstacles).toEqual([]);
    expect(state.collectibles).toEqual([]);
    expect(stepRunner(state, spec, noInput, 16)).toEqual([]);
  });

  test("collectibles need a jump and add their points", () => {
    const spec = runnerSpec();
    const state = playingRunner(spec);
    state.obstacles = [];
    state.collectibles = [{ id: 1, collectibleIndex: 0, x: PLAYER_X, bob: 0 }];

    stepRunner(state, spec, noInput, 16);
    expect(state.score).toBe(0);
    expect(state.collectibles).toHaveLength(1);

    state.jumpOffset = 0;
    state.vy = 100;
    stepRunner(state, spec, noInput, 16);
    expect(state.score).toBe(0);

    state.jumpOffset = 20;
    state.vy = 100;
    const events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([
      { type: "collect", item: spec.collectibles[0]! },
    ]);
    expect(state.score).toBe(spec.collectibles[0]?.points ?? 0);
    expect(state.collectibles).toEqual([]);
  });

  test("runner wins at duration and HUD progress clamps", () => {
    const spec = runnerSpec({ duration_seconds: 1 });
    const state = playingRunner(spec);
    state.elapsedMs = 995;
    state.obstacles = [{ id: 1, obstacleIndex: 0, kind: "ground", x: 300 }];
    state.collectibles = [{ id: 2, collectibleIndex: 0, x: 300, bob: 0 }];
    const events = stepRunner(state, spec, noInput, 16);
    expect(events).toEqual([{ type: "win" }]);
    expect(state.status).toBe("won");
    expect(state.elapsedMs).toBe(1000);
    expect(state.obstacles).toEqual([]);
    expect(state.collectibles).toEqual([]);

    state.elapsedMs = 1500;
    const hud = getHud(state, spec);
    expect(hud.template).toBe("runner");
    expect(hud.timeLeftMs).toBe(0);
    expect(hud.progress).toBe(1);
    expect(hud.slowMs).toBe(0);
    expect(stepRunner(state, spec, noInput, 16)).toEqual([]);
  });

  test("runner HUD reports score and remaining time", () => {
    const spec = runnerSpec({ duration_seconds: 20, lives: 2 });
    const state = playingRunner(spec);
    state.score = 30;
    state.elapsedMs = 5000;
    state.lives = 1;
    const hud = getHud(state, spec);
    expect(hud).toMatchObject({
      status: "playing",
      score: 30,
      lives: 1,
      maxLives: 2,
      timeLeftMs: 15000,
      elapsedMs: 5000,
      progress: 0.25,
      template: "runner",
    });
  });

  test("constants match the playfield and ground", () => {
    expect(WORLD_WIDTH).toBe(480);
    expect(WORLD_HEIGHT).toBe(360);
    expect(GROUND_Y).toBe(292);
    expect(PLAYER_X).toBe(88);
  });
});
