"use client";

import { useState } from "react";
import { Gamepad2, Keyboard, Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DEMO_CATCHER_SPEC,
  DEMO_MATCH_SPEC,
  DEMO_RUNNER_SPEC,
  DEMO_WHACK_SPEC,
} from "@/game/demo-specs";
import { roundDurationMs } from "@/game/simulation";
import type { GameSpec } from "@/game/spec";
import { cn } from "@/lib/utils";

import { GamePlayer } from "./game-player";

type BenchKey = GameSpec["template"];

interface BenchOption {
  key: BenchKey;
  label: string;
  spec: GameSpec;
  controls: string;
  touch: string;
}

const OPTIONS: BenchOption[] = [
  {
    key: "catcher",
    label: "Catcher",
    spec: DEMO_CATCHER_SPEC,
    controls: "← → or A/D to move · drag on the canvas · P pauses",
    touch: "Hold LEFT / RIGHT buttons or drag a finger on the canvas.",
  },
  {
    key: "runner",
    label: "Runner",
    spec: DEMO_RUNNER_SPEC,
    controls: "Space / ↑ / W jumps · ↓ / S slides · P pauses",
    touch: "Tap JUMP or SLIDE buttons, or tap the canvas to jump.",
  },
  {
    key: "whack",
    label: "Whack",
    spec: DEMO_WHACK_SPEC,
    controls: "Arrows / WASD move the ring · Space whacks · 1–9 direct",
    touch: "Tap a pop-up target. Never tap the bomb.",
  },
  {
    key: "match",
    label: "Match",
    spec: DEMO_MATCH_SPEC,
    controls: "Arrows / WASD move · Space / Enter flips the selected card",
    touch: "Tap two cards to test a pair. Peek shows every card first.",
  },
];

export function EngineBench() {
  const [selected, setSelected] = useState<BenchKey>("catcher");
  const option = OPTIONS.find((item) => item.key === selected) ?? OPTIONS[0]!;
  const roundSeconds = Math.round(roundDurationMs(option.spec) / 1000);
  const livesLabel =
    option.spec.template === "match"
      ? `${option.spec.card_pairs} pairs`
      : `${option.spec.lives} lives`;

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-8 lg:py-12">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
              Engine bench
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Canvas engine preview
            </h1>
          </div>
          <div
            className="flex flex-wrap items-center gap-1 rounded-2xl border border-border bg-card p-1 sm:rounded-full"
            role="group"
            aria-label="Sample game template"
          >
            {OPTIONS.map((item) => (
              <Button
                key={item.key}
                type="button"
                size="sm"
                variant={item.key === selected ? "default" : "ghost"}
                aria-pressed={item.key === selected}
                className="rounded-full font-mono text-[10px] tracking-[0.14em] uppercase"
                onClick={() => setSelected(item.key)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>

        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Four sample specs rendered by the fixed Next.js Canvas engine. The AI only
          supplies this JSON spec — never HTML, CSS or JavaScript. Generated games from
          the studio will load into the same player.
        </p>

        <div className="mt-7">
          <GamePlayer key={option.key} spec={option.spec} className="max-w-[42rem]" />
        </div>
      </div>

      <aside className="flex min-w-0 flex-col gap-4">
        <div className="rounded-2xl border border-border bg-card/70 p-5">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            <Gamepad2 className="size-4" />
            Current spec
          </div>
          <h2 className="mt-3 font-display text-xl font-semibold">
            {option.spec.title}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {option.spec.tagline}
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border/70 pt-4 font-mono text-[10px] tracking-[0.12em] uppercase">
            <div>
              <dt className="text-muted-foreground">Template</dt>
              <dd className="mt-1 text-foreground">{option.spec.template}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Round</dt>
              <dd className="mt-1 text-foreground">{roundSeconds}s</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {option.spec.template === "match" ? "Pairs" : "Lives"}
              </dt>
              <dd className="mt-1 text-foreground">{livesLabel}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Canvas</dt>
              <dd className="mt-1 text-foreground">480 × 360</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-border bg-card/70 p-5">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            <Keyboard className="size-4" />
            Controls
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {option.controls}
          </p>
          <div className="mt-4 flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            <Smartphone className="size-4" />
            Touch
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {option.touch}
          </p>
        </div>

        <div
          className={cn(
            "rounded-2xl border border-primary/30 bg-primary/5 p-5",
            "font-mono text-[10px] leading-relaxed tracking-[0.1em] text-muted-foreground uppercase",
          )}
        >
          All four templates are live. Use the download button in the player to save a
          1200 × 630 share card PNG with the game palette, title and sprites.
        </div>
      </aside>
    </div>
  );
}
