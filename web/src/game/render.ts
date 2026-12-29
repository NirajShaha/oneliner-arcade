import { drawSprite } from "./sprites";
import {
  GROUND_Y,
  PLAYER_X,
  WHACK_SLOT_COUNT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  matchCardRect,
  whackSlotCenter,
  type CatcherState,
  type GameState,
  type MatchState,
  type PlayableGameSpec,
  type RunnerState,
  type WhackState,
} from "./simulation";
import type {
  CatcherGameSpec,
  MatchGameSpec,
  RunnerGameSpec,
  WhackGameSpec,
} from "./spec";

const TAU = Math.PI * 2;
const MONO_FONT = "ui-monospace, SFMono-Regular, monospace";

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

/** Add a rounded-rectangle subpath to the current canvas path. */
export function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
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

export function renderWhack(
  ctx: CanvasRenderingContext2D,
  spec: WhackGameSpec,
  state: WhackState,
): void {
  const { palette } = spec;
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  sky.addColorStop(0, withAlpha(palette.background, 0));
  sky.addColorStop(1, withAlpha(palette.accent, 0.16));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  for (let index = 0; index < 16; index += 1) {
    const x = (index * 89 + 31) % WORLD_WIDTH;
    const y = (index * 53 + 17) % WORLD_HEIGHT;
    const twinkle =
      0.1 + 0.14 * (0.5 + 0.5 * Math.sin(state.elapsedMs / 700 + index));
    ctx.beginPath();
    ctx.arc(x, y, index % 4 === 0 ? 1.7 : 1, 0, TAU);
    ctx.fillStyle = withAlpha(palette.text, twinkle);
    ctx.fill();
  }

  for (let slot = 0; slot < WHACK_SLOT_COUNT; slot += 1) {
    const center = whackSlotCenter(slot);
    if (state.status === "playing" && state.cursor === slot) {
      roundedRectPath(ctx, center.x - 54, center.y - 42, 108, 84, 16);
      ctx.strokeStyle = withAlpha(palette.accent, 0.9);
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + 20, 40, 13, 0, 0, TAU);
    ctx.fillStyle = "rgba(4, 4, 8, 0.5)";
    ctx.fill();
    ctx.strokeStyle = withAlpha(palette.primary, 0.28);
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = `600 9px ${MONO_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = withAlpha(palette.text, 0.42);
    ctx.fillText(String(slot + 1), center.x - 50, center.y - 34);
  }

  for (const entity of state.entities) {
    const center = whackSlotCenter(entity.slot);
    const data =
      entity.kind === "bomb"
        ? spec.bombs[entity.bombIndex]
        : spec.targets[entity.targetIndex];
    if (!data) continue;
    const remaining = Math.max(
      0,
      Math.min(1, entity.remainingMs / spec.target_lifetime_ms),
    );
    const bob = Math.sin(state.elapsedMs / 150 + entity.wobble) * 2;
    const spriteY = center.y - 6 + bob;
    const accent = entity.kind === "bomb" ? palette.danger : palette.primary;
    drawGlow(ctx, center.x, spriteY, 32, accent, 0.16);
    drawSprite(ctx, data.sprite, center.x, spriteY, 52, { showLabel: false });

    ctx.font = `600 10px ${MONO_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(8, 8, 11, 0.85)";
    ctx.strokeText(data.name, center.x, center.y + 32, 112);
    ctx.fillStyle = entity.kind === "bomb" ? palette.danger : palette.text;
    ctx.fillText(data.name, center.x, center.y + 32, 112);

    const barWidth = 56;
    const barX = center.x - barWidth / 2;
    const barY = center.y + 41;
    ctx.fillStyle = withAlpha(palette.text, 0.16);
    ctx.fillRect(barX, barY, barWidth, 4);
    ctx.fillStyle = accent;
    ctx.fillRect(barX, barY, barWidth * remaining, 4);
  }

  drawGlow(ctx, 28, 336, 24, palette.primary, 0.12);
  drawSprite(ctx, spec.player, 28, 336, 34, { showLabel: false });
}

export function renderMatch(
  ctx: CanvasRenderingContext2D,
  spec: MatchGameSpec,
  state: MatchState,
): void {
  const { palette } = spec;
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  sky.addColorStop(0, withAlpha(palette.background, 0));
  sky.addColorStop(1, withAlpha(palette.accent, 0.12));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  for (let index = 0; index < 14; index += 1) {
    const x = (index * 97 + 41) % WORLD_WIDTH;
    const y = (index * 43 + 23) % WORLD_HEIGHT;
    ctx.beginPath();
    ctx.arc(x, y, index % 3 === 0 ? 1.6 : 1, 0, TAU);
    ctx.fillStyle = withAlpha(palette.text, 0.1);
    ctx.fill();
  }

  const peeking = state.status === "playing" && state.peekRemainingMs > 0;
  for (let index = 0; index < state.cards.length; index += 1) {
    const card = state.cards[index];
    if (!card) continue;
    const rect = matchCardRect(spec, index);
    const item = spec.card_items[card.itemIndex];
    const showFace = card.matched || card.faceUp || peeking;
    const isCursor = state.status === "playing" && state.cursor === index;

    roundedRectPath(ctx, rect.x + 2, rect.y + 4, rect.w, rect.h, 12);
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.fill();

    roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 12);
    if (showFace) {
      ctx.fillStyle = withAlpha(palette.text, card.matched ? 0.18 : 0.1);
      ctx.fill();
      ctx.strokeStyle = card.matched
        ? palette.primary
        : withAlpha(palette.accent, 0.85);
      ctx.lineWidth = card.matched ? 3 : 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = withAlpha(palette.primary, 0.1);
      ctx.fill();
      ctx.strokeStyle = withAlpha(palette.primary, 0.55);
      ctx.lineWidth = 2;
      ctx.stroke();
      const centerX = rect.x + rect.w / 2;
      const centerY = rect.y + rect.h / 2;
      ctx.beginPath();
      ctx.arc(centerX, centerY, Math.min(rect.w, rect.h) * 0.26, 0, TAU);
      ctx.strokeStyle = withAlpha(palette.primary, 0.32);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = `700 11px ${MONO_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = withAlpha(palette.primary, 0.7);
      ctx.fillText("1L", centerX, centerY + 0.5);
    }

    if (showFace && item) {
      const spriteSize = Math.min(rect.w - 22, rect.h * 0.58, 52);
      const spriteY = rect.y + Math.min(30, rect.h * 0.38);
      const centerX = rect.x + rect.w / 2;
      drawGlow(
        ctx,
        centerX,
        spriteY,
        spriteSize * 0.62,
        card.matched ? palette.primary : palette.accent,
        0.14,
      );
      drawSprite(ctx, item.sprite, centerX, spriteY, spriteSize, {
        showLabel: false,
      });
      ctx.font = `600 10px ${MONO_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = card.matched ? palette.primary : palette.text;
      ctx.fillText(item.name, centerX, rect.y + rect.h - 12, rect.w - 10);
      if (card.matched) {
        const checkX = rect.x + rect.w - 10;
        const checkY = rect.y + 10;
        ctx.beginPath();
        ctx.arc(checkX, checkY, 7, 0, TAU);
        ctx.fillStyle = palette.primary;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(checkX - 3, checkY);
        ctx.lineTo(checkX - 0.5, checkY + 2.5);
        ctx.lineTo(checkX + 3.5, checkY - 2.5);
        ctx.strokeStyle = palette.background;
        ctx.lineWidth = 1.8;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }

    if (isCursor) {
      roundedRectPath(ctx, rect.x - 4, rect.y - 4, rect.w + 8, rect.h + 8, 15);
      ctx.strokeStyle = withAlpha(palette.accent, 0.95);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }

  drawGlow(ctx, 24, 340, 22, palette.primary, 0.12);
  drawSprite(ctx, spec.player, 24, 340, 30, { showLabel: false });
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
  if (spec.template === "whack" && state.template === "whack") {
    renderWhack(ctx, spec, state);
    return;
  }
  if (spec.template === "match" && state.template === "match") {
    renderMatch(ctx, spec, state);
    return;
  }
  ctx.fillStyle = spec.palette.background;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
}
