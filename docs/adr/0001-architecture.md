# ADR-0001: OneLine Arcade — architecture and key decisions

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

OneLine Arcade is Project 3: a prompt-to-playable-browser-game arcade built with Python/FastAPI, Next.js 16.5, Tailwind CSS v4, shadcn/ui and AI. It must run at $0 locally, be easy to deploy and scale later, use **Better Auth** for app login (email/password + Google + GitHub), and let users bring their **own AI API key** (encrypted per user) with **usage limits and alerts**.

The previous StudyShelf plan was dropped in favour of this idea after GitHub/X trending research (`agent-sprite-forge`, generative UI, agent skills, computer-use and personal radars were all trending in late Dec 2026).

## Decisions

1. **Single repo, two apps + evals.** `api/` is the FastAPI service; `web/` (Session 3+) is the Next.js app; `evals/` holds datasets/reports. One repo keeps CI, Docker Compose and docs simple while deploy targets stay separate.
2. **FastAPI + PostgreSQL, light runtime.** `uv`, Pydantic v2, async SQLAlchemy + Alembic, async `httpx` for provider calls. No Redis or worker in the core request path: generation is one synchronous provider call, game execution happens in the browser, daily themes are seeded, and stats use SQL. Postgres-based rate limits keep deployment small; Redis can be added later behind an interface if metrics justify it.
3. **Better Auth owns app authentication.** Better Auth runs in Next.js at `/api/auth/*`, stores auth tables in the Postgres `auth` schema, and issues short-lived JWTs via its JWT plugin. FastAPI verifies those JWTs against Better Auth's `/api/auth/jwks` endpoint and maps `sub` to the local user id. FastAPI never stores passwords or sessions.
4. **Bring your own AI provider key.** Users connect their own providers in Settings → AI Connections. Connections and API keys are encrypted per user in Postgres using AES-256-GCM with a master key from `CONNECTIONS_ENCRYPTION_KEY`; keys are write-only, shown only masked (last 4), never logged or returned after save. OpenAI ChatGPT plan OAuth is deferred until/if OpenAI partner access is approved; for now OpenAI is supported via API key. Claude subscription login is not permitted by Anthropic for third-party apps, so Claude uses an API key/Console.
5. **Provider adapters + strict output validation.** One adapter interface with three families: Gemini native, Anthropic messages, and OpenAI-compatible (OpenAI, OpenRouter, OpenCode, Command Code, Cloudflare Workers AI, NVIDIA NIM, custom base URL). Every model response must pass a strict `GameSpec` Pydantic schema; one repair retry is allowed, then a clean error. A deterministic mock provider is used in local dev, CI and E2E.
6. **Fixed game engine, not generated code.** The AI returns data only: template choice, palette (validated hex), sprite recipe (allowed enums), gameplay numbers, short copy. The Next.js Canvas engine implements four fixed templates (Catch, Runner, Whack, Match); no AI-generated JavaScript, HTML, SVG paths or URLs are rendered. This removes code-execution/XSS risk and guarantees playability via bounded parameters plus a pure-Python simulator.
7. **Usage limits and alerts are server-side.** Every generation records provider, model, token counts (reported or estimated), latency and outcome. Users set limits (tokens per month and generations per day/month). The API blocks calls at the limit and flags alerts at 80%; the dashboard shows usage. No keys are ever included in usage records.
8. **Synchronous generation API.** The browser sends the JWT and provider selection; the backend decrypts the user's key for that request only, calls the provider with a timeout/limited retry, validates the spec, stores the game and returns it. No server-held LLM key exists, so there is nothing to leak or rotate at the platform level.
9. **Awwwards-inspired UI, built with shadcn + Tailwind.** “Retro-future arcade editorial”: ink/cream palette, acid lime/orange accents, Bricolage Grotesque + Space Grotesk + JetBrains Mono, grain/halftone/scanline texture inside the cabinet only, kinetic marquee, bento landing, accessible keyboard/touch play and `prefers-reduced-motion` support. No WebGL/Three.js in the MVP.

## Consequences

- **Positive:** easy local run (FastAPI + Postgres + Next), stateless API can scale horizontally, browser game execution has zero server compute cost, no platform LLM keys, clean auth boundary, strong key-handling story, playable games guaranteed by design, and evals can gate quality.
- **Trade-offs:** synchronous provider calls tie request time to provider latency; two ecosystems (Python + TypeScript) and two migration owners (Alembic for app tables, Better Auth for auth tables); encrypted key custody means documenting key rotation and master-key backup; OpenAI ChatGPT subscription usage is unavailable on the hosted public demo until partner approval; no real-time chat/streaming in v1.
- **Deferred:** ChatGPT partner OAuth, email/SMS usage alert delivery (start with in-app alerts/dashboard and optional hook), Redis queues, WebGL effects, admin moderation console, mobile apps, multi-region infra.
