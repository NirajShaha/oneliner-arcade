import { drawSprite } from "./sprites";
import {
  GROUND_Y,
  PLAYER_X,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type CatcherState,
  type GameState,
  type PlayableGameSpec,
  type RunnerState,
} from "./simulation";
import type { CatcherGameSpec, RunnerGameSpec } from "./spec";

const TAU = Math.PI * 2;

/** Convert a 6-digit hex color into an rgba() string (falls back to the input). */
export function withAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return hex;
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = withAlpha(color, alpha);
  ctx.fill();
}

export function renderCatcher(
  ctx: CanvasRenderingContext2D,
  spec: CatcherGameSpec,
  state: CatcherState,
): void {
  const { palette } = spec;
  // Paint an opaque base first so semi-transparent tint stops and glows stay
  // predictable on every backing surface.
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  sky.addColorStop(0, withAlpha(palette.background, 0));
  sky.addColorStop(1, withAlpha(palette.primary, 0.16));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Twinkling stars (deterministic positions, gentle sine twinkle).
  for (let index = 0; index < 18; index += 1) {
    const x = (index * 79 + 23) % WORLD_WIDTH;
    const y = (index * 47 + 17) % 210;
    const twinkle =
      0.24 + 0.34 * (0.5 + 0.5 * Math.sin(state.elapsedMs / 650 + index * 1.7));
    ctx.beginPath();
    ctx.arc(x, y, index % 4 === 0 ? 1.6 : 1, 0, TAU);
    ctx.fillStyle = withAlpha(palette.text, twinkle);
    ctx.fill();
  }

  // Low horizon band + floor line.
  ctx.fillStyle = withAlpha(palette.primary, 0.06);
  ctx.fillRect(0, WORLD_HEIGHT - 36, WORLD_WIDTH, 36);
  ctx.beginPath();
  ctx.moveTo(0, WORLD_HEIGHT - 36);
  ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT - 36);
  ctx.strokeStyle = withAlpha(palette.primary, 0.45);
  ctx.lineWidth = 2;
  ctx.stroke();

  if (state.slowMs > 0) {
    ctx.fillStyle = withAlpha(palette.accent, 0.08);
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  for (const item of state.items) {
    const isBad = item.kind === "bad";
    const data = isBad
      ? spec.bad_items[item.badIndex]
      : spec.good_items[item.goodIndex];
    if (!data) continue;
    drawGlow(ctx, item.x, item.y, 21, isBad ? palette.danger : palette.primary, 0.16);
    drawSprite(ctx, data.sprite, item.x, item.y, 29, {
      rotation: item.rotation,
      showLabel: true,
      labelText: data.name,
      labelColor: palette.text,
    });
  }

  // Basket + player sprite.
  const basketX = state.playerX;
  const rimY = WORLD_HEIGHT - 38;
  const bottomY = WORLD_HEIGHT - 12;
  drawGlow(ctx, basketX, rimY, 50, palette.primary, 0.12);
  ctx.beginPath();
  ctx.moveTo(basketX - 46, rimY);
  ctx.lineTo(basketX + 46, rimY);
  ctx.lineTo(basketX + 36, bottomY);
  ctx.lineTo(basketX - 36, bottomY);
  ctx.closePath();
  ctx.fillStyle = withAlpha(palette.primary, 0.22);
  ctx.fill();
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(basketX - 50, rimY);
  ctx.lineTo(basketX + 50, rimY);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.stroke();

  drawSprite(ctx, spec.player, basketX, rimY - 28, 42, { showLabel: false });
}

export function renderRunner(
  ctx: CanvasRenderingContext2D,
  spec: RunnerGameSpec,
  state: RunnerState,
): void {
  const { palette } = spec;
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  sky.addColorStop(0, withAlpha(palette.background, 0));
  sky.addColorStop(1, withAlpha(palette.accent, 0.14));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_WIDTH, GROUND_Y);

  // Sun / moon.
  drawGlow(ctx, 392, 62, 38, palette.accent, 0.16);
  ctx.beginPath();
  ctx.arc(392, 62, 16, 0, TAU);
  ctx.fillStyle = withAlpha(palette.accent, 0.5);
  ctx.fill();

  const travelled = (state.elapsedMs / 1000) * state.speedPx;

  // Far skyline (parallax).
  const farOffset = (travelled * 0.12) % 96;
  ctx.fillStyle = withAlpha(palette.primary, 0.07);
  for (let index = -1; index < 7; index += 1) {
    const x = index * 96 - farOffset;
    const height = 40 + ((index + 7) % 4) * 18;
    ctx.fillRect(x, GROUND_Y - height, 54, height);
  }

  // Near dunes.
  const nearOffset = (travelled * 0.28) % 140;
  ctx.fillStyle = withAlpha(palette.accent, 0.09);
  for (let index = -1; index < 5; index += 1) {
    const x = index * 140 - nearOffset + 60;
    ctx.beginPath();
    ctx.arc(x, GROUND_Y + 6, 62, Math.PI, TAU);
    ctx.fill();
  }

  // Ground band.
  ctx.fillStyle = withAlpha(palette.primary, 0.1);
  ctx.fillRect(0, GROUND_Y, WORLD_WIDTH, WORLD_HEIGHT - GROUND_Y);
  ctx.fillStyle = withAlpha("#000000", 0.24);
  ctx.fillRect(0, GROUND_Y + 34, WORLD_WIDTH, WORLD_HEIGHT - GROUND_Y - 34);
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.lineTo(WORLD_WIDTH, GROUND_Y);
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Moving ground marks.
  const stripeOffset = travelled % 64;
  ctx.strokeStyle = withAlpha(palette.primary, 0.28);
  ctx.lineWidth = 2;
  for (let index = -1; index < 9; index += 1) {
    const x = index * 64 - stripeOffset;
    ctx.beginPath();
    ctx.moveTo(x, GROUND_Y + 15);
    ctx.lineTo(x + 24, GROUND_Y + 15);
    ctx.moveTo(x + 40, GROUND_Y + 27);
    ctx.lineTo(x + 58, GROUND_Y + 27);
    ctx.stroke();
  }

  for (const collectible of state.collectibles) {
    const item = spec.collectibles[collectible.collectibleIndex];
    if (!item) continue;
    const bob = Math.sin(state.elapsedMs / 220 + collectible.bob) * 5;
    const y = GROUND_Y - 64 + bob;
    drawGlow(ctx, collectible.x, y, 18, palette.accent, 0.2);
    drawSprite(ctx, item.sprite, collectible.x, y, 26, { showLabel: false });
  }

  for (const obstacle of state.obstacles) {
    const data = spec.obstacles[obstacle.obstacleIndex];
    if (!data) continue;
    const isFlying = obstacle.kind === "flying";
    const y = isFlying ? GROUND_Y - 55 : GROUND_Y - 20;
    if (!isFlying) {
      ctx.beginPath();
      ctx.ellipse(obstacle.x, GROUND_Y + 4, 20, 5, 0, 0, TAU);
      ctx.fillStyle = withAlpha("#000000", 0.32);
      ctx.fill();
    }
    drawGlow(
      ctx,
      obstacle.x,
      y,
      isFlying ? 22 : 24,
      isFlying ? palette.accent : palette.danger,
      0.14,
    );
    drawSprite(ctx, data.sprite, obstacle.x, y, isFlying ? 34 : 40, {
      showLabel: false,
    });
  }

  const sliding = state.slideMs > 0;
  const blink =
    state.invulnMs > 0 ? (Math.floor(state.invulnMs / 90) % 2 === 0 ? 1 : 0.35) : 1;
  const playerY = sliding ? GROUND_Y - 17 : GROUND_Y - 23 - state.jumpOffset;
  const shadowScale = sliding
    ? 0.7
    : Math.max(0.35, 1 - state.jumpOffset / 130);
  ctx.beginPath();
  ctx.ellipse(PLAYER_X, GROUND_Y + 4, 20 * shadowScale, 5 * shadowScale, 0, 0, TAU);
  ctx.fillStyle = withAlpha("#000000", 0.3);
  ctx.fill();

  drawSprite(ctx, spec.player, PLAYER_X, playerY, sliding ? 34 : 46, {
    rotation: sliding ? -0.2 : 0,
    alpha: blink,
    showLabel: false,
  });
}

/**
 * Draw one frame of the game into the current logical 480x360 canvas space.
 * The caller sets the canvas backing size and transform.
 */
export function renderGame(
  ctx: CanvasRenderingContext2D,
  spec: PlayableGameSpec,
  state: GameState,
): void {
  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  if (spec.template === "catcher" && state.template === "catcher") {
    renderCatcher(ctx, spec, state);
    return;
  }
  if (spec.template === "runner" && state.template === "runner") {
    renderRunner(ctx, spec, state);
    return;
  }
  ctx.fillStyle = spec.palette.background;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
}
