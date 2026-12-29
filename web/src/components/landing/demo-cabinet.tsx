"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Heart, Play, RotateCcw, Sparkles } from "lucide-react";

import type { DemoKind, DemoPreset } from "@/components/landing/demo-presets";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface FallItem {
  id: number;
  kind: DemoKind;
  x: number;
  y: number;
  speed: number;
  wobble: number;
}

type Phase = "static" | "playing" | "over";

interface Engine {
  phase: Phase;
  items: FallItem[];
  basketX: number;
  score: number;
  lives: number;
  elapsed: number;
  spawnClock: number;
  overSince: number;
  flash: { kind: "good" | "bad"; until: number } | null;
}

interface Snapshot {
  phase: Phase;
  items: FallItem[];
  basketX: number;
  score: number;
  lives: number;
  flash: "good" | "bad" | null;
}

const MAX_LIVES = 3;
const STATIC_SCORE = 120;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function makeStaticEngine(): Engine {
  return {
    phase: "static",
    items: [
      { id: -1, kind: "good", x: 24, y: 24, speed: 0, wobble: 0 },
      { id: -2, kind: "bonus", x: 68, y: 16, speed: 0, wobble: 0 },
      { id: -3, kind: "bad", x: 82, y: 52, speed: 0, wobble: 0 },
      { id: -4, kind: "good", x: 40, y: 58, speed: 0, wobble: 0 },
    ],
    basketX: 50,
    score: STATIC_SCORE,
    lives: MAX_LIVES,
    elapsed: 0,
    spawnClock: 0,
    overSince: 0,
    flash: null,
  };
}

function makeFreshEngine(): Engine {
  // Start with a few items already in the air so the cabinet feels alive at once.
  return {
    phase: "playing",
    items: [
      { id: -11, kind: "good", x: 26, y: 14, speed: 30, wobble: 0.4 },
      { id: -12, kind: "bonus", x: 64, y: 36, speed: 32, wobble: 1.8 },
      { id: -13, kind: "bad", x: 84, y: 8, speed: 36, wobble: 3.1 },
    ],
    basketX: 50,
    score: 0,
    lives: MAX_LIVES,
    elapsed: 0,
    spawnClock: 0.55,
    overSince: 0,
    flash: null,
  };
}

function toSnapshot(engine: Engine): Snapshot {
  const flash = engine.flash && engine.elapsed <= engine.flash.until ? engine.flash.kind : null;
  return {
    phase: engine.phase,
    items: engine.items.map((item) => ({ ...item })),
    basketX: engine.basketX,
    score: engine.score,
    lives: engine.lives,
    flash,
  };
}

interface StepInput {
  auto: boolean;
  direction: number;
  pointerActive: boolean;
  pointerTarget: number | null;
}

function stepEngine(engine: Engine, dt: number, input: StepInput, spawn: () => FallItem): void {
  engine.elapsed += dt;
  const speedScale = 1 + Math.min(0.55, engine.elapsed / 50);

  if (input.auto) {
    let target = 50;
    let bestY = -Number.MAX_VALUE;
    for (const item of engine.items) {
      if (item.kind !== "bad" && item.y > bestY) {
        bestY = item.y;
        target = item.x;
      }
    }
    const maxStep = 62 * dt;
    engine.basketX = clamp(
      engine.basketX + clamp(target - engine.basketX, -maxStep, maxStep),
      9,
      91,
    );
  } else if (input.pointerActive && input.pointerTarget !== null) {
    const maxStep = 168 * dt;
    engine.basketX = clamp(
      engine.basketX + clamp(input.pointerTarget - engine.basketX, -maxStep, maxStep),
      9,
      91,
    );
  } else if (input.direction !== 0) {
    engine.basketX = clamp(engine.basketX + input.direction * 112 * dt, 9, 91);
  }

  engine.spawnClock -= dt;
  if (engine.spawnClock <= 0) {
    const item = spawn();
    item.speed *= speedScale * (engine.elapsed < 3 ? 0.85 : 1);
    engine.items.push(item);
    engine.spawnClock = 0.6 + Math.random() * 0.35;
  }

  const remaining: FallItem[] = [];
  for (const item of engine.items) {
    item.y += item.speed * dt;
    item.x = clamp(item.x + Math.sin(engine.elapsed * 1.7 + item.wobble) * 2.4 * dt, 6, 94);
    const caught = item.y >= 80 && item.y <= 98 && Math.abs(item.x - engine.basketX) <= 11;
    if (caught) {
      if (item.kind === "bad") {
        engine.lives = Math.max(0, engine.lives - 1);
        engine.flash = { kind: "bad", until: engine.elapsed + 0.45 };
      } else {
        engine.score += item.kind === "bonus" ? 25 : 10;
        engine.flash = { kind: "good", until: engine.elapsed + 0.35 };
      }
      continue;
    }
    if (item.y <= 106) remaining.push(item);
  }
  engine.items = remaining;

  if (engine.lives <= 0) {
    engine.phase = "over";
    engine.overSince = 0;
    engine.items = [];
    engine.flash = null;
  }
}

export function DemoCabinet({ preset }: { preset: DemoPreset }) {
  const palette = preset.palette;
  const [view, setView] = useState<Snapshot>(() => toSnapshot(makeStaticEngine()));
  const [autoUi, setAutoUi] = useState(true);
  const [reducedUi, setReducedUi] = useState(false);

  const engineRef = useRef<Engine>(makeStaticEngine());
  const autoRef = useRef(true);
  const reducedRef = useRef(false);
  const directionRef = useRef(0);
  const pointerActiveRef = useRef(false);
  const pointerTargetRef = useRef<number | null>(null);
  const itemIdRef = useRef(100);
  const playfieldRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const publish = () => setView(toSnapshot(engineRef.current));
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let disposed = false;
    let onScreen = true;
    let tabVisible = !document.hidden;
    let lastPublish = 0;
    const playfield = playfieldRef.current;
    const observer =
      typeof IntersectionObserver !== "undefined" && playfield
        ? new IntersectionObserver(
            (entries) => {
              onScreen = entries[0]?.isIntersecting ?? true;
            },
            { rootMargin: "80px" },
          )
        : null;
    if (observer && playfield) observer.observe(playfield);
    const onVisibilityChange = () => {
      tabVisible = !document.hidden;
      last = 0;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const spawn = (): FallItem => {
      const roll = Math.random();
      const kind: DemoKind = roll < 0.64 ? "good" : roll < 0.82 ? "bonus" : "bad";
      itemIdRef.current += 1;
      return {
        id: itemIdRef.current,
        kind,
        x: 10 + Math.random() * 80,
        y: -8,
        speed: kind === "bad" ? 28 : 22 + Math.random() * 10,
        wobble: Math.random() * Math.PI * 2,
      };
    };

    const resetForMotion = () => {
      const prefersReduced = media.matches;
      reducedRef.current = prefersReduced;
      setReducedUi(prefersReduced);
      autoRef.current = true;
      setAutoUi(true);
      directionRef.current = 0;
      pointerActiveRef.current = false;
      pointerTargetRef.current = null;
      engineRef.current = prefersReduced ? makeStaticEngine() : makeFreshEngine();
      last = 0;
      lastPublish = 0;
      publish();
    };

    const frameStep = (timestamp: number) => {
      if (disposed) return;
      frame = window.requestAnimationFrame(frameStep);
      if (!onScreen || !tabVisible) {
        last = 0;
        return;
      }
      if (last === 0) {
        last = timestamp;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (timestamp - last) / 1000));
      last = timestamp;
      const engine = engineRef.current;
      const auto = autoRef.current;
      if (engine.phase === "playing") {
        stepEngine(
          engine,
          dt,
          {
            auto,
            direction: directionRef.current,
            pointerActive: pointerActiveRef.current,
            pointerTarget: pointerTargetRef.current,
          },
          spawn,
        );
        if (timestamp - lastPublish >= 33) {
          lastPublish = timestamp;
          publish();
        }
      } else if (engine.phase === "over") {
        engine.overSince += dt;
        if (auto && engine.overSince >= 1.8) {
          engineRef.current = makeFreshEngine();
          publish();
        }
      }
    };

    resetForMotion();
    media.addEventListener("change", resetForMotion);
    frame = window.requestAnimationFrame(frameStep);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      media.removeEventListener("change", resetForMotion);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [preset]);

  function startFresh(mode: "auto" | "manual") {
    const nextAuto = mode === "auto" && !reducedRef.current;
    autoRef.current = nextAuto;
    setAutoUi(nextAuto);
    directionRef.current = 0;
    pointerActiveRef.current = false;
    pointerTargetRef.current = null;
    engineRef.current = makeFreshEngine();
    setView(toSnapshot(engineRef.current));
  }

  function switchToManual() {
    if (autoRef.current) {
      autoRef.current = false;
      setAutoUi(false);
    }
  }

  function toggleAuto() {
    if (reducedRef.current) {
      startFresh("manual");
      return;
    }
    const engine = engineRef.current;
    if (autoRef.current) {
      autoRef.current = false;
      setAutoUi(false);
      if (engine.phase !== "playing") startFresh("manual");
      return;
    }
    autoRef.current = true;
    setAutoUi(true);
    if (engine.phase !== "playing") startFresh("auto");
  }

  function pressDirection(direction: -1 | 1) {
    if (engineRef.current.phase !== "playing") return;
    switchToManual();
    pointerActiveRef.current = false;
    directionRef.current = direction;
  }

  function releaseDirection() {
    directionRef.current = 0;
  }

  function nudge(direction: -1 | 1) {
    const engine = engineRef.current;
    if (engine.phase !== "playing") return;
    switchToManual();
    pointerActiveRef.current = false;
    directionRef.current = 0;
    engine.basketX = clamp(engine.basketX + direction * 9, 9, 91);
    setView(toSnapshot(engine));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      event.preventDefault();
      pressDirection(-1);
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      event.preventDefault();
      pressDirection(1);
    }
  }

  function handleKeyUp(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "a" ||
      event.key === "A" ||
      event.key === "d" ||
      event.key === "D"
    ) {
      directionRef.current = 0;
    }
  }

  function pointerPercent(clientX: number): number | null {
    const rect = playfieldRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    return clamp(((clientX - rect.left) / rect.width) * 100, 9, 91);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    if (reducedRef.current && engineRef.current.phase === "static") {
      startFresh("manual");
    } else {
      switchToManual();
    }
    pointerActiveRef.current = true;
    pointerTargetRef.current = pointerPercent(event.clientX);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pointerActiveRef.current) return;
    pointerTargetRef.current = pointerPercent(event.clientX);
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (!pointerActiveRef.current) return;
    pointerActiveRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function tokenFor(kind: DemoKind) {
    if (kind === "good") return preset.good;
    if (kind === "bonus") return preset.bonus;
    return preset.bad;
  }

  const isStatic = view.phase === "static";
  const isOver = view.phase === "over";
  const basketColor = view.flash === "bad" ? palette.danger : palette.primary;
  const liveAnnouncement =
    view.phase === "over"
      ? `Demo over. Score ${view.score}.`
      : view.phase === "playing"
        ? `Demo running. Score ${view.score}, ${view.lives} lives.`
        : "Demo paused for reduced motion. Press Try the demo to play manually.";

  return (
    <div className="relative mx-auto w-full max-w-[30rem]">
      <div
        aria-hidden
        className="absolute -inset-4 rounded-[32px] bg-gradient-to-br from-primary/25 via-transparent to-accent/25 blur-2xl"
      />
      <div
        className="relative rounded-[26px] border-2 bg-[#0d0d13] p-3 shadow-[10px_10px_0_rgba(212,255,63,0.22)] transition-colors"
        style={{ borderColor: `${palette.primary}99` }}
      >
        <div
          className="flex items-center justify-between gap-2 px-1 pb-2 font-mono text-[10px] uppercase tracking-[0.16em]"
          style={{ color: palette.muted }}
        >
          <span className="truncate">Cabinet 001 · {preset.templateLabel}</span>
          <span className="flex shrink-0 items-center gap-1.5" style={{ color: palette.primary }}>
            <span
              className={cn("inline-block size-1.5 rounded-full bg-current", !reducedUi && "animate-pulse")}
            />
            live demo
          </span>
        </div>

        <div
          ref={playfieldRef}
          role="group"
          aria-label={`Live demo game: ${preset.title}. Use the left and right arrow keys, drag, or the on-screen buttons to move the basket.`}
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onBlur={() => {
            directionRef.current = 0;
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className="relative aspect-[4/3] w-full touch-none overflow-hidden rounded-xl border outline-none select-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0d13]"
          style={{ backgroundColor: palette.background, borderColor: `${palette.text}1f` }}
        >
          {/* backdrop: grid + glow + scanlines, purely decorative */}
          <div
            aria-hidden
            className="absolute inset-0"
            style={{
              backgroundImage: `linear-gradient(to right, ${palette.text}12 1px, transparent 1px), linear-gradient(to bottom, ${palette.text}12 1px, transparent 1px)`,
              backgroundSize: "34px 34px",
            }}
          />
          <div
            aria-hidden
            className="absolute -top-16 -left-10 size-44 rounded-full blur-3xl"
            style={{ backgroundColor: `${palette.primary}26` }}
          />
          <div
            aria-hidden
            className="absolute -right-12 -bottom-16 size-48 rounded-full blur-3xl"
            style={{ backgroundColor: `${palette.accent}24` }}
          />
          <div aria-hidden className="scanlines absolute inset-0 opacity-50" />

          <div
            className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between font-mono text-[10px] tracking-[0.16em] uppercase"
            aria-hidden
          >
            <span style={{ color: palette.primary }}>
              SCORE {String(view.score).padStart(5, "0")}
            </span>
            <span className="flex items-center gap-1">
              {Array.from({ length: MAX_LIVES }).map((_, index) => (
                <Heart
                  key={index}
                  className="size-3.5"
                  style={{ color: index < view.lives ? palette.danger : `${palette.muted}55` }}
                  fill={index < view.lives ? palette.danger : "transparent"}
                />
              ))}
            </span>
          </div>

          {view.items.map((item) => {
            const token = tokenFor(item.kind);
            const Icon = token.icon;
            const color =
              item.kind === "bad"
                ? palette.danger
                : item.kind === "bonus"
                  ? palette.accent
                  : palette.primary;
            return (
              <span
                key={item.id}
                aria-hidden
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${item.x}%`, top: `${item.y}%`, color }}
              >
                <Icon className="size-6 drop-shadow-[0_0_10px_currentColor] sm:size-7" strokeWidth={2.3} />
              </span>
            );
          })}

          <div
            aria-hidden
            className="absolute bottom-[2%] h-[9%] w-[22%] -translate-x-1/2 rounded-t-md rounded-b-[14px] border-2 transition-colors duration-150"
            style={{
              left: `${view.basketX}%`,
              borderColor: basketColor,
              background: `linear-gradient(180deg, ${basketColor}38, ${basketColor}0d)`,
            }}
          >
            <span
              className="absolute -top-1 left-1/2 h-1.5 w-[112%] -translate-x-1/2 rounded-full"
              style={{ backgroundColor: basketColor }}
            />
            <span
              className="absolute inset-x-0 bottom-1 text-center font-mono text-[8px] tracking-[0.12em] uppercase"
              style={{ color: basketColor }}
            >
              {preset.good.label}
            </span>
          </div>

          {isStatic ? (
            <div
              className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#08080b]/70 px-4 text-center backdrop-blur-[2px]"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <p className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
                Reduced motion · static preview
              </p>
              <p className="max-w-[16rem] font-display text-xl font-semibold text-foreground">
                {preset.title}
              </p>
              <Button type="button" size="sm" onClick={() => startFresh("manual")}>
                <Play className="size-3.5 fill-current" /> Try the demo
              </Button>
            </div>
          ) : null}

          {isOver ? (
            <div
              className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#08080b]/78 px-4 text-center backdrop-blur-[2px]"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <p className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
                Demo over
              </p>
              <p className="font-display text-3xl font-semibold" style={{ color: palette.primary }}>
                {view.score} pts
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button type="button" size="sm" onClick={() => startFresh("manual")}>
                  <RotateCcw className="size-3.5" /> Play again
                </Button>
                {!reducedUi ? (
                  <Button type="button" size="sm" variant="secondary" onClick={() => startFresh("auto")}>
                    <Sparkles className="size-3.5" /> Auto demo
                  </Button>
                ) : null}
              </div>
              {autoUi && !reducedUi ? (
                <p className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                  Auto-restarting…
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-3">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9 rounded-lg"
              aria-label="Hold to move basket left"
              onPointerDown={(event) => {
                event.preventDefault();
                pressDirection(-1);
              }}
              onPointerUp={releaseDirection}
              onPointerLeave={releaseDirection}
              onPointerCancel={releaseDirection}
              onClick={(event) => {
                if (event.detail === 0) nudge(-1);
              }}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9 rounded-lg"
              aria-label="Hold to move basket right"
              onPointerDown={(event) => {
                event.preventDefault();
                pressDirection(1);
              }}
              onPointerUp={releaseDirection}
              onPointerLeave={releaseDirection}
              onPointerCancel={releaseDirection}
              onClick={(event) => {
                if (event.detail === 0) nudge(1);
              }}
            >
              <ChevronRight className="size-4" />
            </Button>
            <span className="ml-1 hidden font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase sm:inline">
              drag or ← →
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleAuto}
              aria-pressed={!reducedUi && autoUi}
              className="h-9 font-mono text-[10px] tracking-[0.12em] uppercase"
            >
              {reducedUi ? (
                <>
                  <Play className="size-3.5" />{" "}
                  {view.phase === "static" ? "Try demo" : "Restart demo"}
                </>
              ) : autoUi ? (
                <>
                  <Sparkles className="size-3.5" /> Auto demo
                </>
              ) : (
                <>
                  <Play className="size-3.5" /> Manual play
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label="Restart demo"
              onClick={() => startFresh(!reducedRef.current && autoRef.current ? "auto" : "manual")}
            >
              <RotateCcw className="size-4" />
            </Button>
          </div>
        </div>

        <p className="px-1 pt-2 text-center font-mono text-[10px] leading-relaxed tracking-[0.08em] text-muted-foreground uppercase">
          {preset.good.label} +10 · {preset.bonus.label} +25 · {preset.bad.label} −1 life
        </p>
        <p className="sr-only" aria-live="polite">
          {liveAnnouncement}
        </p>
      </div>
    </div>
  );
}
