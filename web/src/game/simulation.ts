import type {
  CatchBad,
  CatchGood,
  CatcherGameSpec,
  GameSpec,
  RunnerCollectible,
  RunnerGameSpec,
} from "./spec";

export const WORLD_WIDTH = 480;
export const WORLD_HEIGHT = 360;
export const GROUND_Y = 292;
export const PLAYER_X = 88;

export type GameStatus = "ready" | "playing" | "paused" | "won" | "lost";
export type PlayableGameSpec = CatcherGameSpec | RunnerGameSpec;

export interface GameInput {
  left: boolean;
  right: boolean;
  jump: boolean;
  slide: boolean;
  pointerX: number | null;
}

export function createInput(): GameInput {
  return { left: false, right: false, jump: false, slide: false, pointerX: null };
}

export type GameEvent =
  | { type: "catch"; item: CatchGood }
  | { type: "catch-bad"; item: CatchBad; damage: number }
  | { type: "slow" }
  | { type: "life" }
  | { type: "jump" }
  | { type: "slide" }
  | { type: "collect"; item: RunnerCollectible }
  | { type: "hit"; damage: number }
  | { type: "win" }
  | { type: "lose" };

export interface GameHud {
  status: GameStatus;
  score: number;
  lives: number;
  maxLives: number;
  timeLeftMs: number;
  elapsedMs: number;
  progress: number;
  template: PlayableGameSpec["template"];
  slowMs: number;
}

export interface CatcherItemState {
  id: number;
  kind: "good" | "bad";
  goodIndex: number;
  badIndex: number;
  x: number;
  y: number;
  vy: number;
  wobble: number;
  rotation: number;
}

export interface CatcherState {
  template: "catcher";
  status: GameStatus;
  elapsedMs: number;
  score: number;
  lives: number;
  maxLives: number;
  playerX: number;
  items: CatcherItemState[];
  spawnTimerMs: number;
  slowMs: number;
  nextId: number;
  random: () => number;
}

export interface RunnerObstacleState {
  id: number;
  obstacleIndex: number;
  kind: "ground" | "flying";
  x: number;
}

export interface RunnerCollectibleState {
  id: number;
  collectibleIndex: number;
  x: number;
  bob: number;
}

export interface RunnerState {
  template: "runner";
  status: GameStatus;
  elapsedMs: number;
  score: number;
  lives: number;
  maxLives: number;
  speedPx: number;
  jumpOffset: number;
  vy: number;
  slideMs: number;
  invulnMs: number;
  obstacles: RunnerObstacleState[];
  collectibles: RunnerCollectibleState[];
  spawnTimerMs: number;
  collectibleTimerMs: number;
  prevJump: boolean;
  prevSlide: boolean;
  nextId: number;
  random: () => number;
}

export type GameState = CatcherState | RunnerState;

// Catcher tuning (logical units are 480x360).
const CATCH_MIN_Y = 300;
const CATCH_MAX_Y = 350;
const BASKET_HALF_WIDTH = 44;
const CATCHER_MIN_X = 46;
const CATCHER_MAX_X = WORLD_WIDTH - CATCHER_MIN_X;
const CATCHER_KEY_SPEED = 310;
const CATCHER_POINTER_SPEED = 460;
const SLOW_FACTOR = 0.55;
const SLOW_DURATION_MS = 3200;
const BONUS_POINTS = 25;

// Runner tuning.
export const RUNNER_JUMP_VELOCITY = 390;
export const RUNNER_GRAVITY = 1150;
export const RUNNER_SLIDE_MS = 650;
export const RUNNER_INVULN_MS = 900;
export const RUNNER_CLEAR_JUMP_OFFSET = 40;
export const RUNNER_COLLECT_MIN_JUMP = 15;
const RUNNER_PLAYER_WIDTH = 32;
const RUNNER_OBSTACLE_WIDTH = 34;
const RUNNER_OBSTACLE_HIT_DISTANCE =
  (RUNNER_PLAYER_WIDTH + RUNNER_OBSTACLE_WIDTH) / 2;
const RUNNER_COLLECT_DISTANCE = 40;
const RUNNER_SPEED_BASE = 150;
const RUNNER_SPEED_PER_LEVEL = 35;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomIndex(random: () => number, length: number): number {
  if (length <= 0) return 0;
  return Math.min(length - 1, Math.floor(random() * length));
}

/** Small deterministic PRNG (mulberry32) for tests and replays. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isPlayableSpec(spec: GameSpec): spec is PlayableGameSpec {
  return spec.template === "catcher" || spec.template === "runner";
}

export function createCatcherState(
  spec: CatcherGameSpec,
  random: () => number = Math.random,
): CatcherState {
  return {
    template: "catcher",
    status: "ready",
    elapsedMs: 0,
    score: 0,
    lives: spec.lives,
    maxLives: spec.lives,
    playerX: WORLD_WIDTH / 2,
    items: [],
    spawnTimerMs: 0,
    slowMs: 0,
    nextId: 1,
    random,
  };
}

export function runnerSpeedFor(baseSpeed: number): number {
  return RUNNER_SPEED_BASE + baseSpeed * RUNNER_SPEED_PER_LEVEL;
}

export function createRunnerState(
  spec: RunnerGameSpec,
  random: () => number = Math.random,
): RunnerState {
  return {
    template: "runner",
    status: "ready",
    elapsedMs: 0,
    score: 0,
    lives: spec.lives,
    maxLives: spec.lives,
    speedPx: runnerSpeedFor(spec.base_speed),
    jumpOffset: 0,
    vy: 0,
    slideMs: 0,
    invulnMs: 0,
    obstacles: [],
    collectibles: [],
    spawnTimerMs: 0,
    collectibleTimerMs: 1100,
    prevJump: false,
    prevSlide: false,
    nextId: 1,
    random,
  };
}

export function createGameState(
  spec: PlayableGameSpec,
  random: () => number = Math.random,
): GameState {
  return spec.template === "catcher"
    ? createCatcherState(spec, random)
    : createRunnerState(spec, random);
}

/** Move a ready or paused game into the playing state. */
export function startGame(state: GameState): void {
  if (state.status === "ready" || state.status === "paused") {
    state.status = "playing";
  }
}

export function pauseGame(state: GameState): boolean {
  if (state.status !== "playing") return false;
  state.status = "paused";
  return true;
}

export function resumeGame(state: GameState): boolean {
  if (state.status !== "paused") return false;
  state.status = "playing";
  return true;
}

function spawnCatcherItem(state: CatcherState, spec: CatcherGameSpec): void {
  const spawnBad = spec.bad_items.length > 0 && state.random() < 0.3;
  const x = 44 + state.random() * (WORLD_WIDTH - 88);
  const baseSpeed = 92 + spec.fall_speed * 29;
  const vy = baseSpeed * (0.92 + state.random() * 0.16);
  const wobble = state.random() * Math.PI * 2;
  if (spawnBad && spec.bad_items.length > 0) {
    state.items.push({
      id: state.nextId++,
      kind: "bad",
      goodIndex: 0,
      badIndex: randomIndex(state.random, spec.bad_items.length),
      x,
      y: -24,
      vy,
      wobble,
      rotation: 0,
    });
    return;
  }
  if (spec.good_items.length === 0) return;
  state.items.push({
    id: state.nextId++,
    kind: "good",
    goodIndex: randomIndex(state.random, spec.good_items.length),
    badIndex: 0,
    x,
    y: -24,
    vy,
    wobble,
    rotation: 0,
  });
}

export function stepCatcher(
  state: CatcherState,
  spec: CatcherGameSpec,
  input: GameInput,
  dtMs: number,
): GameEvent[] {
  if (state.status !== "playing") return [];
  const dt = Math.min(Math.max(dtMs, 0), 100) / 1000;
  if (dt <= 0) return [];

  const events: GameEvent[] = [];
  state.elapsedMs += dt * 1000;
  state.slowMs = Math.max(0, state.slowMs - dt * 1000);
  const slowFactor = state.slowMs > 0 ? SLOW_FACTOR : 1;

  if (input.pointerX !== null) {
    const maxStep = CATCHER_POINTER_SPEED * dt;
    state.playerX += clamp(input.pointerX - state.playerX, -maxStep, maxStep);
  } else {
    const direction = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    state.playerX += direction * CATCHER_KEY_SPEED * dt;
  }
  state.playerX = clamp(state.playerX, CATCHER_MIN_X, CATCHER_MAX_X);

  state.spawnTimerMs -= dt * 1000;
  let spawns = 0;
  while (state.spawnTimerMs <= 0 && spawns < 4) {
    spawnCatcherItem(state, spec);
    state.spawnTimerMs += spec.spawn_interval_ms;
    spawns += 1;
  }

  const remaining: CatcherItemState[] = [];
  for (const item of state.items) {
    item.y += item.vy * slowFactor * dt;
    item.rotation += (item.kind === "bad" ? 1.4 : 0.7) * dt;
    item.x = clamp(
      item.x + Math.sin(state.elapsedMs / 350 + item.wobble) * 10 * dt,
      24,
      WORLD_WIDTH - 24,
    );
    const caught =
      item.y >= CATCH_MIN_Y &&
      item.y <= CATCH_MAX_Y &&
      Math.abs(item.x - state.playerX) <= BASKET_HALF_WIDTH;

    if (caught) {
      if (item.kind === "bad") {
        const bad = spec.bad_items[item.badIndex];
        if (bad) {
          state.lives = Math.max(0, state.lives - bad.damage);
          events.push({ type: "catch-bad", item: bad, damage: bad.damage });
          if (state.lives === 0) {
            state.status = "lost";
            state.items = [];
            events.push({ type: "lose" });
            return events;
          }
        }
      } else {
        const good = spec.good_items[item.goodIndex];
        if (good) {
          state.score += good.points;
          events.push({ type: "catch", item: good });
          if (good.effect === "life") {
            if (state.lives < state.maxLives) {
              state.lives += 1;
              events.push({ type: "life" });
            }
          } else if (good.effect === "slow") {
            state.slowMs = SLOW_DURATION_MS;
            events.push({ type: "slow" });
          } else if (good.effect === "bonus") {
            state.score += BONUS_POINTS;
          }
        }
      }
      continue;
    }
    if (item.y <= WORLD_HEIGHT + 36) remaining.push(item);
  }
  state.items = remaining;

  if (state.elapsedMs >= spec.duration_seconds * 1000) {
    state.elapsedMs = spec.duration_seconds * 1000;
    state.status = "won";
    state.items = [];
    events.push({ type: "win" });
  }
  return events;
}

export function stepRunner(
  state: RunnerState,
  spec: RunnerGameSpec,
  input: GameInput,
  dtMs: number,
): GameEvent[] {
  if (state.status !== "playing") return [];
  const dt = Math.min(Math.max(dtMs, 0), 100) / 1000;
  if (dt <= 0) return [];

  const events: GameEvent[] = [];
  state.elapsedMs += dt * 1000;
  state.invulnMs = Math.max(0, state.invulnMs - dt * 1000);

  if (
    input.jump &&
    !state.prevJump &&
    state.jumpOffset <= 0 &&
    state.slideMs <= 0
  ) {
    state.vy = RUNNER_JUMP_VELOCITY;
    state.jumpOffset = 0.01;
    events.push({ type: "jump" });
  }
  state.prevJump = input.jump;

  if (
    input.slide &&
    !state.prevSlide &&
    state.jumpOffset <= 0 &&
    state.slideMs <= 0
  ) {
    state.slideMs = RUNNER_SLIDE_MS;
    events.push({ type: "slide" });
  }
  state.prevSlide = input.slide;

  if (state.jumpOffset > 0 || state.vy > 0) {
    state.jumpOffset += state.vy * dt;
    state.vy -= RUNNER_GRAVITY * dt;
    if (state.jumpOffset <= 0) {
      state.jumpOffset = 0;
      state.vy = 0;
    }
  }
  if (state.slideMs > 0) {
    state.slideMs = Math.max(0, state.slideMs - dt * 1000);
  }

  state.spawnTimerMs -= dt * 1000;
  let spawnCount = 0;
  while (state.spawnTimerMs <= 0 && spawnCount < 3) {
    const index = randomIndex(state.random, spec.obstacles.length);
    const obstacle = spec.obstacles[index];
    if (obstacle) {
      state.obstacles.push({
        id: state.nextId++,
        obstacleIndex: index,
        kind: obstacle.kind,
        x: WORLD_WIDTH + 44,
      });
    }
    state.spawnTimerMs += spec.obstacle_interval_ms;
    spawnCount += 1;
  }

  if (spec.collectibles.length > 0) {
    state.collectibleTimerMs -= dt * 1000;
    let collectibleCount = 0;
    while (state.collectibleTimerMs <= 0 && collectibleCount < 2) {
      state.collectibles.push({
        id: state.nextId++,
        collectibleIndex: randomIndex(state.random, spec.collectibles.length),
        x: WORLD_WIDTH + 30,
        bob: state.random() * Math.PI * 2,
      });
      state.collectibleTimerMs += Math.max(1300, spec.obstacle_interval_ms * 1.8);
      collectibleCount += 1;
    }
  }

  const dx = state.speedPx * dt;
  for (const obstacle of state.obstacles) obstacle.x -= dx;
  for (const collectible of state.collectibles) collectible.x -= dx;

  const remainingObstacles: RunnerObstacleState[] = [];
  for (const obstacle of state.obstacles) {
    const overlappingPlayer =
      Math.abs(obstacle.x - PLAYER_X) < RUNNER_OBSTACLE_HIT_DISTANCE;
    if (overlappingPlayer && state.invulnMs <= 0) {
      const groundHit =
        obstacle.kind === "ground" &&
        state.jumpOffset < RUNNER_CLEAR_JUMP_OFFSET;
      const flyingHit = obstacle.kind === "flying" && state.slideMs <= 0;
      if (groundHit || flyingHit) {
        state.lives = Math.max(0, state.lives - 1);
        state.invulnMs = RUNNER_INVULN_MS;
        events.push({ type: "hit", damage: 1 });
        if (state.lives === 0) {
          state.status = "lost";
          state.obstacles = [];
          state.collectibles = [];
          events.push({ type: "lose" });
          return events;
        }
        continue;
      }
    }
    if (obstacle.x >= -48) remainingObstacles.push(obstacle);
  }
  state.obstacles = remainingObstacles;

  const remainingCollectibles: RunnerCollectibleState[] = [];
  for (const collectible of state.collectibles) {
    const overlappingPlayer =
      Math.abs(collectible.x - PLAYER_X) < RUNNER_COLLECT_DISTANCE;
    const collected =
      overlappingPlayer && state.jumpOffset >= RUNNER_COLLECT_MIN_JUMP;
    if (collected) {
      const item = spec.collectibles[collectible.collectibleIndex];
      if (item) {
        state.score += item.points;
        events.push({ type: "collect", item });
      }
      continue;
    }
    if (collectible.x >= -36) remainingCollectibles.push(collectible);
  }
  state.collectibles = remainingCollectibles;

  if (state.elapsedMs >= spec.duration_seconds * 1000) {
    state.elapsedMs = spec.duration_seconds * 1000;
    state.status = "won";
    state.obstacles = [];
    state.collectibles = [];
    events.push({ type: "win" });
  }
  return events;
}

export function stepGame(
  state: GameState,
  spec: PlayableGameSpec,
  input: GameInput,
  dtMs: number,
): GameEvent[] {
  if (state.template === "catcher" && spec.template === "catcher") {
    return stepCatcher(state, spec, input, dtMs);
  }
  if (state.template === "runner" && spec.template === "runner") {
    return stepRunner(state, spec, input, dtMs);
  }
  return [];
}

export function getHud(state: GameState, spec: PlayableGameSpec): GameHud {
  const durationMs = spec.duration_seconds * 1000;
  const elapsed = Math.min(state.elapsedMs, durationMs);
  return {
    status: state.status,
    score: state.score,
    lives: state.lives,
    maxLives: state.maxLives,
    timeLeftMs: Math.max(0, durationMs - elapsed),
    elapsedMs: state.elapsedMs,
    progress: durationMs > 0 ? Math.min(1, elapsed / durationMs) : 1,
    template: state.template,
    slowMs: state.template === "catcher" ? state.slowMs : 0,
  };
}
