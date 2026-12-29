export interface RecordedCall {
  name: string;
  args: unknown[];
}

export interface FakeCanvasContext {
  ctx: CanvasRenderingContext2D;
  calls: RecordedCall[];
  translateCalls: Array<[number, number]>;
  textCalls: Array<{ name: "fillText" | "strokeText"; text: string; x: number; y: number }>;
  gradientStops: Array<{ offset: number; color: string }>;
  reset: () => void;
}

/**
 * Minimal recording CanvasRenderingContext2D for happy-dom tests. Only the
 * methods used by the game renderer/sprites/GamePlayer are implemented.
 */
export function createFakeCanvasContext(): FakeCanvasContext {
  const calls: RecordedCall[] = [];
  const translateCalls: Array<[number, number]> = [];
  const textCalls: FakeCanvasContext["textCalls"] = [];
  const gradientStops: FakeCanvasContext["gradientStops"] = [];

  const record = (name: string, args: unknown[]) => {
    calls.push({ name, args });
  };

  const gradient = {
    addColorStop: (offset: number, color: string) => {
      gradientStops.push({ offset, color });
      record("addColorStop", [offset, color]);
    },
  };

  const raw: Record<string, unknown> = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    lineJoin: "miter",
    lineCap: "butt",
    globalAlpha: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    createLinearGradient: (...args: unknown[]) => {
      record("createLinearGradient", args);
      return gradient;
    },
    setTransform: (...args: unknown[]) => record("setTransform", args),
    clearRect: (...args: unknown[]) => record("clearRect", args),
    fillRect: (...args: unknown[]) => record("fillRect", args),
    strokeRect: (...args: unknown[]) => record("strokeRect", args),
    save: (...args: unknown[]) => record("save", args),
    restore: (...args: unknown[]) => record("restore", args),
    translate: (x: number, y: number) => {
      translateCalls.push([x, y]);
      record("translate", [x, y]);
    },
    rotate: (...args: unknown[]) => record("rotate", args),
    beginPath: (...args: unknown[]) => record("beginPath", args),
    closePath: (...args: unknown[]) => record("closePath", args),
    arc: (...args: unknown[]) => record("arc", args),
    ellipse: (...args: unknown[]) => record("ellipse", args),
    moveTo: (...args: unknown[]) => record("moveTo", args),
    lineTo: (...args: unknown[]) => record("lineTo", args),
    quadraticCurveTo: (...args: unknown[]) => record("quadraticCurveTo", args),
    rect: (...args: unknown[]) => record("rect", args),
    measureText: (text: string) => {
      const font = typeof raw.font === "string" ? raw.font : "16px";
      const match = /(\d+(?:\.\d+)?)px/.exec(font);
      const size = match ? Number(match[1]) : 16;
      return { width: String(text).length * size * 0.56 };
    },
    fill: (...args: unknown[]) => record("fill", args),
    stroke: (...args: unknown[]) => record("stroke", args),
    fillText: (text: string, x: number, y: number, ...rest: unknown[]) => {
      textCalls.push({ name: "fillText", text, x, y });
      record("fillText", [text, x, y, ...rest]);
    },
    strokeText: (text: string, x: number, y: number, ...rest: unknown[]) => {
      textCalls.push({ name: "strokeText", text, x, y });
      record("strokeText", [text, x, y, ...rest]);
    },
  };

  const ctx = new Proxy(raw, {
    get(target, property) {
      return target[String(property)];
    },
    set(target, property, value) {
      target[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    calls,
    translateCalls,
    textCalls,
    gradientStops,
    reset: () => {
      calls.length = 0;
      translateCalls.length = 0;
      textCalls.length = 0;
      gradientStops.length = 0;
    },
  };
}
