"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { createGameAudio, type GameSound } from "@/game/audio";
import { renderGame, withAlpha } from "@/game/render";
import {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  createGameState,
  createInput,
  getHud,
  isPlayableSpec,
  pauseGame,
  resumeGame,
  startGame,
  stepGame,
  type GameEvent,
  type GameHud,
  type GameInput,
  type GameState,
  type GameStatus,
  type PlayableGameSpec,
} from "@/game/simulation";
import type { GameSpec } from "@/game/spec";
import { cn } from "@/lib/utils";

interface GamePlayerProps {
  spec: GameSpec;
  className?: string;
  /** Injectable RNG for deterministic tests/replays; defaults to Math.random. */
  random?: () => number;
  onGameEnd?: (result: { status: "won" | "lost"; score: number }) => void;
}

type HoldKey = "left" | "right" | "jump" | "slide";

function soundForEvent(event: GameEvent): GameSound | null {
  switch (event.type) {
    case "catch":
      return "catch";
    case "catch-bad":
    case "hit":
      return "bad";
    case "collect":
      return "collect";
    case "jump":
      return "jump";
    case "slide":
      return "slide";
    case "win":
      return "win";
    case "lose":
      return "lose";
    default:
      return null;
  }
}

function sameHud(a: GameHud, b: GameHud): boolean {
  return (
    a.status === b.status &&
    a.score === b.score &&
    a.lives === b.lives &&
    Math.ceil(a.timeLeftMs / 1000) === Math.ceil(b.timeLeftMs / 1000) &&
    Math.round(a.progress * 200) === Math.round(b.progress * 200) &&
    (a.slowMs > 0) === (b.slowMs > 0)
  );
}

function formatSeconds(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function templateLabel(template: PlayableGameSpec["template"]): string {
  return template === "catcher" ? "Catcher" : "Runner";
}

function initialHud(spec: PlayableGameSpec): GameHud {
  return {
    status: "ready",
    score: 0,
    lives: spec.lives,
    maxLives: spec.lives,
    timeLeftMs: spec.duration_seconds * 1000,
    elapsedMs: 0,
    progress: 0,
    template: spec.template,
    slowMs: 0,
  };
}

/**
 * Renders the Canvas engine for a validated GameSpec. Catcher and Runner are
 * playable now; Whack and Match arrive in the next engine session.
 */
export function GamePlayer(props: GamePlayerProps) {
  if (!isPlayableSpec(props.spec)) {
    return (
      <div
        className={cn(
          "rounded-3xl border border-border bg-card/70 p-6 text-center",
          props.className,
        )}
      >
        <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
          Canvas engine
        </p>
        <p className="mt-3 font-display text-2xl font-semibold">{props.spec.title}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          The {props.spec.template} template arrives in the next build. Catcher and Runner
          are playable now.
        </p>
      </div>
    );
  }
  return (
    <PlayableGame
      key={JSON.stringify(props.spec)}
      spec={props.spec}
      className={props.className}
      random={props.random}
      onGameEnd={props.onGameEnd}
    />
  );
}

interface PlayableGameProps {
  spec: PlayableGameSpec;
  className?: string;
  random?: () => number;
  onGameEnd?: (result: { status: "won" | "lost"; score: number }) => void;
}

function PlayableGame({ spec, className, random, onGameEnd }: PlayableGameProps) {
  const palette = spec.palette;
  const templateName = templateLabel(spec.template);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [initialState] = useState<GameState>(() =>
    createGameState(spec, random ?? Math.random),
  );
  const stateRef = useRef<GameState>(initialState);
  const inputRef = useRef<GameInput>(createInput());
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const audioRef = useRef<ReturnType<typeof createGameAudio> | null>(null);
  const randomRef = useRef<(() => number) | null>(random ?? null);
  const onEndRef = useRef(onGameEnd ?? null);

  const [status, setStatus] = useState<GameStatus>("ready");
  const [hud, setHud] = useState<GameHud>(() => initialHud(spec));
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    randomRef.current = random ?? null;
  }, [random]);

  useEffect(() => {
    onEndRef.current = onGameEnd ?? null;
  }, [onGameEnd]);

  useEffect(() => {
    const audio = createGameAudio();
    audioRef.current = audio;
    return () => {
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const state = stateRef.current;
    if (!canvas || !state) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const rect = canvas.getBoundingClientRect();
    const cssWidth = rect.width > 0 ? rect.width : WORLD_WIDTH;
    const dpr =
      Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const targetWidth = Math.max(320, Math.round(cssWidth * dpr));
    const targetHeight = Math.round(targetWidth * (WORLD_HEIGHT / WORLD_WIDTH));
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    context.setTransform(
      canvas.width / WORLD_WIDTH,
      0,
      0,
      canvas.height / WORLD_HEIGHT,
      0,
      0,
    );
    renderGame(context, spec, state);
  }, [spec]);

  const playSounds = useCallback((events: GameEvent[]) => {
    const audio = audioRef.current;
    if (!audio) return;
    for (const event of events) {
      const sound = soundForEvent(event);
      if (sound) audio.play(sound);
    }
  }, []);

  const cancelLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    runningRef.current = false;
    lastTsRef.current = null;
  }, []);

  const scheduleFrame = useCallback(() => {
    if (runningRef.current) return;
    runningRef.current = true;
    lastTsRef.current = null;
    const loop = (timestamp: number) => {
      const state = stateRef.current;
      if (!state || state.status !== "playing") {
        runningRef.current = false;
        rafRef.current = null;
        return;
      }
      if (lastTsRef.current === null) lastTsRef.current = timestamp;
      const dt = Math.min(100, Math.max(0, timestamp - lastTsRef.current));
      lastTsRef.current = timestamp;
      const events = stepGame(state, spec, inputRef.current, dt);
      playSounds(events);
      draw();
      const nextHud = getHud(state, spec);
      setHud((previous) => (sameHud(previous, nextHud) ? previous : nextHud));
      if (state.status === "playing") {
        rafRef.current = window.requestAnimationFrame(loop);
      } else {
        runningRef.current = false;
        rafRef.current = null;
        setStatus(state.status);
        if (state.status === "won" || state.status === "lost") {
          onEndRef.current?.({ status: state.status, score: state.score });
        }
      }
    };
    rafRef.current = window.requestAnimationFrame(loop);
  }, [draw, playSounds, spec]);

  const startFresh = useCallback(() => {
    cancelLoop();
    const audio = audioRef.current;
    if (audio) {
      audio.unlock();
      audio.play("click");
    }
    const next = createGameState(spec, randomRef.current ?? Math.random);
    inputRef.current = createInput();
    stateRef.current = next;
    startGame(next);
    setStatus(next.status);
    setHud(getHud(next, spec));
    draw();
    scheduleFrame();
  }, [cancelLoop, draw, scheduleFrame, spec]);

  const handlePause = useCallback(() => {
    const state = stateRef.current;
    if (!state || !pauseGame(state)) return;
    cancelLoop();
    setStatus(state.status);
    setHud(getHud(state, spec));
    draw();
  }, [cancelLoop, draw, spec]);

  const handleResume = useCallback(() => {
    const state = stateRef.current;
    if (!state || !resumeGame(state)) return;
    const audio = audioRef.current;
    if (audio) {
      audio.unlock();
      audio.play("click");
    }
    setStatus(state.status);
    setHud(getHud(state, spec));
    scheduleFrame();
  }, [scheduleFrame, spec]);

  // Canvas resize handling.
  useEffect(() => {
    draw();
    const canvas = canvasRef.current;
    let observer: ResizeObserver | null = null;
    if (canvas && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => draw());
      observer.observe(canvas);
    }
    const handleResize = () => draw();
    window.addEventListener("resize", handleResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, [draw]);

  useEffect(() => () => cancelLoop(), [cancelLoop]);

  // Keyboard controls.
  useEffect(() => {
    function isInteractiveTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        target.isContentEditable
      );
    }

    function onKeyDown(event: KeyboardEvent) {
      const state = stateRef.current;
      if (!state || isInteractiveTarget(event.target)) return;
      const key = event.key;
      const playing = state.status === "playing";
      if (key === "ArrowLeft" || key === "a" || key === "A") {
        if (playing) {
          inputRef.current.left = true;
          event.preventDefault();
        }
      } else if (key === "ArrowRight" || key === "d" || key === "D") {
        if (playing) {
          inputRef.current.right = true;
          event.preventDefault();
        }
      } else if (
        key === " " ||
        key === "Spacebar" ||
        key === "ArrowUp" ||
        key === "w" ||
        key === "W"
      ) {
        if (state.status === "ready" || state.status === "won" || state.status === "lost") {
          event.preventDefault();
          startFresh();
        } else if (playing) {
          event.preventDefault();
          inputRef.current.jump = true;
        }
      } else if (key === "ArrowDown" || key === "s" || key === "S") {
        if (playing) {
          inputRef.current.slide = true;
          event.preventDefault();
        }
      } else if (key === "p" || key === "P" || key === "Escape") {
        if (playing) {
          event.preventDefault();
          handlePause();
        } else if (state.status === "paused") {
          event.preventDefault();
          handleResume();
        }
      }
    }

    function onKeyUp(event: KeyboardEvent) {
      const key = event.key;
      if (key === "ArrowLeft" || key === "a" || key === "A") {
        inputRef.current.left = false;
      } else if (key === "ArrowRight" || key === "d" || key === "D") {
        inputRef.current.right = false;
      } else if (
        key === " " ||
        key === "Spacebar" ||
        key === "ArrowUp" ||
        key === "w" ||
        key === "W"
      ) {
        inputRef.current.jump = false;
      } else if (key === "ArrowDown" || key === "s" || key === "S") {
        inputRef.current.slide = false;
      }
    }

    function onBlur() {
      inputRef.current.left = false;
      inputRef.current.right = false;
      inputRef.current.jump = false;
      inputRef.current.slide = false;
      inputRef.current.pointerX = null;
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [handlePause, handleResume, startFresh]);

  const setHold = useCallback((key: HoldKey, active: boolean) => {
    inputRef.current[key] = active;
    const audio = audioRef.current;
    if (active && audio) audio.unlock();
  }, []);

  function holdHandlers(key: HoldKey) {
    return {
      onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        setHold(key, true);
      },
      onPointerUp: () => setHold(key, false),
      onPointerCancel: () => setHold(key, false),
      onPointerLeave: () => setHold(key, false),
      onContextMenu: (event: ReactMouseEvent<HTMLButtonElement>) => event.preventDefault(),
    };
  }

  function updatePointerTarget(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * WORLD_WIDTH;
    inputRef.current.pointerX = Math.min(WORLD_WIDTH - 46, Math.max(46, x));
  }

  function handleCanvasPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const state = stateRef.current;
    if (!state || state.status !== "playing") return;
    const audio = audioRef.current;
    if (audio) audio.unlock();
    if (spec.template === "catcher") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // pointer capture is optional
      }
      updatePointerTarget(event);
    } else {
      inputRef.current.jump = true;
    }
  }

  function handleCanvasPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (spec.template === "catcher" && inputRef.current.pointerX !== null) {
      updatePointerTarget(event);
    }
  }

  function handleCanvasPointerEnd(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (spec.template === "catcher") {
      inputRef.current.pointerX = null;
    } else {
      inputRef.current.jump = false;
    }
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // pointer capture is optional
    }
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    const audio = audioRef.current;
    if (audio) {
      audio.unlock();
      audio.setMuted(next);
      if (!next) audio.play("click");
    }
  }

  return (
    <div
      className={cn(
        "w-full max-w-[34rem] rounded-[26px] border-2 bg-[#0d0d13] p-3 shadow-[10px_10px_0_rgba(212,255,63,0.16)]",
        className,
      )}
      style={{ borderColor: withAlpha(palette.primary, 0.65) }}
    >
      <div className="flex items-center justify-between gap-3 px-1 pb-2.5">
        <div className="min-w-0">
          <p
            className="truncate font-display text-base leading-tight font-semibold"
            style={{ color: palette.text }}
          >
            {spec.title}
          </p>
          <p
            className="font-mono text-[10px] tracking-[0.16em] uppercase"
            style={{ color: withAlpha(palette.text, 0.6) }}
          >
            {templateName} · canvas engine
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-9"
            aria-label={muted ? "Unmute game sounds" : "Mute game sounds"}
            onClick={toggleMute}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </Button>
          {status === "playing" || status === "paused" ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9"
              aria-label={status === "playing" ? "Pause game" : "Resume game"}
              onClick={status === "playing" ? handlePause : handleResume}
            >
              {status === "playing" ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4" />
              )}
            </Button>
          ) : null}
        </div>
      </div>

      <div
        className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: palette.background,
          borderColor: withAlpha(palette.text, 0.16),
        }}
      >
        <canvas
          ref={canvasRef}
          aria-label={`${spec.title} game canvas`}
          className="absolute inset-0 size-full touch-none select-none"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerEnd}
          onPointerCancel={handleCanvasPointerEnd}
          onPointerLeave={handleCanvasPointerEnd}
        />

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2 font-mono text-[10px] tracking-[0.12em] uppercase">
          <span
            className="rounded-full border bg-[#08080b]/70 px-2.5 py-1 backdrop-blur-sm"
            style={{
              borderColor: withAlpha(palette.primary, 0.35),
              color: palette.primary,
            }}
          >
            SCORE {String(hud.score).padStart(4, "0")}
          </span>
          <span className="flex items-center gap-1.5">
            {hud.slowMs > 0 ? (
              <span
                className="rounded-full border px-2 py-1"
                style={{
                  borderColor: withAlpha(palette.accent, 0.5),
                  color: palette.accent,
                  backgroundColor: "rgba(8, 8, 11, 0.7)",
                }}
              >
                SLOW
              </span>
            ) : null}
            <span
              className="rounded-full border bg-[#08080b]/70 px-2.5 py-1 backdrop-blur-sm"
              style={{
                borderColor: withAlpha(palette.text, 0.2),
                color: palette.text,
              }}
            >
              TIME {formatSeconds(hud.timeLeftMs)}
            </span>
          </span>
          <span
            className="flex items-center gap-1 rounded-full border bg-[#08080b]/70 px-2.5 py-1 backdrop-blur-sm"
            aria-label={`${hud.lives} lives`}
            style={{ borderColor: withAlpha(palette.danger, 0.35) }}
          >
            {Array.from({ length: hud.maxLives }).map((_, index) => (
              <Heart
                key={index}
                className="size-3"
                style={{
                  color:
                    index < hud.lives ? palette.danger : withAlpha(palette.text, 0.25),
                }}
                fill={index < hud.lives ? palette.danger : "transparent"}
              />
            ))}
          </span>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-[#08080b]/60">
          <div
            className="h-full transition-[width] duration-150 ease-linear"
            style={{
              width: `${Math.round(hud.progress * 100)}%`,
              backgroundColor: palette.primary,
            }}
          />
        </div>

        {status !== "playing" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#08080b]/85 px-5 text-center backdrop-blur-[2px]">
            {status === "ready" ? (
              <>
                <p
                  className="font-mono text-[10px] tracking-[0.2em] uppercase"
                  style={{ color: palette.primary }}
                >
                  {templateName} · ready
                </p>
                <h3
                  className="font-display text-2xl font-semibold sm:text-3xl"
                  style={{ color: palette.text }}
                >
                  {spec.title}
                </h3>
                <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {spec.instructions}
                </p>
                <p className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                  {spec.template === "catcher"
                    ? "Arrow keys or drag to move · catch good, dodge bad"
                    : "Space / ↑ jump · ↓ slide · grab collectibles"}
                </p>
                <Button type="button" size="lg" onClick={startFresh}>
                  <Play className="size-4 fill-current" /> Play now
                </Button>
              </>
            ) : null}

            {status === "paused" ? (
              <>
                <p
                  className="font-mono text-[10px] tracking-[0.2em] uppercase"
                  style={{ color: palette.accent }}
                >
                  Paused
                </p>
                <h3
                  className="font-display text-2xl font-semibold"
                  style={{ color: palette.text }}
                >
                  Take a breath.
                </h3>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button type="button" size="lg" onClick={handleResume}>
                    <Play className="size-4 fill-current" /> Resume
                  </Button>
                  <Button type="button" size="lg" variant="secondary" onClick={startFresh}>
                    <RotateCcw className="size-4" /> Restart
                  </Button>
                </div>
              </>
            ) : null}

            {status === "won" || status === "lost" ? (
              <>
                <p
                  className="font-mono text-[10px] tracking-[0.2em] uppercase"
                  style={{
                    color: status === "won" ? palette.primary : palette.danger,
                  }}
                >
                  {status === "won" ? "Round cleared" : "Out of lives"}
                </p>
                <h3
                  className="font-display text-2xl font-semibold sm:text-3xl"
                  style={{ color: palette.text }}
                >
                  {status === "won" ? spec.win_message : spec.lose_message}
                </h3>
                <p className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
                  Final score{" "}
                  <span style={{ color: palette.primary }}>{hud.score}</span>
                </p>
                <Button type="button" size="lg" onClick={startFresh}>
                  <RotateCcw className="size-4" /> Play again
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 px-0.5 pt-3">
        {spec.template === "catcher" ? (
          <div className="flex flex-1 items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-11 flex-1 touch-none font-mono text-[10px] tracking-[0.12em] uppercase select-none"
              aria-label="Move basket left"
              {...holdHandlers("left")}
            >
              <ChevronLeft className="size-4" /> Left
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="h-11 flex-1 touch-none font-mono text-[10px] tracking-[0.12em] uppercase select-none"
              aria-label="Move basket right"
              {...holdHandlers("right")}
            >
              Right <ChevronRight className="size-4" />
            </Button>
          </div>
        ) : (
          <div className="flex flex-1 items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-11 flex-1 touch-none font-mono text-[10px] tracking-[0.12em] uppercase select-none"
              aria-label="Jump"
              {...holdHandlers("jump")}
            >
              Jump
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="h-11 flex-1 touch-none font-mono text-[10px] tracking-[0.12em] uppercase select-none"
              aria-label="Slide"
              {...holdHandlers("slide")}
            >
              Slide
            </Button>
          </div>
        )}
      </div>

      <p
        className="px-1 pt-2 text-center font-mono text-[10px] tracking-[0.1em] uppercase"
        style={{ color: withAlpha(palette.text, 0.55) }}
      >
        {spec.template === "catcher"
          ? `Catch good items · dodge bad ones · ${hud.maxLives} lives`
          : `Jump ground obstacles · slide under flying ones · ${hud.maxLives} lives`}
      </p>
    </div>
  );
}
