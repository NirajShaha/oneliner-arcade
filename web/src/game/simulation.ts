import type {
  CatchBad,
  CatchGood,
  CatcherGameSpec,
  GameSpec,
  MatchCard,
  MatchGameSpec,
  RunnerCollectible,
  RunnerGameSpec,
  WhackBomb,
  WhackGameSpec,
  WhackTarget,
} from "./spec";

export const WORLD_WIDTH = 480;
export const WORLD_HEIGHT = 360;
export const GROUND_Y = 292;
export const PLAYER_X = 88;

export type GameStatus = "ready" | "playing" | "paused" | "won" | "lost";
export type PlayableGameSpec =
  | CatcherGameSpec
  | RunnerGameSpec
  | WhackGameSpec
  | MatchGameSpec;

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
  | { type: "whack"; item: WhackTarget }
  | { type: "bomb"; item: WhackBomb; damage: number }
  | { type: "whiff"; slot: number }
  | { type: "flip"; card: MatchCard }
  | { type: "match"; item: MatchCard; points: number }
  | { type: "mismatch"; item: MatchCard }
  | { type: "mismatch-end" }
  | { type: "peek-end" }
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
  peekMs: number;
  pairsMatched: number;
  pairsTotal: number;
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

export interface WhackEntityState {
  id: number;
  slot: number;
  kind: "target" | "bomb";
  targetIndex: number;
  bombIndex: number;
  remainingMs: number;
  wobble: number;
}

export interface WhackState {
  template: "whack";
  status: GameStatus;
  elapsedMs: number;
  score: number;
  lives: number;
  maxLives: number;
  entities: WhackEntityState[];
  spawnTimerMs: number;
  cursor: number;
  nextId: number;
  random: () => number;
}

export interface MatchCardState {
  id: number;
  itemIndex: number;
  faceUp: boolean;
  matched: boolean;
}

export interface MatchState {
  template: "match";
  status: GameStatus;
  elapsedMs: number;
  score: number;
  lives: number;
  maxLives: number;
  cards: MatchCardState[];
  selected: number | null;
  mismatch: [number, number] | null;
  mismatchMs: number;
  peekRemainingMs: number;
  cursor: number;
  pairsMatched: number;
  totalPairs: number;
}

export type GameState = CatcherState | RunnerState | WhackState | MatchState;

export type CursorDirection = "left" | "right" | "up" | "down";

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

// Whack tuning.
export const WHACK_GRID_SIZE = 3;
export const WHACK_SLOT_COUNT = WHACK_GRID_SIZE * WHACK_GRID_SIZE;
export const WHACK_BOUNDS = {
  left: 42,
  top: 54,
  cellW: 132,
  cellH: 92,
} as const;
const WHACK_BOMB_CHANCE = 0.22;

// Match tuning.
export const MATCH_COLUMNS = 4;
export const MATCH_PAIR_POINTS = 100;
export const MATCH_MISMATCH_HOLD_MS = 750;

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
  if (!spec || typeof spec !== "object") return false;
  return (
    spec.template === "catcher" ||
    spec.template === "runner" ||
    spec.template === "whack" ||
    spec.template === "match"
  );
}

export function roundDurationMs(spec: PlayableGameSpec): number {
  if (spec.template === "catcher" || spec.template === "runner") {
    return spec.duration_seconds * 1000;
  }
  if (spec.template === "whack") {
    return spec.round_duration_seconds * 1000;
  }
  return spec.time_limit_seconds * 1000;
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

/** Centre of one Whack grid slot in logical 480x360 coordinates. */
export function whackSlotCenter(slot: number): { x: number; y: number } {
  const safe = clamp(Math.floor(slot), 0, WHACK_SLOT_COUNT - 1);
  const col = safe % WHACK_GRID_SIZE;
  const row = Math.floor(safe / WHACK_GRID_SIZE);
  return {
    x: WHACK_BOUNDS.left + col * WHACK_BOUNDS.cellW + WHACK_BOUNDS.cellW / 2,
    y: WHACK_BOUNDS.top + row * WHACK_BOUNDS.cellH + WHACK_BOUNDS.cellH / 2,
  };
}

export function whackSlotAt(x: number, y: number): number | null {
  const gridWidth = WHACK_BOUNDS.cellW * WHACK_GRID_SIZE;
  const gridHeight = WHACK_BOUNDS.cellH * WHACK_GRID_SIZE;
  const relX = x - WHACK_BOUNDS.left;
  const relY = y - WHACK_BOUNDS.top;
  if (relX < 0 || relY < 0 || relX >= gridWidth || relY >= gridHeight) {
    return null;
  }
  const col = Math.floor(relX / WHACK_BOUNDS.cellW);
  const row = Math.floor(relY / WHACK_BOUNDS.cellH);
  return row * WHACK_GRID_SIZE + col;
}

export function createWhackState(
  spec: WhackGameSpec,
  random: () => number = Math.random,
): WhackState {
  return {
    template: "whack",
    status: "ready",
    elapsedMs: 0,
    score: 0,
    lives: spec.lives,
    maxLives: spec.lives,
    entities: [],
    spawnTimerMs: 0,
    cursor: 4,
    nextId: 1,
    random,
  };
}

export function matchCardCount(spec: MatchGameSpec): number {
  return spec.card_pairs * 2;
}

export interface MatchLayout {
  cols: number;
  rows: number;
  cardW: number;
  cardH: number;
  gap: number;
  top: number;
}

export function matchLayout(spec: MatchGameSpec): MatchLayout {
  const total = matchCardCount(spec);
  const cols = MATCH_COLUMNS;
  const rows = Math.ceil(total / cols);
  const cardW = 88;
  const gap = 12;
  const availableTop = 58;
  const availableHeight = 274;
  const cardH = Math.min(
    96,
    Math.floor((availableHeight - gap * (rows - 1)) / rows),
  );
  const totalHeight = rows * cardH + (rows - 1) * gap;
  const top = availableTop + Math.max(0, Math.floor((availableHeight - totalHeight) / 2));
  return { cols, rows, cardW, cardH, gap, top };
}

export function matchCardRect(
  spec: MatchGameSpec,
  index: number,
): { x: number; y: number; w: number; h: number } {
  const total = matchCardCount(spec);
  const safe = clamp(Math.floor(index), 0, total - 1);
  const layout = matchLayout(spec);
  const row = Math.floor(safe / layout.cols);
  const col = safe % layout.cols;
  const rowStart = row * layout.cols;
  const rowCount = Math.min(layout.cols, total - rowStart);
  const rowWidth = rowCount * layout.cardW + (rowCount - 1) * layout.gap;
  const startX = (WORLD_WIDTH - rowWidth) / 2;
  return {
    x: startX + col * (layout.cardW + layout.gap),
    y: layout.top + row * (layout.cardH + layout.gap),
    w: layout.cardW,
    h: layout.cardH,
  };
}

export function matchCardIndexAt(
  spec: MatchGameSpec,
  x: number,
  y: number,
): number | null {
  const total = matchCardCount(spec);
  const pad = 3;
  for (let index = 0; index < total; index += 1) {
    const rect = matchCardRect(spec, index);
    if (
      x >= rect.x - pad &&
      x <= rect.x + rect.w + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.h + pad
    ) {
      return index;
    }
  }
  return null;
}

export function createMatchState(
  spec: MatchGameSpec,
  random: () => number = Math.random,
): MatchState {
  const deck: number[] = [];
  for (let itemIndex = 0; itemIndex < spec.card_pairs; itemIndex += 1) {
    deck.push(itemIndex, itemIndex);
  }
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    const current = deck[index]!;
    deck[index] = deck[swapIndex]!;
    deck[swapIndex] = current;
  }
  const cards: MatchCardState[] = deck.map((itemIndex, index) => ({
    id: index + 1,
    itemIndex,
    faceUp: false,
    matched: false,
  }));
  return {
    template: "match",
    status: "ready",
    elapsedMs: 0,
    score: 0,
    lives: 0,
    maxLives: 0,
    cards,
    selected: null,
    mismatch: null,
    mismatchMs: 0,
    peekRemainingMs: spec.peek_ms,
    cursor: 0,
    pairsMatched: 0,
    totalPairs: spec.card_pairs,
  };
}

export function createGameState(
  spec: PlayableGameSpec,
  random: () => number = Math.random,
): GameState {
  if (spec.template === "catcher") return createCatcherState(spec, random);
  if (spec.template === "runner") return createRunnerState(spec, random);
  if (spec.template === "whack") return createWhackState(spec, random);
  return createMatchState(spec, random);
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

function spawnWhackEntity(state: WhackState, spec: WhackGameSpec): void {
  const occupied = new Set(state.entities.map((entity) => entity.slot));
  const freeSlots: number[] = [];
  for (let slot = 0; slot < WHACK_SLOT_COUNT; slot += 1) {
    if (!occupied.has(slot)) freeSlots.push(slot);
  }
  if (freeSlots.length === 0) return;

  const spawnBomb = spec.bombs.length > 0 && state.random() < WHACK_BOMB_CHANCE;
  const slot = freeSlots[randomIndex(state.random, freeSlots.length)] ?? 0;
  const wobble = state.random() * Math.PI * 2;
  if (spawnBomb && spec.bombs.length > 0) {
    const bombIndex = randomIndex(state.random, spec.bombs.length);
    state.entities.push({
      id: state.nextId++,
      slot,
      kind: "bomb",
      targetIndex: 0,
      bombIndex,
      remainingMs: spec.target_lifetime_ms,
      wobble,
    });
    return;
  }
  const targetIndex = randomIndex(state.random, spec.targets.length);
  state.entities.push({
    id: state.nextId++,
    slot,
    kind: "target",
    targetIndex,
    bombIndex: 0,
    remainingMs: spec.target_lifetime_ms,
    wobble,
  });
}

export function stepWhack(
  state: WhackState,
  spec: WhackGameSpec,
  _input: GameInput,
  dtMs: number,
): GameEvent[] {
  if (state.status !== "playing") return [];
  const dt = Math.min(Math.max(dtMs, 0), 100) / 1000;
  if (dt <= 0) return [];

  const events: GameEvent[] = [];
  state.elapsedMs += dt * 1000;
  state.spawnTimerMs -= dt * 1000;
  let spawns = 0;
  while (state.spawnTimerMs <= 0 && spawns < 4) {
    spawnWhackEntity(state, spec);
    state.spawnTimerMs += spec.spawn_interval_ms;
    spawns += 1;
  }
  for (const entity of state.entities) {
    entity.remainingMs -= dt * 1000;
  }
  state.entities = state.entities.filter((entity) => entity.remainingMs > 0);

  if (state.elapsedMs >= spec.round_duration_seconds * 1000) {
    state.elapsedMs = spec.round_duration_seconds * 1000;
    state.status = "won";
    state.entities = [];
    events.push({ type: "win" });
  }
  return events;
}

/**
 * Whack the entity in a grid slot right now. Hits are discrete actions
 * (tap / key press), not continuous inputs, so this mutates state directly
 * and returns the events for audio feedback and HUD updates.
 */
export function whackSlot(
  state: WhackState,
  spec: WhackGameSpec,
  slot: number,
): GameEvent[] {
  if (state.status !== "playing") return [];
  if (!Number.isInteger(slot) || slot < 0 || slot >= WHACK_SLOT_COUNT) return [];
  state.cursor = slot;
  const entityIndex = state.entities.findIndex((entity) => entity.slot === slot);
  if (entityIndex === -1) return [{ type: "whiff", slot }];
  const [entity] = state.entities.splice(entityIndex, 1);
  if (!entity) return [];

  if (entity.kind === "bomb") {
    const bomb = spec.bombs[entity.bombIndex];
    if (!bomb) return [];
    state.lives = Math.max(0, state.lives - 1);
    const events: GameEvent[] = [{ type: "bomb", item: bomb, damage: 1 }];
    if (state.lives === 0) {
      state.status = "lost";
      state.entities = [];
      events.push({ type: "lose" });
    }
    return events;
  }

  const target = spec.targets[entity.targetIndex];
  if (!target) return [];
  state.score += target.points;
  return [{ type: "whack", item: target }];
}

export function moveWhackCursor(
  state: WhackState,
  direction: CursorDirection,
): number {
  if (state.status !== "playing") return state.cursor;
  const col = state.cursor % WHACK_GRID_SIZE;
  const row = Math.floor(state.cursor / WHACK_GRID_SIZE);
  let nextCol = col;
  let nextRow = row;
  if (direction === "left") nextCol = Math.max(0, col - 1);
  else if (direction === "right") nextCol = Math.min(WHACK_GRID_SIZE - 1, col + 1);
  else if (direction === "up") nextRow = Math.max(0, row - 1);
  else nextRow = Math.min(WHACK_GRID_SIZE - 1, row + 1);
  state.cursor = nextRow * WHACK_GRID_SIZE + nextCol;
  return state.cursor;
}

export function stepMatch(
  state: MatchState,
  spec: MatchGameSpec,
  _input: GameInput,
  dtMs: number,
): GameEvent[] {
  if (state.status !== "playing") return [];
  const dt = Math.min(Math.max(dtMs, 0), 100) / 1000;
  if (dt <= 0) return [];

  const events: GameEvent[] = [];
  state.elapsedMs += dt * 1000;

  if (state.peekRemainingMs > 0) {
    state.peekRemainingMs = Math.max(0, state.peekRemainingMs - dt * 1000);
    if (state.peekRemainingMs === 0) events.push({ type: "peek-end" });
  }

  if (state.mismatchMs > 0) {
    state.mismatchMs = Math.max(0, state.mismatchMs - dt * 1000);
    if (state.mismatchMs === 0 && state.mismatch) {
      for (const index of state.mismatch) {
        const card = state.cards[index];
        if (card) card.faceUp = false;
      }
      state.mismatch = null;
      events.push({ type: "mismatch-end" });
    }
  }

  if (state.elapsedMs >= spec.time_limit_seconds * 1000) {
    state.elapsedMs = spec.time_limit_seconds * 1000;
    state.status = "lost";
    state.selected = null;
    state.mismatch = null;
    state.mismatchMs = 0;
    events.push({ type: "lose" });
  }
  return events;
}

/** Flip one Match card (tap or cursor action). Ignores clicks during peek/mismatch hold. */
export function flipCardAt(
  state: MatchState,
  spec: MatchGameSpec,
  index: number,
): GameEvent[] {
  if (state.status !== "playing") return [];
  if (!Number.isInteger(index) || index < 0 || index >= state.cards.length) return [];
  if (state.peekRemainingMs > 0 || state.mismatchMs > 0) return [];
  const card = state.cards[index];
  if (!card || card.matched || card.faceUp) return [];
  const item = spec.card_items[card.itemIndex];
  if (!item) return [];
  state.cursor = index;

  if (state.selected === null) {
    card.faceUp = true;
    state.selected = index;
    return [{ type: "flip", card: item }];
  }
  if (state.selected === index) return [];
  const first = state.cards[state.selected];
  if (!first) {
    state.selected = null;
    return [];
  }
  card.faceUp = true;

  if (first.itemIndex === card.itemIndex) {
    first.matched = true;
    card.matched = true;
    state.selected = null;
    state.pairsMatched += 1;
    state.score += MATCH_PAIR_POINTS;
    const events: GameEvent[] = [
      { type: "match", item, points: MATCH_PAIR_POINTS },
    ];
    if (state.pairsMatched >= state.totalPairs) {
      state.status = "won";
      events.push({ type: "win" });
    }
    return events;
  }

  state.mismatch = [state.selected, index];
  state.mismatchMs = MATCH_MISMATCH_HOLD_MS;
  state.selected = null;
  return [{ type: "mismatch", item }];
}

export function activateMatchCursor(
  state: MatchState,
  spec: MatchGameSpec,
): GameEvent[] {
  return flipCardAt(state, spec, state.cursor);
}

export function moveMatchCursor(
  state: MatchState,
  spec: MatchGameSpec,
  direction: CursorDirection,
): number {
  if (state.status !== "playing") return state.cursor;
  const total = state.cards.length;
  if (total === 0) return state.cursor;
  const cols = matchLayout(spec).cols;
  const rows = Math.ceil(total / cols);
  let index = clamp(state.cursor, 0, total - 1);
  let row = Math.floor(index / cols);
  let col = index % cols;

  if (direction === "left") {
    col = Math.max(0, col - 1);
  } else if (direction === "right") {
    const next = index + 1;
    if (next < total && Math.floor(next / cols) === row) col += 1;
  } else if (direction === "up") {
    row = Math.max(0, row - 1);
  } else {
    row = Math.min(rows - 1, row + 1);
  }
  const rowCount = Math.min(cols, total - row * cols);
  col = Math.min(col, rowCount - 1);
  index = row * cols + col;
  state.cursor = index;
  return state.cursor;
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
  if (state.template === "whack" && spec.template === "whack") {
    return stepWhack(state, spec, input, dtMs);
  }
  if (state.template === "match" && spec.template === "match") {
    return stepMatch(state, spec, input, dtMs);
  }
  return [];
}

export function getHud(state: GameState, spec: PlayableGameSpec): GameHud {
  const durationMs = roundDurationMs(spec);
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
    peekMs: state.template === "match" ? state.peekRemainingMs : 0,
    pairsMatched: state.template === "match" ? state.pairsMatched : 0,
    pairsTotal: state.template === "match" ? state.totalPairs : 0,
  };
}
