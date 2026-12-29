import { roundedRectPath, withAlpha } from "./render";
import { drawSprite } from "./sprites";
import type { GameStatus } from "./simulation";
import type { GameSpec, SpriteSpec } from "./spec";

export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 630;

const TAU = Math.PI * 2;
const SANS_FONT = "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, monospace";

export interface ShareCardOptions {
  score?: number;
  status?: GameStatus;
}

const TEMPLATE_NAMES: Record<GameSpec["template"], string> = {
  catcher: "CATCHER",
  runner: "RUNNER",
  whack: "WHACK",
  match: "MATCH",
};

export function shareCardFilename(spec: GameSpec): string {
  const slug = spec.title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return `${slug || "game"}-oneliner-arcade-card.png`;
}

/** Word-wrap text with ctx.measureText, capped at maxLines (adds "..." if clipped). */
export function wrapShareCardText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || maxLines <= 0) return [];
  const lines: string[] = [];
  let line = "";
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    const candidate = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    lines.push(line);
    line = word;
    if (lines.length === maxLines - 1 && index < words.length - 1) {
      let lastLine = "";
      for (let rest = index; rest < words.length; rest += 1) {
        const nextCandidate = lastLine ? `${lastLine} ${words[rest]}` : words[rest]!;
        if (lastLine && ctx.measureText(nextCandidate).width > maxWidth) {
          lastLine = `${lastLine}...`;
          break;
        }
        lastLine = nextCandidate;
      }
      lines.push(lastLine);
      return lines.slice(0, maxLines);
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function featuredSprite(spec: GameSpec): SpriteSpec[] {
  const secondary: SpriteSpec[] = [];
  if (spec.template === "catcher") {
    const good = spec.good_items[0];
    if (good) secondary.push(good.sprite);
    const extraGood = spec.good_items[1];
    if (extraGood) secondary.push(extraGood.sprite);
    const bad = spec.bad_items[0];
    if (bad) secondary.push(bad.sprite);
    return secondary;
  }
  if (spec.template === "runner") {
    const collectible = spec.collectibles[0];
    if (collectible) secondary.push(collectible.sprite);
    const obstacle = spec.obstacles[0];
    if (obstacle) secondary.push(obstacle.sprite);
    return secondary;
  }
  if (spec.template === "whack") {
    const target = spec.targets[0];
    if (target) secondary.push(target.sprite);
    const bomb = spec.bombs[0];
    if (bomb) secondary.push(bomb.sprite);
    return secondary;
  }
  const first = spec.card_items[0];
  if (first) secondary.push(first.sprite);
  const second = spec.card_items[1];
  if (second) secondary.push(second.sprite);
  return secondary;
}

function pillContent(
  spec: GameSpec,
  options: ShareCardOptions,
): { text: string; background: string | null; foreground: string } {
  const { palette } = spec;
  const score = Math.max(0, Math.round(options.score ?? 0));
  if (options.status === "won") {
    return {
      text: `ROUND CLEARED · ${score} PTS`,
      background: palette.primary,
      foreground: "#0c0c12",
    };
  }
  if (options.status === "lost") {
    return {
      text: `ROUND OVER · ${score} PTS`,
      background: palette.danger,
      foreground: "#0c0c12",
    };
  }
  if (options.status === "playing" || options.status === "paused") {
    return {
      text: `SCORE ${score} PTS`,
      background: palette.primary,
      foreground: "#0c0c12",
    };
  }
  return {
    text: "PLAYABLE IN YOUR BROWSER",
    background: null,
    foreground: palette.primary,
  };
}

/**
 * Draw a 1200x630 share card into the current canvas context. Pure canvas 2D:
 * palette, title, tagline, one hero sprite and up to two supporting sprites.
 */
export function renderShareCard(
  ctx: CanvasRenderingContext2D,
  spec: GameSpec,
  options: ShareCardOptions = {},
): void {
  const width = SHARE_CARD_WIDTH;
  const height = SHARE_CARD_HEIGHT;
  const { palette } = spec;

  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  // Soft colour pools behind the artwork.
  ctx.beginPath();
  ctx.arc(930, 310, 300, 0, TAU);
  ctx.fillStyle = withAlpha(palette.primary, 0.11);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(1070, 110, 190, 0, TAU);
  ctx.fillStyle = withAlpha(palette.accent, 0.1);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(110, 580, 220, 0, TAU);
  ctx.fillStyle = withAlpha(palette.primary, 0.06);
  ctx.fill();

  // Sparse dotted texture.
  for (let index = 0; index < 48; index += 1) {
    const x = 46 + ((index * 137) % (width - 92));
    const y = 44 + ((index * 79) % (height - 88));
    ctx.beginPath();
    ctx.arc(x, y, index % 5 === 0 ? 2 : 1.2, 0, TAU);
    ctx.fillStyle = withAlpha(palette.text, index % 3 === 0 ? 0.14 : 0.08);
    ctx.fill();
  }

  // Frame.
  roundedRectPath(ctx, 26, 26, width - 52, height - 52, 28);
  ctx.strokeStyle = withAlpha(palette.primary, 0.55);
  ctx.lineWidth = 3;
  ctx.stroke();

  // Brand row.
  roundedRectPath(ctx, 64, 54, 44, 44, 11);
  ctx.fillStyle = palette.primary;
  ctx.fill();
  ctx.font = `700 19px ${MONO_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.background;
  ctx.fillText("1L", 86, 77);

  ctx.textAlign = "left";
  ctx.font = `700 18px ${MONO_FONT}`;
  ctx.fillStyle = palette.primary;
  ctx.fillText("ONE LINE ARCADE", 124, 77);

  ctx.textAlign = "right";
  ctx.font = `600 14px ${MONO_FONT}`;
  ctx.fillStyle = withAlpha(palette.text, 0.58);
  ctx.fillText(`${TEMPLATE_NAMES[spec.template]} · 480×360 CANVAS`, width - 64, 77);

  // Left editorial block.
  const left = 72;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `600 14px ${MONO_FONT}`;
  ctx.fillStyle = palette.primary;
  ctx.fillText("PLAYABLE PROMPT GAME", left, 160);

  ctx.font = `700 76px ${SANS_FONT}`;
  ctx.fillStyle = palette.text;
  const titleLines = wrapShareCardText(ctx, spec.title, 660, 2);
  const titleTop = 248;
  const titleLineHeight = 82;
  titleLines.forEach((line, index) => {
    ctx.fillText(line, left, titleTop + index * titleLineHeight, 660);
  });

  ctx.font = `500 25px ${SANS_FONT}`;
  ctx.fillStyle = withAlpha(palette.text, 0.78);
  const taglineLines = wrapShareCardText(ctx, spec.tagline, 620, 2);
  const taglineTop = titleTop + titleLines.length * titleLineHeight + 14;
  const taglineLineHeight = 35;
  taglineLines.forEach((line, index) => {
    ctx.fillText(line, left, taglineTop + index * taglineLineHeight, 620);
  });

  // Outcome / call-to-action pill.
  const pill = pillContent(spec, options);
  const lastTaglineY = taglineTop + Math.max(0, taglineLines.length - 1) * taglineLineHeight;
  const pillY = Math.min(486, lastTaglineY + 34);
  ctx.font = `700 15px ${MONO_FONT}`;
  const pillTextWidth = ctx.measureText(pill.text).width;
  const pillWidth = Math.min(540, Math.max(210, pillTextWidth + 46));
  const pillHeight = 44;
  if (pill.background) {
    roundedRectPath(ctx, left, pillY, pillWidth, pillHeight, 22);
    ctx.fillStyle = pill.background;
    ctx.fill();
  } else {
    roundedRectPath(ctx, left, pillY, pillWidth, pillHeight, 22);
    ctx.strokeStyle = withAlpha(palette.primary, 0.6);
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.textBaseline = "middle";
  ctx.fillStyle = pill.foreground;
  ctx.fillText(pill.text, left + 23, pillY + pillHeight / 2 + 1);

  // Right hero art: rings, player sprite and supporting sprites.
  const heroX = 904;
  const heroY = 304;
  ctx.beginPath();
  ctx.arc(heroX, heroY, 194, 0, TAU);
  ctx.fillStyle = withAlpha(palette.primary, 0.1);
  ctx.fill();
  ctx.strokeStyle = withAlpha(palette.primary, 0.42);
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(heroX, heroY, 152, 0, TAU);
  ctx.strokeStyle = withAlpha(palette.accent, 0.3);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Decorative orbit stars.
  for (let index = 0; index < 10; index += 1) {
    const angle = (index / 10) * TAU - Math.PI / 2;
    const radius = index % 2 === 0 ? 214 : 178;
    const starX = heroX + Math.cos(angle) * radius;
    const starY = heroY + Math.sin(angle) * radius;
    ctx.beginPath();
    ctx.arc(starX, starY, index % 2 === 0 ? 4 : 2.5, 0, TAU);
    ctx.fillStyle = withAlpha(
      index % 2 === 0 ? palette.primary : palette.accent,
      0.75,
    );
    ctx.fill();
  }

  const supporting = featuredSprite(spec);
  const slots = [
    { x: heroX + 142, y: heroY - 126, size: 66 },
    { x: heroX - 140, y: heroY + 128, size: 58 },
    { x: heroX + 152, y: heroY + 118, size: 52 },
  ];
  supporting.slice(0, slots.length).forEach((sprite, index) => {
    const slot = slots[index]!;
    ctx.beginPath();
    ctx.arc(slot.x, slot.y, slot.size * 0.68, 0, TAU);
    ctx.fillStyle = withAlpha(palette.background, 0.7);
    ctx.fill();
    drawSprite(ctx, sprite, slot.x, slot.y, slot.size, { showLabel: false });
  });

  ctx.beginPath();
  ctx.arc(heroX, heroY, 148, 0, TAU);
  ctx.fillStyle = withAlpha(palette.background, 0.55);
  ctx.fill();
  drawSprite(ctx, spec.player, heroX, heroY, 168, { showLabel: false });

  // Footer.
  ctx.beginPath();
  ctx.moveTo(72, 558);
  ctx.lineTo(width - 72, 558);
  ctx.strokeStyle = withAlpha(palette.text, 0.16);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `700 14px ${MONO_FONT}`;
  ctx.fillStyle = palette.primary;
  ctx.fillText("TYPE IT. PLAY IT. SHARE IT.", 72, 586);

  ctx.textAlign = "right";
  ctx.fillStyle = withAlpha(palette.text, 0.52);
  ctx.fillText("FIXED CANVAS 2D · NO GENERATED CODE", width - 72, 586);
}

export function createShareCardCanvas(
  spec: GameSpec,
  options: ShareCardOptions = {},
  doc: Document = document,
): HTMLCanvasElement {
  const canvas = doc.createElement("canvas");
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available");
  renderShareCard(ctx, spec, options);
  return canvas;
}

/**
 * Render the share card and trigger a browser download. Resolves with the
 * PNG filename. Throws if the canvas cannot be created.
 */
export async function downloadShareCard(
  spec: GameSpec,
  options: ShareCardOptions = {},
  doc: Document = document,
): Promise<string> {
  const canvas = createShareCardCanvas(spec, options, doc);
  const filename = shareCardFilename(spec);
  const blob = await new Promise<Blob | null>((resolve) => {
    if (typeof canvas.toBlob === "function") {
      try {
        canvas.toBlob((result) => resolve(result), "image/png");
        return;
      } catch {
        // fall through to toDataURL
      }
    }
    resolve(null);
  });

  let url: string;
  if (blob) {
    url = URL.createObjectURL(blob);
  } else {
    url = canvas.toDataURL("image/png");
  }

  const link = doc.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  doc.body.appendChild(link);
  const revokeObjectURL = typeof URL.revokeObjectURL === "function" ? URL.revokeObjectURL : null;
  try {
    link.click();
  } finally {
    link.remove();
    if (blob && revokeObjectURL) {
      setTimeout(() => revokeObjectURL.call(URL, url), 1000);
    }
  }
  return filename;
}
