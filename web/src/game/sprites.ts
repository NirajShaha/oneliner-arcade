import type { SpriteAccessory, SpriteExpression, SpriteShape, SpriteSpec } from "./spec";

export interface SpriteDrawOptions {
  rotation?: number;
  alpha?: number;
  showLabel?: boolean;
  labelText?: string | null;
  labelColor?: string;
}

const FACE_INK = "#0c0c12";
const TAU = Math.PI * 2;

function traceShape(
  ctx: CanvasRenderingContext2D,
  shape: SpriteShape,
  radius: number,
): void {
  if (shape === "circle") {
    ctx.arc(0, 0, radius, 0, TAU);
    return;
  }
  if (shape === "square") {
    ctx.rect(-radius, -radius, radius * 2, radius * 2);
    return;
  }
  if (shape === "triangle") {
    ctx.moveTo(0, -radius);
    ctx.lineTo(radius, radius * 0.86);
    ctx.lineTo(-radius, radius * 0.86);
    return;
  }
  if (shape === "diamond") {
    ctx.moveTo(0, -radius);
    ctx.lineTo(radius, 0);
    ctx.lineTo(0, radius);
    ctx.lineTo(-radius, 0);
    return;
  }
  if (shape === "star") {
    const inner = radius * 0.46;
    for (let index = 0; index < 10; index += 1) {
      const angle = -Math.PI / 2 + (index * Math.PI) / 5;
      const pointRadius = index % 2 === 0 ? radius : inner;
      const px = Math.cos(angle) * pointRadius;
      const py = Math.sin(angle) * pointRadius;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    return;
  }
  // blob: a soft ten-point wobbly polygon
  for (let index = 0; index < 10; index += 1) {
    const angle = -Math.PI / 2 + (index * TAU) / 10;
    const wobble = 0.86 + (index % 2 === 0 ? 0.14 : 0.02);
    const px = Math.cos(angle) * radius * wobble;
    const py = Math.sin(angle) * radius * wobble;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
}

function drawEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  style: "open" | "wide" | "closed",
): void {
  if (style === "closed") {
    ctx.beginPath();
    ctx.moveTo(x - radius * 1.3, y);
    ctx.lineTo(x + radius * 1.3, y);
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = Math.max(1.4, radius * 0.7);
    ctx.stroke();
    return;
  }
  const drawRadius = style === "wide" ? radius * 1.35 : radius;
  ctx.beginPath();
  ctx.arc(x, y, drawRadius, 0, TAU);
  ctx.fillStyle = FACE_INK;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - drawRadius * 0.3, y - drawRadius * 0.35, drawRadius * 0.34, 0, TAU);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
}

function drawMouth(
  ctx: CanvasRenderingContext2D,
  expression: SpriteExpression,
  size: number,
): void {
  const stroke = Math.max(1.5, size * 0.05);
  const y = size * 0.16;
  if (expression === "happy") {
    ctx.beginPath();
    ctx.arc(0, y - size * 0.04, size * 0.16, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = stroke;
    ctx.lineCap = "round";
    ctx.stroke();
    return;
  }
  if (expression === "grin") {
    ctx.beginPath();
    ctx.arc(0, y - size * 0.05, size * 0.19, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = FACE_INK;
    ctx.fill();
    return;
  }
  if (expression === "surprised") {
    ctx.beginPath();
    ctx.arc(0, y + size * 0.02, size * 0.08, 0, TAU);
    ctx.fillStyle = FACE_INK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, y + size * 0.02, size * 0.13, 0, TAU);
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = stroke * 0.7;
    ctx.stroke();
    return;
  }
  if (expression === "sleepy") {
    ctx.beginPath();
    ctx.moveTo(-size * 0.09, y + size * 0.02);
    ctx.lineTo(size * 0.09, y + size * 0.02);
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = stroke;
    ctx.lineCap = "round";
    ctx.stroke();
    return;
  }
  // determined
  ctx.beginPath();
  ctx.moveTo(-size * 0.12, y + size * 0.02);
  ctx.lineTo(size * 0.12, y + size * 0.02);
  ctx.strokeStyle = FACE_INK;
  ctx.lineWidth = stroke;
  ctx.lineCap = "round";
  ctx.stroke();
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  expression: SpriteExpression,
  size: number,
): void {
  const eyeX = size * 0.17;
  const eyeY = -size * 0.08;
  const eyeRadius = Math.max(1.3, size * 0.065);
  const eyeStyle =
    expression === "sleepy"
      ? "closed"
      : expression === "surprised"
        ? "wide"
        : "open";
  drawEye(ctx, -eyeX, eyeY, eyeRadius, eyeStyle);
  drawEye(ctx, eyeX, eyeY, eyeRadius, eyeStyle);

  if (expression === "determined") {
    ctx.beginPath();
    ctx.moveTo(-eyeX - size * 0.1, eyeY - size * 0.15);
    ctx.lineTo(-eyeX + size * 0.08, eyeY - size * 0.09);
    ctx.moveTo(eyeX + size * 0.1, eyeY - size * 0.15);
    ctx.lineTo(eyeX - size * 0.08, eyeY - size * 0.09);
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = Math.max(1.5, size * 0.055);
    ctx.lineCap = "round";
    ctx.stroke();
  }
  drawMouth(ctx, expression, size);
}

function drawAccessory(
  ctx: CanvasRenderingContext2D,
  accessory: SpriteAccessory,
  size: number,
  accent: string,
): void {
  if (accessory === "none") return;
  const r = size / 2;

  if (accessory === "hat") {
    ctx.fillStyle = accent;
    ctx.fillRect(-r * 0.42, -r * 0.5, r * 0.84, r * 0.16);
    ctx.fillRect(-r * 0.26, -r * 0.78, r * 0.52, r * 0.34);
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = Math.max(1, size * 0.035);
    ctx.strokeRect(-r * 0.26, -r * 0.78, r * 0.52, r * 0.34);
    return;
  }

  if (accessory === "crown") {
    ctx.beginPath();
    ctx.moveTo(-r * 0.46, -r * 0.36);
    ctx.lineTo(-r * 0.5, -r * 0.82);
    ctx.lineTo(-r * 0.18, -r * 0.58);
    ctx.lineTo(0, -r * 0.9);
    ctx.lineTo(r * 0.18, -r * 0.58);
    ctx.lineTo(r * 0.5, -r * 0.82);
    ctx.lineTo(r * 0.46, -r * 0.36);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = FACE_INK;
    ctx.lineWidth = Math.max(1, size * 0.035);
    ctx.stroke();
    return;
  }

  if (accessory === "sunglasses") {
    const lensW = r * 0.42;
    const lensH = r * 0.26;
    const eyeY = -size * 0.08;
    ctx.fillStyle = FACE_INK;
    ctx.fillRect(-r * 0.56, eyeY - lensH / 2, lensW, lensH);
    ctx.fillRect(r * 0.56 - lensW, eyeY - lensH / 2, lensW, lensH);
    ctx.fillRect(-r * 0.14, eyeY - r * 0.05, r * 0.28, r * 0.1);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1, size * 0.03);
    ctx.strokeRect(-r * 0.56, eyeY - lensH / 2, lensW, lensH);
    ctx.strokeRect(r * 0.56 - lensW, eyeY - lensH / 2, lensW, lensH);
    return;
  }

  if (accessory === "antenna") {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(r * 0.12, -r * 1.28);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.5, size * 0.055);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(r * 0.12, -r * 1.3, Math.max(2, r * 0.11), 0, TAU);
    ctx.fillStyle = accent;
    ctx.fill();
    return;
  }

  if (accessory === "scarf") {
    ctx.fillStyle = accent;
    ctx.fillRect(-r * 0.62, r * 0.38, r * 1.24, r * 0.2);
    ctx.beginPath();
    ctx.moveTo(r * 0.28, r * 0.48);
    ctx.lineTo(r * 0.56, r * 0.86);
    ctx.lineTo(r * 0.3, r * 0.9);
    ctx.lineTo(r * 0.12, r * 0.56);
    ctx.closePath();
    ctx.fill();
    return;
  }

  // fin
  ctx.beginPath();
  ctx.moveTo(r * 0.12, -r * 0.82);
  ctx.lineTo(r * 0.68, -r * 1.12);
  ctx.lineTo(r * 0.72, -r * 0.56);
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = FACE_INK;
  ctx.lineWidth = Math.max(1, size * 0.035);
  ctx.stroke();
}

/**
 * Draw one GameSpec sprite centered at (x, y) in the current canvas coordinate
 * space. Only canvas 2D drawing is used; no external images or fonts loaded.
 */
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: SpriteSpec,
  x: number,
  y: number,
  size: number,
  options: SpriteDrawOptions = {},
): void {
  const rotation = options.rotation ?? 0;
  const alpha = options.alpha ?? 1;
  const radius = size / 2;

  ctx.save();
  ctx.translate(x, y);
  if (rotation !== 0) ctx.rotate(rotation);
  if (alpha !== 1) ctx.globalAlpha = alpha;

  ctx.beginPath();
  traceShape(ctx, sprite.shape, radius);
  ctx.closePath();
  ctx.fillStyle = sprite.color;
  ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.5, size * 0.06);
  ctx.strokeStyle = sprite.accent_color;
  ctx.stroke();

  drawFace(ctx, sprite.expression, size);
  drawAccessory(ctx, sprite.accessory, size, sprite.accent_color);
  ctx.restore();

  const label = options.labelText ?? sprite.label ?? null;
  if (options.showLabel && label) {
    const fontSize = Math.max(9, Math.round(size * 0.3));
    const labelY = y + radius + Math.max(3, size * 0.14);
    ctx.save();
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(8, 8, 11, 0.8)";
    ctx.fillStyle = options.labelColor ?? "#f5f0e6";
    ctx.strokeText(label, x, labelY);
    ctx.fillText(label, x, labelY);
    ctx.restore();
  }
}
