import { describe, expect, test } from "bun:test";

import {
  DEMO_CATCHER_SPEC,
  DEMO_MATCH_SPEC,
  DEMO_RUNNER_SPEC,
  DEMO_WHACK_SPEC,
} from "../demo-specs";
import {
  GROUND_Y,
  MATCH_MISMATCH_HOLD_MS,
  MATCH_PAIR_POINTS,
  PLAYER_X,
  WHACK_BOUNDS,
  WHACK_SLOT_COUNT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  activateMatchCursor,
  createCatcherState,
  createGameState,
  createInput,
  createMatchState,
  createRunnerState,
  createSeededRandom,
  createWhackState,
  flipCardAt,
  getHud,
  isPlayableSpec,
  matchCardCount,
  matchCardIndexAt,
  matchCardRect,
  matchLayout,
  moveMatchCursor,
  moveWhackCursor,
  pauseGame,
  resumeGame,
  roundDurationMs,
  runnerSpeedFor,
  startGame,
  stepCatcher,
  stepGame,
  stepMatch,
  stepRunner,
  stepWhack,
  whackSlot,
  whackSlotAt,
  whackSlotCenter,
  type CatcherItemState,
  type CatcherState,
  type GameInput,
  type MatchState,
  type RunnerState,
  type WhackState,
} from "../simulation";
import type {
  CatcherGameSpec,
  GameSpec,
  MatchGameSpec,
  RunnerGameSpec,
  WhackGameSpec,
} from "../spec";

function catcherSpec(overrides: Partial<CatcherGameSpec> = {}): CatcherGameSpec {
  return { ...DEMO_CATCHER_SPEC, ...overrides };
}

function runnerSpec(overrides: Partial<RunnerGameSpec> = {}): RunnerGameSpec {
  return { ...DEMO_RUNNER_SPEC, ...overrides };
}

function whackSpec(overrides: Partial<WhackGameSpec> = {}): WhackGameSpec {
  return { ...DEMO_WHACK_SPEC, ...overrides };
}

function matchSpec(overrides: Partial<MatchGameSpec> = {}): MatchGameSpec {
  return { ...DEMO_MATCH_SPEC, ...overrides };
}

function playingWhack(spec: WhackGameSpec, random = createSeededRandom(7)): WhackState {
  const state = createWhackState(spec, random);
  startGame(state);
  return state;
}

function playingMatch(spec: MatchGameSpec, random = createSeededRandom(7)): MatchState {
  const state = createMatchState(spec, random);
  startGame(state);
  return state;
}

/** Deterministic sequence helper: returns values in order, then repeats the last. */
function sequenceRandom(values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[Math.min(index, values.length - 1)] ?? 0.5;
    index += 1;
    return value;
  };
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

  test("all four templates are playable and unknown templates are rejected", () => {
    expect(isPlayableSpec(DEMO_CATCHER_SPEC)).toBe(true);
    expect(isPlayableSpec(DEMO_RUNNER_SPEC)).toBe(true);
    expect(isPlayableSpec(DEMO_WHACK_SPEC)).toBe(true);
    expect(isPlayableSpec(DEMO_MATCH_SPEC)).toBe(true);
    const unknown = { ...DEMO_CATCHER_SPEC, template: "memory" } as unknown as GameSpec;
    expect(isPlayableSpec(unknown)).toBe(false);
    expect(isPlayableSpec(null as unknown as GameSpec)).toBe(false);
  });

  test("createGameState chooses state by template", () => {
    expect(createGameState(DEMO_CATCHER_SPEC).template).toBe("catcher");
    expect(createGameState(DEMO_RUNNER_SPEC).template).toBe("runner");
    expect(createGameState(DEMO_WHACK_SPEC).template).toBe("whack");
    expect(createGameState(DEMO_MATCH_SPEC).template).toBe("match");
  });

  test("roundDurationMs maps each template's timer field", () => {
    expect(roundDurationMs(DEMO_CATCHER_SPEC)).toBe(
      DEMO_CATCHER_SPEC.duration_seconds * 1000,
    );
    expect(roundDurationMs(DEMO_RUNNER_SPEC)).toBe(DEMO_RUNNER_SPEC.duration_seconds * 1000);
    expect(roundDurationMs(DEMO_WHACK_SPEC)).toBe(
      DEMO_WHACK_SPEC.round_duration_seconds * 1000,
    );
    expect(roundDurationMs(DEMO_MATCH_SPEC)).toBe(
      DEMO_MATCH_SPEC.time_limit_seconds * 1000,
    );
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
      peekMs: 0,
      pairsMatched: 0,
      pairsTotal: 0,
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

describe("whack geometry and simulation", () => {
  test("slot centres and hit-testing cover the 3x3 grid", () => {
    expect(WHACK_SLOT_COUNT).toBe(9);
    expect(whackSlotCenter(0)).toEqual({ x: 108, y: 100 });
    expect(whackSlotCenter(4)).toEqual({ x: 240, y: 192 });
    expect(whackSlotCenter(8)).toEqual({ x: 372, y: 284 });
    expect(whackSlotCenter(-3)).toEqual(whackSlotCenter(0));
    expect(whackSlotCenter(99)).toEqual(whackSlotCenter(8));

    for (let slot = 0; slot < WHACK_SLOT_COUNT; slot += 1) {
      const center = whackSlotCenter(slot);
      expect(whackSlotAt(center.x, center.y)).toBe(slot);
    }
    expect(whackSlotAt(WHACK_BOUNDS.left, WHACK_BOUNDS.top)).toBe(0);
    expect(
      whackSlotAt(
        WHACK_BOUNDS.left + WHACK_BOUNDS.cellW - 0.01,
        WHACK_BOUNDS.top + WHACK_BOUNDS.cellH - 0.01,
      ),
    ).toBe(0);
    expect(whackSlotAt(WHACK_BOUNDS.left - 1, WHACK_BOUNDS.top)).toBeNull();
    expect(whackSlotAt(WHACK_BOUNDS.left, WHACK_BOUNDS.top - 1)).toBeNull();
    expect(whackSlotAt(WHACK_BOUNDS.left + WHACK_BOUNDS.cellW * 3, 100)).toBeNull();
    expect(whackSlotAt(100, WHACK_BOUNDS.top + WHACK_BOUNDS.cellH * 3)).toBeNull();
  });

  test("initial Whack state matches the spec and ignores steps until started", () => {
    const spec = whackSpec({ lives: 2 });
    const state = createWhackState(spec, createSeededRandom(1));
    expect(state.template).toBe("whack");
    expect(state.status).toBe("ready");
    expect(state.score).toBe(0);
    expect(state.lives).toBe(2);
    expect(state.maxLives).toBe(2);
    expect(state.entities).toEqual([]);
    expect(state.spawnTimerMs).toBe(0);
    expect(state.cursor).toBe(4);
    expect(stepWhack(state, spec, noInput, 50)).toEqual([]);
    expect(state.elapsedMs).toBe(0);
  });

  test("spawns targets and bombs on free slots with remaining lifetime", () => {
    const spec = whackSpec({
      spawn_interval_ms: 750,
      target_lifetime_ms: 1100,
      lives: 3,
    });
    const targetState = playingWhack(spec, sequenceRandom([0.9, 0, 0.5, 0]));
    stepWhack(targetState, spec, noInput, 50);
    expect(targetState.elapsedMs).toBe(50);
    expect(targetState.spawnTimerMs).toBe(700);
    expect(targetState.entities).toHaveLength(1);
    expect(targetState.entities[0]).toMatchObject({
      slot: 0,
      kind: "target",
      targetIndex: 0,
      remainingMs: 1050,
      wobble: Math.PI,
    });

    const bombState = playingWhack(spec, sequenceRandom([0.1, 0.5, 0.25, 0]));
    stepWhack(bombState, spec, noInput, 50);
    expect(bombState.entities).toHaveLength(1);
    expect(bombState.entities[0]).toMatchObject({
      slot: 4,
      kind: "bomb",
      bombIndex: 0,
      remainingMs: 1050,
    });
  });

  test("never spawns a bomb when the spec has no bombs", () => {
    const spec = whackSpec({ bombs: [] });
    const state = playingWhack(spec, () => 0);
    stepWhack(state, spec, noInput, 50);
    expect(state.entities).toHaveLength(1);
    expect(state.entities[0]?.kind).toBe("target");
  });

  test("skips spawning when all nine slots are occupied", () => {
    const spec = whackSpec({ spawn_interval_ms: 500 });
    const state = playingWhack(spec, createSeededRandom(2));
    state.entities = Array.from({ length: WHACK_SLOT_COUNT }, (_, slot) => ({
      id: slot + 1,
      slot,
      kind: "target" as const,
      targetIndex: 0,
      bombIndex: 0,
      remainingMs: 2000,
      wobble: 0,
    }));
    state.spawnTimerMs = 0;
    stepWhack(state, spec, noInput, 50);
    expect(state.entities).toHaveLength(WHACK_SLOT_COUNT);
    expect(state.nextId).toBe(1);
    expect(state.spawnTimerMs).toBe(450);
  });

  test("caps spawns per step and expires entities after their lifetime", () => {
    const rapid = whackSpec({
      spawn_interval_ms: 30,
      target_lifetime_ms: 1500,
    });
    const rapidState = playingWhack(rapid, createSeededRandom(3));
    stepWhack(rapidState, rapid, noInput, 100);
    expect(rapidState.entities).toHaveLength(4);
    expect(rapidState.spawnTimerMs).toBeCloseTo(20, 5);

    const slow = whackSpec({
      spawn_interval_ms: 5000,
      target_lifetime_ms: 500,
    });
    const state = playingWhack(slow, sequenceRandom([0.9, 0, 0.5, 0]));
    stepWhack(state, slow, noInput, 100);
    expect(state.entities).toHaveLength(1);
    expect(state.entities[0]?.remainingMs).toBe(400);
    for (let i = 0; i < 3; i += 1) stepWhack(state, slow, noInput, 100);
    expect(state.entities).toHaveLength(1);
    const expiryEvents = stepWhack(state, slow, noInput, 100);
    expect(expiryEvents).toEqual([]);
    expect(state.entities).toEqual([]);
  });

  test("whacking a target scores, removes it and moves the cursor", () => {
    const spec = whackSpec();
    const state = playingWhack(spec, sequenceRandom([0.9, 0, 0.5, 2]));
    stepWhack(state, spec, noInput, 50);
    expect(state.entities[0]?.targetIndex).toBe(2);
    const target = spec.targets[2]!;
    const events = whackSlot(state, spec, 0);
    expect(events).toEqual([{ type: "whack", item: target }]);
    expect(state.score).toBe(target.points);
    expect(state.entities).toEqual([]);
    expect(state.cursor).toBe(0);
  });

  test("whacking an empty or invalid slot behaves safely", () => {
    const spec = whackSpec();
    const state = playingWhack(spec);
    expect(whackSlot(state, spec, 0)).toEqual([{ type: "whiff", slot: 0 }]);
    expect(state.cursor).toBe(0);
    expect(whackSlot(state, spec, -1)).toEqual([]);
    expect(whackSlot(state, spec, 9)).toEqual([]);
    expect(whackSlot(state, spec, 1.5)).toEqual([]);
    expect(state.score).toBe(0);
  });

  test("whacking bombs costs lives, ends on zero and clears the board", () => {
    const spec = whackSpec({ lives: 2 });
    const state = playingWhack(spec, sequenceRandom([0.1, 0, 0.5, 0]));
    stepWhack(state, spec, noInput, 50);
    const bomb = spec.bombs[0]!;
    let events = whackSlot(state, spec, 0);
    expect(events).toEqual([{ type: "bomb", item: bomb, damage: 1 }]);
    expect(state.lives).toBe(1);
    expect(state.status).toBe("playing");

    state.entities = [
      {
        id: 99,
        slot: 0,
        kind: "bomb",
        targetIndex: 0,
        bombIndex: 0,
        remainingMs: 800,
        wobble: 0,
      },
    ];
    events = whackSlot(state, spec, 0);
    expect(events).toEqual([
      { type: "bomb", item: bomb, damage: 1 },
      { type: "lose" },
    ]);
    expect(state.lives).toBe(0);
    expect(state.status).toBe("lost");
    expect(state.entities).toEqual([]);
    expect(whackSlot(state, spec, 0)).toEqual([]);
  });

  test("cursor movement clamps to the 3x3 grid", () => {
    const state = playingWhack(whackSpec());
    state.cursor = 4;
    expect(moveWhackCursor(state, "up")).toBe(1);
    expect(moveWhackCursor(state, "left")).toBe(0);
    expect(moveWhackCursor(state, "left")).toBe(0);
    expect(moveWhackCursor(state, "down")).toBe(3);
    expect(moveWhackCursor(state, "right")).toBe(4);
    expect(moveWhackCursor(state, "down")).toBe(7);
    expect(moveWhackCursor(state, "right")).toBe(8);
    expect(moveWhackCursor(state, "down")).toBe(8);
    state.status = "ready";
    expect(moveWhackCursor(state, "left")).toBe(8);
  });

  test("Whack wins at round end, clamps dt and reports HUD fields", () => {
    const spec = whackSpec({ round_duration_seconds: 10, lives: 2 });
    const state = playingWhack(spec, createSeededRandom(4));
    state.elapsedMs = 9995;
    state.entities = [
      {
        id: 5,
        slot: 1,
        kind: "target",
        targetIndex: 0,
        bombIndex: 0,
        remainingMs: 900,
        wobble: 0,
      },
    ];
    const events = stepWhack(state, spec, noInput, 5000);
    expect(state.elapsedMs).toBe(10000);
    expect(events).toEqual([{ type: "win" }]);
    expect(state.status).toBe("won");
    expect(state.entities).toEqual([]);
    expect(stepWhack(state, spec, noInput, 50)).toEqual([]);

    const hudState = playingWhack(whackSpec({ round_duration_seconds: 10, lives: 2 }));
    hudState.score = 35;
    hudState.elapsedMs = 2500;
    hudState.lives = 1;
    const hud = getHud(hudState, whackSpec({ round_duration_seconds: 10, lives: 2 }));
    expect(hud).toEqual({
      status: "playing",
      score: 35,
      lives: 1,
      maxLives: 2,
      timeLeftMs: 7500,
      elapsedMs: 2500,
      progress: 0.25,
      template: "whack",
      slowMs: 0,
      peekMs: 0,
      pairsMatched: 0,
      pairsTotal: 0,
    });
  });
});

describe("match geometry and simulation", () => {
  test("deck contains two of every card and is deterministic with a seed", () => {
    const spec = matchSpec();
    const first = createMatchState(spec, createSeededRandom(5));
    const second = createMatchState(spec, createSeededRandom(5));
    expect(first.template).toBe("match");
    expect(first.status).toBe("ready");
    expect(first.cards).toHaveLength(matchCardCount(spec));
    expect(first.cards.map((card) => card.itemIndex)).toEqual(
      second.cards.map((card) => card.itemIndex),
    );
    const counts = new Map<number, number>();
    for (const card of first.cards) {
      counts.set(card.itemIndex, (counts.get(card.itemIndex) ?? 0) + 1);
      expect(card.faceUp).toBe(false);
      expect(card.matched).toBe(false);
    }
    expect([...counts.values()]).toEqual([2, 2, 2, 2]);
    expect(first.selected).toBeNull();
    expect(first.mismatch).toBeNull();
    expect(first.mismatchMs).toBe(0);
    expect(first.peekRemainingMs).toBe(spec.peek_ms);
    expect(first.cursor).toBe(0);
    expect(first.pairsMatched).toBe(0);
    expect(first.totalPairs).toBe(4);
    expect(first.lives).toBe(0);
    expect(first.maxLives).toBe(0);
  });

  test("layout keeps cards inside the playfield and maps points to card indices", () => {
    const spec = matchSpec();
    const layout = matchLayout(spec);
    expect(layout).toMatchObject({ cols: 4, rows: 2, cardW: 88, cardH: 96, gap: 12, top: 93 });
    const rects = Array.from({ length: 8 }, (_, index) => matchCardRect(spec, index));
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(WORLD_WIDTH);
      expect(rect.y + rect.h).toBeLessThanOrEqual(WORLD_HEIGHT);
      expect(rect.w).toBe(88);
      expect(rect.h).toBe(96);
    }
    expect(rects[0]).toEqual({ x: 46, y: 93, w: 88, h: 96 });
    expect(rects[1]!.x).toBe(146);
    expect(rects[4]!.y).toBe(201);
    for (let index = 0; index < 8; index += 1) {
      const rect = rects[index]!;
      expect(matchCardIndexAt(spec, rect.x + rect.w / 2, rect.y + rect.h / 2)).toBe(index);
      expect(matchCardIndexAt(spec, rect.x, rect.y)).toBe(index);
      expect(matchCardIndexAt(spec, rect.x + rect.w, rect.y + rect.h)).toBe(index);
    }
    expect(matchCardIndexAt(spec, rects[0]!.x + 94, rects[0]!.y + 40)).toBeNull();
    expect(matchCardIndexAt(spec, 10, 10)).toBeNull();
    expect(matchCardIndexAt(spec, 470, 350)).toBeNull();
  });

  test("eight pairs fit a 4x4 grid and five pairs centre the last row", () => {
    const eightPairs = matchSpec({ card_pairs: 8 });
    const layout8 = matchLayout(eightPairs);
    expect(layout8).toMatchObject({ cols: 4, rows: 4, cardW: 88, cardH: 59, gap: 12, top: 59 });
    const last8 = matchCardRect(eightPairs, 15);
    expect(last8.y + last8.h).toBeLessThanOrEqual(WORLD_HEIGHT);
    expect(last8.x + last8.w).toBeLessThanOrEqual(WORLD_WIDTH);

    const fivePairs = matchSpec({ card_pairs: 5 });
    expect(matchLayout(fivePairs).rows).toBe(3);
    const row2First = matchCardRect(fivePairs, 8);
    const row2Second = matchCardRect(fivePairs, 9);
    expect(row2First.x).toBe(146);
    expect(row2Second.x).toBe(246);
    expect(matchCardIndexAt(fivePairs, row2Second.x + 20, row2Second.y + 20)).toBe(9);
  });

  test("peek reveals all cards, blocks flips and ends once", () => {
    const spec = matchSpec({ peek_ms: 300 });
    const state = playingMatch(spec, createSeededRandom(1));
    expect(flipCardAt(state, spec, 0)).toEqual([]);
    expect(state.cards.every((card) => !card.faceUp)).toBe(true);

    let events = stepMatch(state, spec, noInput, 100);
    expect(events).toEqual([]);
    expect(state.peekRemainingMs).toBe(200);
    expect(flipCardAt(state, spec, 0)).toEqual([]);

    stepMatch(state, spec, noInput, 100);
    expect(state.peekRemainingMs).toBe(100);
    events = stepMatch(state, spec, noInput, 100);
    expect(events).toEqual([{ type: "peek-end" }]);
    expect(state.peekRemainingMs).toBe(0);
    expect(stepMatch(state, spec, noInput, 100)).toEqual([]);
  });

  const noPeek = (random = createSeededRandom(8)) =>
    playingMatch(matchSpec({ peek_ms: 0 }), random);

  test("flipping a matching pair scores once, marks both matched and can win", () => {
    const spec = matchSpec({ peek_ms: 0 });
    const state = noPeek();
    const positions = new Map<number, number[]>();
    state.cards.forEach((card, index) => {
      const list = positions.get(card.itemIndex) ?? [];
      list.push(index);
      positions.set(card.itemIndex, list);
    });
    const [a1, a2] = positions.get(0)!;

    let events = flipCardAt(state, spec, a1!);
    expect(events).toEqual([{ type: "flip", card: spec.card_items[0]! }]);
    expect(state.cards[a1!]?.faceUp).toBe(true);
    expect(state.selected).toBe(a1);
    expect(state.cursor).toBe(a1);
    expect(flipCardAt(state, spec, a1!)).toEqual([]);
    expect(flipCardAt(state, spec, -1)).toEqual([]);
    expect(flipCardAt(state, spec, 8)).toEqual([]);

    events = flipCardAt(state, spec, a2!);
    expect(events).toEqual([
      { type: "match", item: spec.card_items[0]!, points: MATCH_PAIR_POINTS },
    ]);
    expect(state.cards[a1!]?.matched).toBe(true);
    expect(state.cards[a2!]?.matched).toBe(true);
    expect(state.cards[a1!]?.faceUp).toBe(true);
    expect(state.selected).toBeNull();
    expect(state.pairsMatched).toBe(1);
    expect(state.score).toBe(100);
    expect(state.status).toBe("playing");
    expect(flipCardAt(state, spec, a1!)).toEqual([]);

    for (const itemIndex of [1, 2, 3]) {
      const [b1, b2] = positions.get(itemIndex)!;
      flipCardAt(state, spec, b1!);
      const last = itemIndex === 3;
      const pairEvents = flipCardAt(state, spec, b2!);
      expect(pairEvents[0]).toEqual({
        type: "match",
        item: spec.card_items[itemIndex]!,
        points: MATCH_PAIR_POINTS,
      });
      if (last) {
        expect(pairEvents[1]).toEqual({ type: "win" });
      }
    }
    expect(state.status).toBe("won");
    expect(state.pairsMatched).toBe(4);
    expect(state.score).toBe(400);
    expect(flipCardAt(state, spec, 0)).toEqual([]);
    expect(stepMatch(state, spec, noInput, 100)).toEqual([]);
  });

  test("mismatches hold both cards face up, then flip them back after the hold", () => {
    const spec = matchSpec({ peek_ms: 0 });
    const state = noPeek();
    const first = state.cards.findIndex((card) => card.itemIndex === 0);
    const second = state.cards.findIndex((card) => card.itemIndex === 1);
    expect(flipCardAt(state, spec, first)).toHaveLength(1);
    const events = flipCardAt(state, spec, second);
    expect(events).toEqual([
      { type: "mismatch", item: spec.card_items[state.cards[second]!.itemIndex]! },
    ]);
    expect(state.cards[first]?.faceUp).toBe(true);
    expect(state.cards[second]?.faceUp).toBe(true);
    expect(state.selected).toBeNull();
    expect(state.mismatch).toEqual([first, second]);
    expect(state.mismatchMs).toBe(MATCH_MISMATCH_HOLD_MS);
    expect(state.pairsMatched).toBe(0);
    expect(state.score).toBe(0);

    // Inputs are ignored while a mismatch is showing.
    const third = state.cards.findIndex(
      (card, index) => index !== first && index !== second && card.itemIndex === 2,
    );
    expect(flipCardAt(state, spec, third)).toEqual([]);
    expect(state.selected).toBeNull();

    for (let i = 0; i < 7; i += 1) {
      expect(stepMatch(state, spec, noInput, 100)).toEqual([]);
      expect(state.mismatchMs).toBeCloseTo(MATCH_MISMATCH_HOLD_MS - 100 * (i + 1), 5);
    }
    const endEvents = stepMatch(state, spec, noInput, 100);
    expect(endEvents).toEqual([{ type: "mismatch-end" }]);
    expect(state.mismatchMs).toBe(0);
    expect(state.mismatch).toBeNull();
    expect(state.cards[first]?.faceUp).toBe(false);
    expect(state.cards[second]?.faceUp).toBe(false);

    // Cards can be flipped again once the mismatch is cleared.
    expect(flipCardAt(state, spec, first)).toHaveLength(1);
  });

  test("Match loses when the time limit runs out", () => {
    const spec = matchSpec({ peek_ms: 0, time_limit_seconds: 30 });
    const state = noPeek();
    state.elapsedMs = 29_980;
    const events = stepMatch(state, spec, noInput, 50);
    expect(events).toEqual([{ type: "lose" }]);
    expect(state.elapsedMs).toBe(30_000);
    expect(state.status).toBe("lost");
    expect(flipCardAt(state, spec, 0)).toEqual([]);
    expect(stepMatch(state, spec, noInput, 100)).toEqual([]);
  });

  test("cursor navigation moves across rows and clamps at edges", () => {
    const spec = matchSpec({ peek_ms: 0 });
    const state = noPeek();
    expect(state.cursor).toBe(0);
    expect(moveMatchCursor(state, spec, "left")).toBe(0);
    expect(moveMatchCursor(state, spec, "up")).toBe(0);
    expect(moveMatchCursor(state, spec, "right")).toBe(1);
    expect(moveMatchCursor(state, spec, "down")).toBe(5);
    expect(moveMatchCursor(state, spec, "right")).toBe(6);
    expect(moveMatchCursor(state, spec, "left")).toBe(5);
    expect(moveMatchCursor(state, spec, "up")).toBe(1);
    expect(moveMatchCursor(state, spec, "left")).toBe(0);
    state.cursor = 3;
    expect(moveMatchCursor(state, spec, "right")).toBe(3);
    state.cursor = 7;
    expect(moveMatchCursor(state, spec, "down")).toBe(7);

    const fivePairs = matchSpec({ peek_ms: 0, card_pairs: 5 });
    const tenState = playingMatch(fivePairs, createSeededRandom(9));
    tenState.cursor = 7;
    expect(moveMatchCursor(tenState, fivePairs, "down")).toBe(9);
    expect(moveMatchCursor(tenState, fivePairs, "left")).toBe(8);

    tenState.status = "ready";
    expect(moveMatchCursor(tenState, fivePairs, "right")).toBe(8);
  });

  test("activateMatchCursor flips the cursor card", () => {
    const spec = matchSpec({ peek_ms: 0 });
    const state = noPeek();
    state.cursor = 2;
    const events = activateMatchCursor(state, spec);
    expect(events).toEqual([
      { type: "flip", card: spec.card_items[state.cards[2]!.itemIndex]! },
    ]);
    expect(state.cards[2]?.faceUp).toBe(true);
    expect(state.selected).toBe(2);
  });

  test("Match HUD reports pairs, peek state, score and progress", () => {
    const spec = matchSpec({ peek_ms: 400, time_limit_seconds: 60 });
    const state = playingMatch(spec, createSeededRandom(2));
    state.score = 200;
    state.pairsMatched = 2;
    state.elapsedMs = 6000;
    state.peekRemainingMs = 120;
    const hud = getHud(state, spec);
    expect(hud).toEqual({
      status: "playing",
      score: 200,
      lives: 0,
      maxLives: 0,
      timeLeftMs: 54000,
      elapsedMs: 6000,
      progress: 0.1,
      template: "match",
      slowMs: 0,
      peekMs: 120,
      pairsMatched: 2,
      pairsTotal: 4,
    });
  });

  test("stepGame dispatches Whack and Match only to matching states", () => {
    const whack = playingWhack(whackSpec({ round_duration_seconds: 10 }));
    const match = noPeek(createSeededRandom(1));
    stepGame(whack, whackSpec(), noInput, 100);
    stepGame(match, matchSpec({ peek_ms: 0 }), noInput, 100);
    expect(whack.elapsedMs).toBeCloseTo(100, 5);
    expect(match.elapsedMs).toBeCloseTo(100, 5);

    const wrongWhack = playingWhack(whackSpec());
    expect(stepGame(wrongWhack, matchSpec(), noInput, 100)).toEqual([]);
    expect(wrongWhack.elapsedMs).toBe(0);
    const wrongMatch = noPeek(createSeededRandom(1));
    expect(stepGame(wrongMatch, whackSpec(), noInput, 100)).toEqual([]);
    expect(wrongMatch.elapsedMs).toBe(0);
  });
});
