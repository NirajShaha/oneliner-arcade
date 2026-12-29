import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Gamepad2,
  KeyRound,
  Palette,
  Play,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const PROVIDERS = [
  { name: "OpenAI", detail: "API key" },
  { name: "Anthropic Claude", detail: "API key" },
  { name: "Google Gemini", detail: "API key" },
  { name: "OpenRouter", detail: "API key" },
  { name: "OpenCode", detail: "Inference key" },
  { name: "Command Code", detail: "Provider key" },
  { name: "Cloudflare Workers AI", detail: "Account ID + token" },
  { name: "NVIDIA NIM", detail: "API key" },
  { name: "Custom", detail: "OpenAI-compatible URL" },
];

const STEPS = [
  {
    number: "01",
    icon: KeyRound,
    title: "Connect your AI key",
    body: "Bring your own provider key. It is encrypted per account, masked after save, and used only for your requests.",
  },
  {
    number: "02",
    icon: Sparkles,
    title: "Type one line",
    body: "Describe a tiny game — characters, setting, chaos. The model returns a strict game spec; our fixed engine turns it into a playable cabinet.",
  },
  {
    number: "03",
    icon: Share2,
    title: "Play, share, remix",
    body: "Open the game in your browser, share the link, or enter the daily theme and let the arcade vote.",
  },
];

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "No server AI keys",
    body: "Every generation runs on the key you connected. Nothing to leak at the platform level, and usage limits are enforced before every call.",
  },
  {
    icon: Zap,
    title: "Tiny, fixed engine",
    body: "AI writes data, never code. Four battle-tested Canvas templates keep every game safe, fast and playable on phone or keyboard.",
  },
  {
    icon: Palette,
    title: "Distinct by design",
    body: "Retro-future arcade cabinets, editorial type and a quiet SaaS dashboard behind the curtain. Built with Tailwind v4 and shadcn/ui.",
  },
  {
    icon: Trophy,
    title: "Daily drop",
    body: "One theme, 24 hours. Publish your take, play the competition, vote for the best cabinet of the day.",
  },
];

function DemoCabinet() {
  return (
    <div className="relative mx-auto w-full max-w-md">
      <div className="absolute -inset-4 rounded-[32px] bg-gradient-to-br from-primary/25 via-transparent to-accent/25 blur-2xl" />
      <div className="relative rounded-[28px] border-2 border-foreground/80 bg-[#0d0d13] p-3 shadow-[10px_10px_0_rgba(212,255,63,0.22)]">
        <div className="flex items-center justify-between px-1 pb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
          <span>Cabinet 001</span>
          <span className="text-primary">● demo feed</span>
        </div>
        <div className="bg-grid relative aspect-[4/3] overflow-hidden rounded-xl border border-border bg-[#0a0a10]">
          <div className="scanlines absolute inset-0" />
          <div className="absolute left-5 top-4 font-mono text-[10px] text-primary">SCORE 01240</div>
          <div className="absolute right-5 top-4 font-mono text-[10px] text-accent">LVL 03</div>
          <div className="absolute left-[16%] top-[26%] h-8 w-8 rounded-md bg-primary shadow-[0_0_22px_rgba(212,255,63,0.45)]" />
          <div className="absolute right-[18%] top-[42%] h-6 w-6 rounded-full bg-accent" />
          <div className="absolute left-[44%] top-[58%] h-5 w-5 rotate-12 rounded-sm bg-[#7c5cff]" />
          <div className="absolute bottom-5 left-1/2 h-10 w-16 -translate-x-1/2 rounded-t-xl border-2 border-foreground/70 bg-[#14141c]">
            <div className="mx-auto mt-2 h-2 w-2 rounded-full bg-primary" />
          </div>
          <div className="absolute bottom-3 right-3 rounded-full border border-primary/40 bg-background/80 px-2 py-1 font-mono text-[9px] uppercase tracking-widest text-primary">
            coming soon
          </div>
        </div>
        <div className="flex items-center justify-between px-1 pt-3">
          <div className="flex gap-1.5">
            <span className="flex h-7 w-9 items-center justify-center rounded-lg border border-border bg-secondary font-mono text-xs">
              ←
            </span>
            <span className="flex h-7 w-9 items-center justify-center rounded-lg border border-border bg-secondary font-mono text-xs">
              →
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            one prompt · zero code
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-primary/50 bg-primary/15 text-primary">
            <Play className="size-3 fill-current" />
          </span>
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="flex flex-1 flex-col">
      {/* marquee strip */}
      <div className="overflow-hidden border-b border-border bg-primary py-2 text-primary-foreground">
        <div className="marquee-track gap-8 font-mono text-[11px] font-semibold uppercase tracking-[0.24em]">
          {Array.from({ length: 8 }).map((_, i) => (
            <span key={i} className="flex items-center gap-8">
              Type it <span aria-hidden>✦</span> Play it <span aria-hidden>✦</span> Share it{" "}
              <span aria-hidden>✦</span> Bring your own key <span aria-hidden>✦</span>
            </span>
          ))}
        </div>
      </div>

      {/* hero */}
      <section className="bg-grid grain relative overflow-hidden border-b border-border">
        <div className="pointer-events-none absolute -left-40 top-0 h-96 w-96 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-accent/15 blur-3xl" />
        <div className="relative mx-auto grid w-full max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:px-8">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="border border-primary/40 bg-primary/15 font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
                Project 03 · Live beta
              </Badge>
              <Badge variant="outline" className="font-mono text-[10px] uppercase tracking-[0.16em]">
                Bring your own key
              </Badge>
            </div>
            <h1 className="mt-6 font-display text-[clamp(3.2rem,9vw,6.8rem)] font-semibold leading-[0.86] tracking-[-0.045em]">
              TYPE IT.
              <br />
              <span className="text-primary">PLAY IT.</span>
              <br />
              <span className="bg-gradient-to-r from-foreground via-foreground/70 to-accent bg-clip-text text-transparent">
                SHARE IT.
              </span>
            </h1>
            <p className="mt-7 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              One line becomes a tiny playable browser game. Connect your own AI key, type a
              ridiculous idea, and get a cabinet you can share in seconds.
            </p>

            <div className="mt-8 rounded-2xl border border-border bg-card/90 p-2 shadow-[6px_6px_0_rgba(212,255,63,0.13)] backdrop-blur">
              <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/80 px-3">
                <span className="font-mono text-sm text-primary" aria-hidden>
                  &gt;
                </span>
                <input
                  aria-label="Game idea preview"
                  readOnly
                  value="Auto-rickshaw dodges Delhi traffic at rush hour..."
                  className="h-12 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
                <Button asChild className="h-9 shrink-0">
                  <Link href="/register">
                    Create account <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Email, Google or GitHub
                login
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Encrypted per-user keys
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[#7c5cff]" /> Daily challenge + gallery
              </span>
            </div>
          </div>

          <DemoCabinet />
        </div>

        <div className="relative border-t border-border bg-background/60">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-2 divide-x divide-border/70 px-4 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground sm:grid-cols-4 sm:px-6 lg:px-8">
            {[
              ["01", "Prompt", "one line"],
              ["02", "Engine", "fixed canvas"],
              ["03", "Providers", "bring your own"],
              ["04", "Server AI cost", "$0 keys"],
            ].map(([n, label, detail]) => (
              <div key={n} className="flex items-center gap-3 px-3 py-3 first:pl-0 last:pr-0">
                <span className="text-primary">{n}</span>
                <span className="text-foreground">{label}</span>
                <span className="hidden sm:inline">/ {detail}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* how it works */}
      <section id="how-it-works" className="scroll-mt-20 border-b border-border py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-primary">
                How it works
              </p>
              <h2 className="mt-3 max-w-2xl font-display text-4xl font-semibold leading-[0.95] tracking-tight sm:text-5xl">
                From shower thought to playable cabinet in one prompt.
              </h2>
            </div>
            <p className="max-w-xs text-sm text-muted-foreground">
              No game-engine download. No server-owned model bill. No generated JavaScript.
            </p>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {STEPS.map((step) => (
              <Card key={step.number} className="group relative overflow-hidden border-border bg-card/70 transition hover:-translate-y-0.5 hover:border-primary/50">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-primary">{step.number}</span>
                    <step.icon className="size-5 text-muted-foreground transition group-hover:text-primary" />
                  </div>
                  <CardTitle className="mt-4 font-display text-2xl font-semibold">
                    {step.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm leading-relaxed text-muted-foreground">
                  {step.body}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* providers */}
      <section id="providers" className="scroll-mt-20 border-b border-border bg-card/30 py-20">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:px-8">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-accent">
              BYOK · Bring your own key
            </p>
            <h2 className="mt-3 font-display text-4xl font-semibold leading-[0.95] tracking-tight sm:text-5xl">
              Your model.
              <br />
              Your subscription.
              <br />
              Your invoice.
            </h2>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-muted-foreground">
              Connect any supported provider once. Keys are encrypted per account with AES-256-GCM,
              masked after save and never logged. Set token or generation limits and get alerts
              before you hit the ceiling.
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              <Badge variant="outline" className="font-mono text-[10px] uppercase tracking-[0.14em]">
                AES-256-GCM at rest
              </Badge>
              <Badge variant="outline" className="font-mono text-[10px] uppercase tracking-[0.14em]">
                Write-only after save
              </Badge>
              <Badge variant="outline" className="font-mono text-[10px] uppercase tracking-[0.14em]">
                Usage limits + alerts
              </Badge>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {PROVIDERS.map((provider) => (
              <div
                key={provider.name}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-4 py-3 transition hover:border-primary/50"
              >
                <span className="text-sm font-medium">{provider.name}</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  {provider.detail}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/10 px-4 py-3 sm:col-span-2">
              <span className="flex items-center gap-2 text-sm font-medium text-primary">
                <KeyRound className="size-4" /> More OpenAI-compatible endpoints
              </span>
              <ArrowUpRight className="size-4 text-primary" />
            </div>
          </div>
        </div>
      </section>

      {/* features + daily */}
      <section className="border-b border-border py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-primary">
            Built for the arcade
          </p>
          <h2 className="mt-3 max-w-2xl font-display text-4xl font-semibold leading-[0.95] tracking-tight sm:text-5xl">
            Small engine. Big play. Honest AI.
          </h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <Card key={feature.title} className="border-border bg-card/60">
                <CardHeader>
                  <feature.icon className="size-5 text-primary" />
                  <CardTitle className="mt-3 font-display text-xl font-semibold">
                    {feature.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm leading-relaxed text-muted-foreground">
                  {feature.body}
                </CardContent>
              </Card>
            ))}
          </div>

          <div
            id="daily"
            className="scroll-mt-24 mt-12 overflow-hidden rounded-3xl border-2 border-primary bg-primary text-primary-foreground"
          >
            <div className="grid gap-6 p-7 sm:p-10 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.22em]">
                  <Trophy className="size-4" /> Daily drop
                </div>
                <h3 className="mt-4 font-display text-4xl font-semibold leading-[0.92] tracking-tight sm:text-5xl">
                  One theme.
                  <br />
                  24 hours.
                  <br />
                  Best cabinet wins.
                </h3>
                <p className="mt-4 max-w-lg text-sm leading-relaxed text-primary-foreground/80">
                  Every day the arcade drops one absurd theme. Build a game from it, play the
                  competition, vote, and take the crown. Daily drops go live with the game engine.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
                <Button asChild size="lg" className="h-12 bg-background px-6 text-foreground hover:bg-background/90">
                  <Link href="/register">
                    Create your account <Gamepad2 className="size-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg" className="h-12 border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">
                  <Link href="/login">
                    Sign in <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
