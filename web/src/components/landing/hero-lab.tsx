"use client";

import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Dices, Sparkles } from "lucide-react";

import { DemoCabinet } from "@/components/landing/demo-cabinet";
import { DEMO_PRESETS } from "@/components/landing/demo-presets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STATS: ReadonlyArray<readonly [string, string, string]> = [
  ["01", "Prompt", "one line"],
  ["02", "Engine", "4 fixed templates"],
  ["03", "Providers", "9 presets"],
  ["04", "Offline eval", "100% mock gate"],
];

export function HeroLab() {
  const router = useRouter();
  const inputId = useId();
  const [presetIndex, setPresetIndex] = useState(0);
  const [prompt, setPrompt] = useState(DEMO_PRESETS[0].prompt);
  const preset = DEMO_PRESETS[presetIndex];

  function choosePreset(index: number) {
    const next = DEMO_PRESETS[index];
    setPresetIndex(index);
    setPrompt(next.prompt);
  }

  function shuffle() {
    choosePreset((presetIndex + 1) % DEMO_PRESETS.length);
  }

  const trimmed = prompt.trim();
  const registerHref = `/register?prompt=${encodeURIComponent(
    trimmed.length >= 3 ? trimmed : preset.prompt,
  )}`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(registerHref);
  }

  return (
    <section id="demo" className="bg-grid grain relative scroll-mt-20 overflow-hidden border-b border-border">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -left-32 size-96 rounded-full bg-primary/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 bottom-0 size-80 rounded-full bg-accent/15 blur-3xl"
      />

      <div className="relative mx-auto grid w-full max-w-6xl gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.04fr_0.96fr] lg:items-center lg:gap-12 lg:px-8">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border border-primary/40 bg-primary/15 font-mono text-[10px] tracking-[0.14em] text-primary uppercase">
              <Sparkles className="size-3" /> One prompt → one cabinet
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px] tracking-[0.14em] uppercase">
              Bring your own key
            </Badge>
          </div>

          <h1 className="mt-6 font-display text-[clamp(3.1rem,9vw,6.6rem)] leading-[0.86] font-semibold tracking-[-0.045em]">
            TYPE IT.
            <br />
            <span className="text-primary">PLAY IT.</span>
            <br />
            <span className="bg-gradient-to-r from-foreground via-foreground/75 to-accent bg-clip-text text-transparent">
              SHARE IT.
            </span>
          </h1>

          <p className="mt-7 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            One line becomes a tiny playable browser game. Connect your own AI key, type a
            ridiculous idea, and get a cabinet you can share in seconds.
          </p>

          <form
            onSubmit={handleSubmit}
            className="mt-8 rounded-2xl border border-border bg-card/90 p-2 shadow-[6px_6px_0_rgba(212,255,63,0.13)] backdrop-blur"
          >
            <div className="rounded-xl border border-border/70 bg-background/80 p-2">
              <div className="flex items-center justify-between gap-2 px-1 pb-1 font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                <label htmlFor={inputId}>One-line prompt</label>
                <span aria-hidden>{prompt.length}/500</span>
              </div>
              <div className="flex items-center gap-2">
                <span aria-hidden className="pl-1 font-mono text-sm text-primary">
                  &gt;
                </span>
                <input
                  id={inputId}
                  value={prompt}
                  maxLength={500}
                  onChange={(event) => setPrompt(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="A cat catches falling samosas in a basket..."
                  className="h-11 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={shuffle}
                  aria-label="Shuffle demo idea"
                  title="Shuffle demo idea"
                  className="size-10 shrink-0"
                >
                  <Dices className="size-4" />
                </Button>
              </div>
              <div className="mt-2 flex flex-col gap-3 border-t border-border/60 px-1 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="pr-1 text-[11px] text-muted-foreground">Try:</span>
                  {DEMO_PRESETS.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => choosePreset(index)}
                      aria-pressed={index === presetIndex}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                        index === presetIndex
                          ? "border-primary/60 bg-primary/15 text-primary"
                          : "border-border bg-secondary/60 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                      )}
                    >
                      {item.chip}
                    </button>
                  ))}
                </div>
                <Button asChild className="h-10 w-full shrink-0 sm:w-auto">
                  <Link href={registerHref}>
                    Create this game <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </div>
            </div>
          </form>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" /> Email, Google or GitHub login
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-accent" /> Encrypted per-user keys
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-[#7c5cff]" /> Daily challenge + gallery
            </span>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            The cabinet previews a sample prompt. Your own prompt runs in the studio with your
            key.{" "}
            <Link href="/login" className="text-primary underline-offset-4 hover:underline">
              Already have an account? Sign in
            </Link>
          </p>
        </div>

        <div className="relative">
          <div className="mb-4 flex items-end justify-between gap-3 px-1">
            <div>
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Live demo cabinet
              </p>
              <p className="mt-1 max-w-[24rem] text-sm text-muted-foreground">{preset.tagline}</p>
            </div>
            <span className="hidden shrink-0 rounded-full border border-border bg-card/70 px-2.5 py-1 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase xl:inline-block">
              chips restyle the demo
            </span>
          </div>
          <DemoCabinet preset={preset} />
        </div>
      </div>

      <div className="relative border-t border-border bg-background/60">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-2 divide-x divide-border/70 px-4 font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase sm:grid-cols-4 sm:px-6 lg:px-8">
          {STATS.map(([number, label, detail]) => (
            <div key={number} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-3 first:pl-0 last:pr-0">
              <span className="text-primary">{number}</span>
              <span className="text-foreground">{label}</span>
              <span>/ {detail}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
