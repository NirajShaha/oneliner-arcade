import {
  ArrowUpRight,
  Code2,
  Gauge,
  KeyRound,
  LockKeyhole,
  Share2,
  Sparkles,
  Zap,
} from "lucide-react";

import { DailyStrip } from "@/components/landing/daily-strip";
import { HeroLab } from "@/components/landing/hero-lab";
import { Marquee } from "@/components/landing/marquee";
import { Badge } from "@/components/ui/badge";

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
    body: "Bring your own provider key. It is encrypted per account with AES-256-GCM, masked after save, and decrypted in memory only for your request.",
  },
  {
    number: "02",
    icon: Sparkles,
    title: "Type one line",
    body: "Describe a tiny game — characters, setting, chaos. The model returns a strict GameSpec; a fixed Canvas engine turns it into a playable cabinet.",
  },
  {
    number: "03",
    icon: Share2,
    title: "Play, share, remix",
    body: "Play in your browser, share the slug, remix any public cabinet, or enter the daily theme and let the arcade vote.",
  },
];

const TEMPLATES = [
  { code: "C", name: "Catcher", detail: "fall & catch" },
  { code: "R", name: "Runner", detail: "dodge & collect" },
  { code: "W", name: "Whack", detail: "tap targets" },
  { code: "M", name: "Match", detail: "pair cards" },
];

const PROVIDER_POINTS = [
  {
    icon: LockKeyhole,
    title: "Encrypted per account",
    body: "AES-256-GCM with a fresh nonce and context binding, keyed by a server-side master secret.",
  },
  {
    icon: KeyRound,
    title: "Write-only after save",
    body: "Responses only ever return a masked suffix; replace or delete the key whenever you like.",
  },
  {
    icon: Gauge,
    title: "Guardrails before calls",
    body: "80% alert, hard stop at 100%, and a tiny 16-token key test — all enforced on the server.",
  },
];

const MARQUEE_PHRASES = ["Type it", "Play it", "Share it", "Bring your own key"];

export default function HomePage() {
  return (
    <div className="flex flex-1 flex-col">
      {/* top marquee */}
      <div className="border-b border-border bg-primary py-2 text-primary-foreground">
        <Marquee label="OneLine Arcade: type it, play it, share it, bring your own key">
          {MARQUEE_PHRASES.map((phrase) => (
            <span
              key={phrase}
              className="flex shrink-0 items-center gap-8 font-mono text-[11px] font-semibold tracking-[0.24em] uppercase"
            >
              {phrase}
              <span aria-hidden className="text-[13px]">
                ✦
              </span>
            </span>
          ))}
        </Marquee>
      </div>

      {/* hero with interactive prompt + live demo cabinet */}
      <HeroLab />

      {/* how it works */}
      <section id="how-it-works" className="scroll-mt-20 border-b border-border py-16 sm:py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.24em] text-primary uppercase">
                How it works
              </p>
              <h2 className="mt-3 max-w-2xl font-display text-4xl leading-[0.95] font-semibold tracking-tight sm:text-5xl">
                From shower thought to playable cabinet in one prompt.
              </h2>
            </div>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              No engine download. No server-owned model bill. No generated JavaScript.
            </p>
          </div>

          <ol className="mt-10 grid gap-5 md:grid-cols-3">
            {STEPS.map((step) => (
              <li
                key={step.number}
                className="group relative overflow-hidden rounded-2xl border border-border bg-card/70 p-6 transition-colors hover:border-primary/50"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-primary">{step.number}</span>
                  <span className="flex size-9 items-center justify-center rounded-xl border border-border bg-background/60 text-muted-foreground transition-colors group-hover:border-primary/40 group-hover:text-primary">
                    <step.icon className="size-4" />
                  </span>
                </div>
                <h3 className="mt-5 font-display text-2xl font-semibold">{step.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* bento: engine, keys, limits, evals */}
      <section id="bento" className="scroll-mt-20 border-b border-border bg-card/20 py-16 sm:py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] tracking-[0.24em] text-accent uppercase">
                Inside the arcade
              </p>
              <h2 className="mt-3 max-w-2xl font-display text-4xl leading-[0.95] font-semibold tracking-tight sm:text-5xl">
                Small engine. Big play. Serious guardrails.
              </h2>
            </div>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              Every layer is boring on purpose: strict data, fixed rendering, encrypted keys,
              hard stops and a public eval gate.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-12">
            {/* 01 specs not scripts */}
            <article className="relative overflow-hidden rounded-3xl border border-border bg-card/80 p-6 transition-colors hover:border-primary/40 sm:col-span-2 sm:p-7 lg:col-span-7">
              <div
                aria-hidden
                className="pointer-events-none absolute -top-24 -right-16 size-56 rounded-full bg-primary/10 blur-3xl"
              />
              <div className="relative flex items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                    01 / Spec first
                  </p>
                  <h3 className="mt-4 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                    Specs, not scripts.
                  </h3>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <Code2 className="size-5" />
                </span>
              </div>
              <p className="relative mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
                Every answer is validated against a strict GameSpec: bounded numbers, enum
                sprites, six-digit hex colors and short copy. Anything else is rejected or
                repaired once.
              </p>

              <div className="relative mt-6 grid gap-4 md:grid-cols-[1.1fr_0.9fr]">
                <div className="min-w-0">
                  <pre
                    tabIndex={0}
                    className="overflow-x-auto rounded-2xl border border-border/80 bg-[#08080b] p-4 font-mono text-[11px] leading-relaxed text-muted-foreground"
                  >
                    <code>{`{
  "template": "catcher",
  "title": "Samosas in the Sky",
  "fall_speed": 5,
  "good_items": [{ "name": "Samosa", "points": 10 }],
  "bad_items": [{ "name": "Chilli bomb", "damage": 1 }],
  ...
}`}</code>
                  </pre>
                  <p className="mt-2 font-mono text-[10px] tracking-[0.08em] text-muted-foreground/80 uppercase">
                    Excerpt — real specs also carry palette, sprites and copy bounds.
                  </p>
                </div>
                <ul className="grid content-start gap-2">
                  {TEMPLATES.map((template) => (
                    <li
                      key={template.name}
                      className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 px-3 py-2"
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10 font-mono text-[10px] text-primary">
                        {template.code}
                      </span>
                      <span className="text-sm font-medium">{template.name}</span>
                      <span className="ml-auto text-right font-mono text-[10px] tracking-[0.06em] text-muted-foreground uppercase">
                        {template.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </article>

            {/* 02 fixed engine */}
            <article className="relative flex flex-col overflow-hidden rounded-3xl border border-border bg-[#0c0c12] p-6 transition-colors hover:border-accent/50 sm:col-span-2 sm:p-7 lg:col-span-5">
              <div
                aria-hidden
                className="pointer-events-none absolute -right-10 -bottom-12 size-48 rounded-full bg-accent/15 blur-3xl"
              />
              <div className="relative flex items-start justify-between gap-4">
                <p className="font-mono text-[10px] tracking-[0.2em] text-accent uppercase">
                  02 / Fixed engine
                </p>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
                  <Zap className="size-5" />
                </span>
              </div>
              <div className="relative mt-6 flex items-end gap-4">
                <span className="font-display text-7xl leading-none font-semibold text-primary sm:text-8xl">
                  4
                </span>
                <div className="pb-1">
                  <p className="font-display text-2xl leading-tight font-semibold">templates</p>
                  <p className="text-sm text-muted-foreground">one Canvas renderer</p>
                </div>
              </div>
              <h3 className="relative mt-6 font-display text-2xl font-semibold tracking-tight">
                One engine, zero generated code.
              </h3>
              <p className="relative mt-3 text-sm leading-relaxed text-muted-foreground">
                No AI-written JavaScript, no remote scripts, no HTML. The same bounded spec
                plays on phone or keyboard with instant restarts and nothing to download.
              </p>
              <div className="relative mt-auto flex flex-wrap gap-2 pt-6">
                <Badge variant="outline" className="font-mono text-[10px] tracking-[0.1em] uppercase">
                  0 lines AI JS
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px] tracking-[0.1em] uppercase">
                  Keyboard + touch
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px] tracking-[0.1em] uppercase">
                  4 templates
                </Badge>
              </div>
            </article>

            {/* 03 keys */}
            <article className="relative flex flex-col overflow-hidden rounded-3xl border border-border bg-card/75 p-6 transition-colors hover:border-primary/40 sm:p-7 lg:col-span-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                    03 / BYOK
                  </p>
                  <h3 className="mt-4 font-display text-2xl font-semibold tracking-tight">
                    Keys stay yours.
                  </h3>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <LockKeyhole className="size-5" />
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                Your provider key is encrypted per account and masked after save. We never fall
                back to a server-owned model key.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-muted-foreground">
                {[
                  "AES-256-GCM at rest, per-record nonce",
                  "Bound to owner + connection + provider",
                  "Only the last four characters returned",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span aria-hidden className="mt-1 font-mono text-[10px] text-primary">
                      ▸
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </article>

            {/* 04 limits */}
            <article className="relative flex flex-col overflow-hidden rounded-3xl border border-border bg-card/75 p-6 transition-colors hover:border-accent/40 sm:p-7 lg:col-span-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.2em] text-accent uppercase">
                    04 / Guardrails
                  </p>
                  <h3 className="mt-4 font-display text-2xl font-semibold tracking-tight">
                    Limits before spend.
                  </h3>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
                  <Gauge className="size-5" />
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                Set monthly tokens plus daily or monthly generations. Alerts fire at 80%; the
                hard stop blocks the next provider call at 100%.
              </p>
              <div className="mt-5 space-y-3.5" aria-hidden>
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                    <span>80% alert</span>
                    <span className="text-primary">heads up</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary">
                    <div className="h-full w-[80%] rounded-full bg-primary" />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                    <span>100% hard stop</span>
                    <span className="text-accent">blocked</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary">
                    <div className="h-full w-full rounded-full bg-accent" />
                  </div>
                </div>
              </div>
            </article>

            {/* 05 evals */}
            <article className="relative flex flex-col overflow-hidden rounded-3xl border border-border bg-card/75 p-6 transition-colors hover:border-primary/40 sm:p-7 lg:col-span-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                    05 / Evals
                  </p>
                  <h3 className="mt-4 font-display text-2xl font-semibold tracking-tight">
                    Evals keep it honest.
                  </h3>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <Sparkles className="size-5" />
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                A 32-case dataset runs the real prompt, schema, playability and safety checks
                through a deterministic mock gate on every push.
              </p>
              <dl className="mt-5 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-border/70 bg-background/60 px-2.5 py-2.5">
                  <dt className="font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                    Cases
                  </dt>
                  <dd className="mt-1 font-display text-2xl leading-none font-semibold text-primary">
                    32
                  </dd>
                </div>
                <div className="rounded-xl border border-border/70 bg-background/60 px-2.5 py-2.5">
                  <dt className="font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                    Mock gate
                  </dt>
                  <dd className="mt-1 font-display text-2xl leading-none font-semibold text-primary">
                    100%
                  </dd>
                </div>
                <div className="rounded-xl border border-border/70 bg-background/60 px-2.5 py-2.5">
                  <dt className="font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                    Templates
                  </dt>
                  <dd className="mt-1 font-display text-2xl leading-none font-semibold text-primary">
                    18/18
                  </dd>
                </div>
              </dl>
              <a
                href="https://github.com/NirajShaha/oneliner-arcade/blob/main/api/evals/reports/baseline-offline-mock.md"
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] text-primary uppercase underline underline-offset-4"
              >
                Read the baseline report <ArrowUpRight className="size-3.5" />
              </a>
            </article>
          </div>
        </div>
      </section>

      {/* providers strip + BYOK */}
      <section id="providers" className="scroll-mt-20 border-b border-border bg-[#0a0a10] py-16 sm:py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr] lg:items-end">
            <div>
              <p className="font-mono text-[11px] tracking-[0.24em] text-accent uppercase">
                BYOK · Bring your own key
              </p>
              <h2 className="mt-3 font-display text-4xl leading-[0.95] font-semibold tracking-tight sm:text-5xl">
                Your model.
                <br />
                Your subscription.
                <br />
                Your invoice.
              </h2>
            </div>
            <div className="lg:justify-self-end">
              <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
                Connect any supported provider once. Keys are encrypted per account with
                AES-256-GCM, masked after save and never logged. Set token or generation limits
                and get alerts before you hit the ceiling.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Badge variant="outline" className="font-mono text-[10px] tracking-[0.12em] uppercase">
                  9 provider presets
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px] tracking-[0.12em] uppercase">
                  AES-256-GCM at rest
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px] tracking-[0.12em] uppercase">
                  Usage limits + alerts
                </Badge>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 border-y border-border/70 bg-background/60 py-4">
          <Marquee label="Supported AI providers" reverse slow>
            {PROVIDERS.map((provider, index) => (
              <span
                key={provider.name}
                className="flex shrink-0 items-center gap-3 rounded-full border border-border bg-card/80 px-4 py-2"
              >
                <span className="font-mono text-[10px] text-primary">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="text-sm font-medium">{provider.name}</span>
                <span className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                  {provider.detail}
                </span>
              </span>
            ))}
          </Marquee>
        </div>

        <div className="mx-auto mt-8 grid w-full max-w-6xl gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:px-8">
          {PROVIDER_POINTS.map((point) => (
            <div key={point.title} className="rounded-2xl border border-border bg-card/60 p-5">
              <point.icon className="size-5 text-primary" />
              <h3 className="mt-4 font-display text-xl font-semibold">{point.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{point.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* live daily drop */}
      <DailyStrip />
    </div>
  );
}
