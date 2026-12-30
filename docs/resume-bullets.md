# OneLine Arcade — resume bullets and interview notes

**One-liner:** Type one line, get a tiny playable browser game. OneLine Arcade is a full-stack project built locally at $0 with FastAPI + Next.js 16.5, Better Auth, encrypted BYOK AI connections, server-side usage limits, a fixed Canvas engine for 4 game templates, a social gallery/daily loop, and an eval + E2E test harness.

> Honest scope: the app is complete and verified locally with a deterministic mock provider and Playwright E2E; hosted deployment is Session 18 and is **not done yet**. Do not claim a public live URL or real-user production traffic.

## Resume bullets (short, truthful)

1. **Built a full-stack AI game arcade** (Python 3.15/FastAPI, Next.js 16.5/React 19, PostgreSQL 17, SQLAlchemy 2 async + Alembic, Drizzle) where one prompt becomes a playable mini-game, using a fixed Canvas 2D engine with 4 data-only templates (`catcher`, `runner`, `whack`, `match`) and zero AI-generated code.
2. **Implemented a BYOK AI provider layer** supporting 9 provider presets (OpenAI-compatible family, Gemini native, Anthropic Messages, Command Code routing) with per-user **AES-256-GCM** encrypted keys (per-record nonce + AAD bound to owner/row/provider), write-only masked API (`••••last4`), key validation/redaction, safe provider error mapping and one schema-validation repair retry.
3. **Enforced cost limits on the server, not the browser:** PostgreSQL advisory-lock reservation runs before key decryption/provider calls, atomically checking UTC daily/monthly generation and monthly token limits, recording usage events, firing 80% alerts, hard-stopping at 100%, and exposing a dashboard for limits, alerts and recent generations.
4. **Built the social loop:** public `/g/[slug]` share pages with dynamic `next/og` 1200x630 images and client-side PNG share cards, plays/likes/remix, `/gallery` with URL template/search/sort filters + pagination + leaderboard, and `/daily` UTC themes with one-per-player submissions and slug-based voting.
5. **Hardened and tested the product end-to-end:** Better Auth EdDSA JWT/JWKS boundary with safe redirects, production CSP/security headers, axe-clean accessibility with skip link and focus-trapped modal, **205 web unit/component tests**, **271 API unit + 7 Postgres tests**, and **8 Playwright E2E tests** (desktop full two-player loop + axe + headers/CSP, mobile touch/overflow) in CI.
6. **Built an LLM evaluation harness and compared prompt/model variants:** 32-case dataset across 4 templates + edge/vague/unsafe/injection cases, deterministic offline CI gate, safety/schema/playability metrics, live Gemini comparison with free-tier pacing/retries. On the live dataset, a compact prompt cut tokens **~62%** (105,879 → 40,357) with a small schema drop (28/32 → 27/32), a self-check `strict` prompt raised schema to 30/32, and `gemini-3.1-flash-lite` baseline reached **31/32 schema, 30/31 playable, 32/32 safe** with 0 retries.

## Talking points per bullet

- **Fixed engine / GameSpec:** AI output is untrusted. We validate with a strict Pydantic discriminated union (`extra="forbid"`, bounded ranges/enums/hex colors) and a pure-Python playability simulator, repair once, then render only data in our own Canvas engine. This prevents arbitrary HTML/JS/XSS and keeps games playable across models.
- **BYOK encryption:** Keys are write-only after save; only last 4 characters are stored/displayed. Ciphertext is bound with AAD to `(user_id, connection_id, provider, version)` so copying a database row to another user breaks decryption. The master key lives only in an environment variable, never the DB. Rotating it requires re-encrypting saved connections (users re-save; documented in runbook).
- **Usage hard stop:** Generation routes call `reserve_generation` first; in Postgres it takes `pg_advisory_xact_lock(hashtextextended(user_id, 0))`, inserts a `pending` event and alert rows, and commits. Concurrent requests see the reservation, so limits cannot be bypassed. `finish_generation` finalizes once with actual/cumulative tokens even on failures.
- **Social + share:** Public API shape deliberately excludes `prompt`, `user_id` and internal UUID (`PublicGameResponse`). Daily entries expose slug only, so voting uses `POST /api/daily/{date}/games/by-slug/{slug}/vote`. We found and fixed a privacy leak during the security review: remix now copies the public spec but uses a fresh `"Remix of <title>"` prompt instead of copying the original private prompt.
- **Security/CSP/a11y/E2E:** CSP allows only self/data/blob resources (no `unsafe-eval` in production; `unsafe-inline` remains for Next App Router inline scripts/styles). Playwright collects `securitypolicyviolation` events across the full loop (including WebAudio/canvas and blob PNG share-card download), runs axe serious/critical checks and checks keyboard/touch paths; CI runs a dedicated E2E job with Postgres + mock API provider.
- **Evals:** Offline `MockProvider` gate protects CI deterministically. Live comparison showed prompt tokens dominate cost (~3.3k tokens/case for full JSON schema vs ~1.3k for compact); compact lost a little schema/template accuracy, strict recovered some, model choice mattered too. Free-tier limits caused 429/503s in early probe, so I added retry backoff + request pacing and record retries per report.

## Metrics snapshot

| Item | Value |
|---|---|
| Web unit/component tests | **205 passing** across 15 files (`bun run test` = `bun test src`) |
| Playwright E2E | **8 passing**: desktop full two-player mock loop + public/headers/CSP + axe + mobile 375 touch |
| API tests | **271 unit** + **7 Postgres** (278 total; Postgres tests skipped without `RUN_DB_TESTS=1`) |
| Game templates | 4 (catcher, runner, whack, match), fixed 480x360 Canvas engine + client PNG share card |
| AI providers | 9 presets; OpenAI API key only for now (ChatGPT partner OAuth deferred) |
| Eval dataset | 32 cases (16 core, 2 edge, 4 vague, 5 unsafe, 5 injection) |
| Migrations | Alembic 0001–0005 (`public`) + Drizzle (`auth`) |
| Docs | 7 ADRs + runbook, security notes, learning log, this file |
| Live eval (32 cases, Gemini) | baseline 3.5-flash-lite: 28/32 schema, 28/28 playable, 16/18 template, 32/32 safe, 105,879 tokens, 4 retries · compact: 27/32 schema, 14/18 template, 40,357 tokens · strict: 30/32 schema, 17/18 template, 109,017 tokens · 3.1-flash-lite baseline: 31/32 schema, 30/31 playable, 17/18 template, 103,778 tokens, 0 retries |

## Honest limitations / don't overclaim

- **Not deployed yet** (no public live URL). Deployment is Session 18; the repo is local-first with Docker Compose Postgres + standalone build.
- **CSP still allows `'unsafe-inline'`** for Next.js inline scripts/styles; nonce-based CSP is deferred.
- **No global/IP rate limiting** or CAPTCHA; usage limits are per-user before provider calls. Public social endpoints (like/play) have no IP throttle yet.
- **No email verification/password reset/MFA** configured yet; no automated DB backups/account deletion in local build.
- **Public daily vote state resets after reload** (anonymous public payload by design; click toggles actual server vote).
- **Live eval is a small 32-case portfolio dataset**, single run per configuration on free-tier Gemini, not a broad benchmark. Gates use relaxed live thresholds; offline gate is strict. Live reports honestly fail strict `expectation_rate=1.0` because some schema/playability cases fail.
- **Remix copies the validated public spec, not the original prompt** (fixed in Session 17 during security review). Owners still see their own prompts in their private API/dashboard.
- **OpenAI ChatGPT partner OAuth** is deferred (requires partner approval); OpenAI is supported via API key only.

## Likely interview questions

- **Why fixed GameSpec + Canvas instead of AI-written HTML/JS?** Safety, testability, consistent UX, bounded outputs; AI only returns data validated by Pydantic + simulator.
- **How are user API keys protected?** AES-256-GCM with per-record nonce + AAD; master key env-only; write-only/masked responses; 422 sanitizer; never logged; tests prove raw keys absent.
- **How do usage limits hold under concurrent requests?** Advisory transaction lock per user + pending reservation committed before provider call; one-shot finalization; Postgres test proves concurrency.
- **How does FastAPI trust Next.js auth?** It doesn't trust the browser; it verifies EdDSA JWT via JWKS with issuer/audience/expiry/claims, cached keys refreshed on unknown kid; 503 when JWKS unreachable.
- **What did the live eval show and what would you change?** Numbers above; compact prompt saves ~62% tokens for small accuracy loss; strict helps schema; model choice matters; would expand dataset and test more models/temperatures before choosing production defaults.
- **What broke during hardening?** Satori flex/string rules for OG, axe aria-label on role-less spans, focus trap untestable while async modal loaded, gitleaks flagging literal fake keys in tests (moved to helper), FastAPI vs web `DATABASE_URL` driver mismatch in CI E2E, free-tier 429/503 bursts during live eval (added pacing+retries).
