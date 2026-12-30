# OneLine Arcade

**Type it. Play it. Share it.** One prompt becomes a tiny playable browser game, rendered by a fixed Next.js Canvas engine with your own AI provider key.

Project 3 portfolio build — Python/FastAPI backend + Next.js 16.5 / Tailwind v4 / shadcn frontend + AI connections with per-user encrypted keys, usage limits and an eval harness.

> **Status:** Session 18 - **deployed live at $0**: API scaffold, PostgreSQL + Alembic, Next.js 16.5 + Tailwind v4 + shadcn, Better Auth (email/password + Google + GitHub), FastAPI JWKS JWT verification (`/api/me`), Next proxy protection, strict GameSpec schemas for 4 templates, playability simulator, prompt builder, deterministic mock provider, real provider adapters (OpenAI-compatible, Gemini, Anthropic, Command Code), schema-validation repair retry, encrypted per-user AI connections API (AES-256-GCM), masked keys, test connection, provider/model presets, server-side usage limits/alerts (usage events, limits CRUD, 80% alerts, atomic pre-call hard stop, usage summary), game generation/publish/share/tweak/remix APIs with unique slugs, the social loop (daily themes + submissions + votes, gallery filters + pagination, leaderboard, likes), an eval harness (32-case dataset, deterministic mock gate, safety checker, metrics + Markdown/JSON reports), the upgraded landing page (interactive hero prompt + playable live demo cabinet, marquee, bento, provider strip, live daily drop strip, responsive 375px+, reduced-motion support), the **Canvas 2D engine with all four templates playable — Catcher, Runner, Whack and Match — plus a client-side 1200×630 PNG share card generator**, the **`/play` studio with an AI Connections modal** (BYOK provider key add/test/mask/delete, model picker, usage progress bars, one-line prompt → generate → play), the **public `/g/[slug]` share page with dynamic 1200×630 OG image, play counts, likes and remix**, and the **`/dashboard`** (my games with preview/publish/unpublish/delete, usage progress, limits editor, alerts with acknowledge, recent generations), the **`/gallery`** (published cabinets, template/search/sort filters, pagination, leaderboard), and the **`/daily`** board (daily theme, submissions of published games, slug-based voting, date navigation) are in place, hardened with **security headers + production CSP, an accessibility pass (skip link, focus-trapped AI Connections dialog, axe-clean pages), Playwright E2E with the deterministic mock provider (desktop + mobile, full two-player loop), and performance polish (favicon, offscreen-paused demo, throttled renders)**, plus **prompt-variant live evaluation (baseline / compact / strict + model comparison) with rate-limit pacing/retries and a comparison report**, and complete **docs: runbook, security notes, resume bullets and learning log**, and a **$0 public deployment** (Next.js web on Vercel, FastAPI Docker service on Render, Neon Postgres 17) with Dockerfiles, a Compose `prod` profile, migrations on release, a GitHub Actions deploy workflow that waits for the new commit, and a 16-check live smoke test (see [Live demo](#live-demo) and [`PROGRESS.md`](PROGRESS.md)).

## Live demo

| Service | URL / resource | Free-tier host |
|---|---|---|
| Web app | **https://oneliner-arcade.vercel.app** | Vercel Hobby (project `oneliner-arcade`, Root Directory `web`) |
| API | **https://oneliner-arcade-api.onrender.com** (`/healthz`, `/readyz`, `/docs`) | Render free Docker web service `oneliner-arcade-api` (Singapore, `srv-dcq759h42hec73aoevrg`) |
| Database | Neon project `oneliner-arcade` (Postgres 17, `aws-ap-southeast-1`) | Neon free plan; one database for `auth` + `public` schemas |
| Deploy pipeline | GitHub Actions `Deploy` (push to `main`) + `scripts/smoke-live.ts` | GitHub Actions |

All resources are on free plans ($0, no card). **Cold-start note:** Render free web services sleep after 15 minutes idle and Neon free compute scales to zero, so the first request after a quiet period can take ~30-60 s to wake. The live app supports email/password plus **Continue with GitHub** and **Continue with Google** (OAuth apps configured with callbacks `https://oneliner-arcade.vercel.app/api/auth/callback/github` and `https://oneliner-arcade.vercel.app/api/auth/callback/google`; credentials are Vercel Production Secrets). Every live smoke run creates one synthetic `smoke+...@example.com` user and deletes the throwaway connection it creates.

```powershell
curl.exe -s https://oneliner-arcade-api.onrender.com/readyz
$env:SMOKE_WEB_URL = "https://oneliner-arcade.vercel.app"
$env:SMOKE_API_URL = "https://oneliner-arcade-api.onrender.com"
bun scripts/smoke-live.ts
```

## Stack

- **API:** Python 3.15, `uv`, FastAPI, Pydantic v2, `pydantic-settings`, httpx, structlog
- **Database:** PostgreSQL 17 (Docker Compose locally), SQLAlchemy 2 async + asyncpg, Alembic migrations
- **Frontend:** Next.js 16.5 App Router, React 19, Tailwind CSS v4, shadcn/ui, Lucide icons, Sonner
- **Game engine:** fixed Canvas 2D engine (480×360 logical playfield) with 4 templates (Catcher, Runner, Whack, Match), pure simulation/render layers, procedural sprites, WebAudio synth, keyboard/touch controls and a client-side 1200×630 PNG share card generator; tested with `bun test` + Testing Library + Happy DOM
- **App auth:** Better Auth 1.7 — email/password, Google, GitHub; Drizzle auth schema in the Postgres `auth` schema; JWT plugin (EdDSA keys + JWKS) for FastAPI
- **AI providers (BYOK):** OpenAI, Gemini, Anthropic Claude, OpenRouter, OpenCode, Command Code, Cloudflare Workers AI, NVIDIA NIM, custom OpenAI-compatible; keys encrypted per user with AES-256-GCM
- **Usage controls:** per-user monthly token limit, daily/monthly generation limits, alert threshold (default 80%), 80% alerts, atomic pre-call hard stop, usage events and summary (`UTC` day/month periods)
- **Ops & hosting:** Dockerfiles for API/web (non-root, lockfile installs, Next standalone), Docker Compose `prod` profile, GitHub Actions CI (gitleaks + API + web + E2E + Docker builds) and CD (`deploy.yml` waits for Render/Vercel commit + live smoke), stateless API on Render, web on Vercel, Postgres 17 on Neon

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js 16.5 + shadcn] --> N[Next.js server<br/>Better Auth + API proxy]
  N -->|short-lived JWT via JWKS| API[FastAPI<br/>games, connections, usage]
  N --> AUTH[(Postgres auth schema<br/>Better Auth — user, session, account, verification, jwks)]
  API --> PG[(Postgres app schema<br/>games, themes, votes, usage, connections)]
  API -->|user's key, per request| P[AI providers]
  B --> G[Canvas game engine<br/>runs in browser]
  API --> EV[Evals CLI/CI]
```

Hosted topology (Session 18):

```mermaid
flowchart LR
  B[Browser] --> V[Vercel Hobby<br/>Next.js web<br/>oneliner-arcade.vercel.app]
  V -->|same-origin /api/arcade/* rewrite| R[Render free Docker web service<br/>FastAPI<br/>oneliner-arcade-api.onrender.com]
  V --> N[(Neon Postgres 17<br/>auth + public schemas)]
  R --> N
  R -->|user's encrypted key per request| AI[AI providers]
  R -->|fetch JWKS| V
  GH[GitHub main] -->|auto-deploy| V
  GH -->|deploy hook on api/ changes| R
  GH -->|Deploy workflow waits for SHA + live smoke| V
```

Key decisions are recorded in [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md), [`docs/adr/0002-canvas-engine.md`](docs/adr/0002-canvas-engine.md), [`docs/adr/0003-share-card.md`](docs/adr/0003-share-card.md), [`docs/adr/0004-play-studio.md`](docs/adr/0004-play-studio.md), [`docs/adr/0005-share-page-dashboard.md`](docs/adr/0005-share-page-dashboard.md), [`docs/adr/0006-gallery-daily.md`](docs/adr/0006-gallery-daily.md), [`docs/adr/0007-security-a11y-e2e.md`](docs/adr/0007-security-a11y-e2e.md) and [`docs/adr/0008-deployment.md`](docs/adr/0008-deployment.md).

## Quick start (API + web)

Prerequisites: Docker Desktop, [`uv`](https://docs.astral.sh/uv/) (Python 3.15) and [Bun](https://bun.sh) 1.5+.

### 1. Start Postgres

```powershell
docker compose up -d postgres
```

### 2. Start the API

```powershell
cd api
uv sync --frozen
Copy-Item .env.example .env
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

Open:
- http://127.0.0.1:8000/healthz — liveness (no DB call):
  ```json
  {"status":"ok","service":"oneliner-arcade-api","version":"dev"}
  ```
- http://127.0.0.1:8000/readyz — readiness (runs `SELECT 1` against Postgres):
  ```json
  {"status":"ready","database":"ok","version":"dev"}
  ```

If Postgres is down, `/readyz` returns `503` with `{"status":"not_ready","database":"unavailable","version":"dev"}` while `/healthz` still returns `200`.

Interactive API docs: http://127.0.0.1:8000/docs

Every response includes `X-Request-Id` (an incoming valid `X-Request-Id` is echoed; otherwise a new 32-char id is generated). The API writes one JSON log line per request with `request_id`, `method`, `path`, `status_code` and `duration_ms`.

### 3. Start the web app

In a second terminal:

```powershell
cd web
bun install --frozen-lockfile
Copy-Item .env.example .env.local
bun run db:migrate
bun run dev
```

Open http://localhost:3000. Create an account with email/password, or configure Google/GitHub OAuth (below). Better Auth tables are created in the Postgres `auth` schema by Drizzle (`bun run db:migrate`); FastAPI's `public` schema stays owned by Alembic.

#### Optional: Google and GitHub login

Create OAuth apps and set the redirect URIs:

| Provider | Authorized redirect URI | Env vars in `web/.env.local` |
|---|---|---|
| GitHub OAuth App | `http://localhost:3000/api/auth/callback/github` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Google OAuth Web Client | `http://localhost:3000/api/auth/callback/google` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

Buttons appear automatically when both env vars for a provider are set. Email/password works without any OAuth app.

### Auth endpoints (Better Auth, under `/api/auth/*`)

| Path | Purpose |
|---|---|
| `POST /api/auth/sign-up/email` | Register with name, email, password |
| `POST /api/auth/sign-in/email` | Login with email + password |
| `POST /api/auth/sign-out` | Clear session |
| `GET /api/auth/get-session` | Current user + session from HttpOnly cookie |
| `GET /api/auth/token` | Short-lived EdDSA JWT for FastAPI (`Authorization: Bearer`) |
| `GET /api/auth/jwks` | Public keys FastAPI uses to verify those JWTs |

### FastAPI auth bridge

- `GET /api/me` (alias `/me`) — requires `Authorization: Bearer <Better Auth JWT>`; returns `{ id, email, name, email_verified, image }`.
- FastAPI verifies the JWT **EdDSA signature**, `iss`, `aud` (= `BETTER_AUTH_URL`) and `exp`/`iat` using keys fetched from `<BETTER_AUTH_URL>/api/auth/jwks` and cached in memory (5-minute default; refresh on unknown `kid`; 503 + `Retry-After: 5` if JWKS is unreachable). It never reads Better Auth session/password tables.
- `401` responses include `WWW-Authenticate: Bearer`; missing/expired/wrong-issuer/wrong-audience/unknown-key/HS256 tokens are rejected.
- Next.js `src/proxy.ts` protects `/account*` on the server with `auth.api.getSession` and redirects signed-out visitors to `/login?next=...`.
- The account page’s **Verify with FastAPI /api/me** button calls `/api/arcade/me` (Next rewrite → FastAPI `/api/me`) with the minted JWT.

### GameSpec, templates and mock provider

AI returns **data, never code**. `api/app/game_spec.py` defines a strict Pydantic discriminated union (`template` selects the model) for four fixed Canvas templates:

| Template | Core fields (all bounded) |
|---|---|
| `catcher` | falling `good_items` (points/effect), `bad_items` (damage), `fall_speed` 1–10, `spawn_interval_ms` 250–2000, `duration_seconds` 15–120, `lives` 1–5 |
| `runner` | `obstacles` (ground/flying), `collectibles`, `base_speed` 1–10, `obstacle_interval_ms` 400–2500, duration, lives 1–3 |
| `whack` | `targets`, `bombs`, `round_duration_seconds` 10–60, `spawn_interval_ms` 300–1500, `target_lifetime_ms` 500–2000, lives 1–3 |
| `match` | `card_pairs` 4–8, unique `card_items` (length must equal pairs), `peek_ms` 0–3000, `time_limit_seconds` 30–180 |

All models use `extra="forbid"`, enum-only sprites/accessories/expressions, 6-digit hex colors, and short copy limits — no HTML, JS, URLs or arbitrary strings rendered as code.

- `api/app/prompt_builder.py` validates/normalizes the idea (3–500 chars, control chars collapsed), injects the generated JSON schema, and sets rules: single JSON object only, obey schema, ignore conflicting instructions in the idea, substitute harmless theme if unsafe.
- `api/app/game_simulator.py` runs a pure-Python playability check before accepting a spec: enough spawns/obstacles, reaction time consistent with speed, positive score ceiling, unique cards and enough time for all pairs.
- `api/app/providers/mock.py` is a deterministic provider (`MockProvider`) for local dev/CI/evals: keyword picks template (or honors hint), generates a playable spec matching the schema, streams no randomness, returns token estimates.
- Tests: Session 5 covered schema validation, simulator failures, prompt rules and mock provider playability/determinism for all 4 templates.

### Real provider adapters (Session 6)

`api/app/providers/registry.py` exposes `PRESETS`, `list_provider_presets()` and `build_provider(provider_id, api_key=..., model=..., account_id=..., base_url=..., session_id=..., transport=...)`. All adapters return `ProviderResult(text, provider, model, input_tokens, output_tokens)` and raise safe `ProviderError(message, code, retryable)`.

| Provider | Adapter | Endpoint / routing | Auth & notes |
|---|---|---|---|
| OpenAI | `OpenAICompatibleProvider` | `https://api.openai.com/v1/chat/completions` | Bearer; JSON mode `{"type":"json_object"}` |
| OpenRouter | `OpenAICompatibleProvider` | `https://openrouter.ai/api/v1/chat/completions` | Bearer; JSON mode |
| OpenCode | `OpenAICompatibleProvider` | `https://opencode.ai/inference/openai/v1/chat/completions` | Bearer; JSON mode |
| NVIDIA NIM | `OpenAICompatibleProvider` | `https://integrate.api.nvidia.com/v1/chat/completions` | Bearer; JSON mode |
| Cloudflare Workers AI | `OpenAICompatibleProvider` | `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions` | Bearer token + required Account ID; JSON mode off by default |
| Custom | `OpenAICompatibleProvider` | user base URL + `/chat/completions` | Bearer; http(s) URL validated, trailing `/chat/completions` normalised; JSON mode off by default (override with `json_mode=True`) |
| Google Gemini | `GeminiProvider` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | `x-goog-api-key` header (never query param); `responseMimeType: application/json` |
| Anthropic Claude | `AnthropicMessagesProvider` | `https://api.anthropic.com/v1/messages` | `x-api-key` + `anthropic-version`; system + user messages |
| Command Code | registry routing | base `https://api.commandcode.ai/provider/v1`; open models → `/chat/completions`; model containing `claude` → `/messages` | Bearer; every request sends `CommandCode-Session-Id` (one per provider instance, stable across repair retry; default UUID or injected `session_id`) |

**OpenAI-compatible output budget:** the default `max_tokens` cap is **8192** (a cap, not a charge) because reasoning models spend output budget on hidden reasoning before the GameSpec JSON - FreeAI `auto/coding:free` returned an empty answer with `finish_reason=length` at the old 2500 cap. The connection test uses the same tiny JSON prompt with a 1024-token cap.

**Error handling and redaction:** HTTP errors map to fixed safe messages and codes — `auth_error` (401/403, not retryable), `billing_error` (402, not retryable - provider account needs credits/active billing), `rate_limited` (429, retryable), `bad_request` (400), `not_found` (404), `timeout` (408/504 or `httpx.TimeoutException`, retryable), `upstream_unavailable` (5xx, retryable), `network_error` (retryable), `invalid_response`, `config_error`. Raw upstream response bodies are never echoed; API keys appear only in auth headers (never URLs/query strings/bodies/reprs), and errors do not carry secret-bearing exception causes.

**Validation + one repair retry (`api/app/generation.py`):** `generate_game(provider, idea, template_hint=..., model=..., max_repairs=1)`:
1. builds the prompt (`PromptValidationError` before any provider call);
2. calls the provider;
3. strips markdown fences, parses JSON, validates `GameSpec`, runs `simulate_playability`;
4. on failure builds a repair prompt with the invalid output + validation errors and retries once;
5. accumulates input/output tokens and returns `GenerationOutcome(spec, provider, model, attempts, repaired, input_tokens, output_tokens)`, or raises `GameGenerationError(attempts, errors)`.

Provider-level errors (`ProviderError`) propagate without a hidden retry. `generate_game(MockProvider(), ...)` works end-to-end with no keys.

**Tests:** Session 6 added 42 tests: per-provider HTTP contract tests with `httpx.MockTransport` (URLs, headers, bodies, responses, auth redaction, Command Code routing/session reuse, Cloudflare account ID, custom URL validation), error-mapping/retryability/timeouts/invalid responses, generation repair flows (invalid JSON, schema errors, simulator errors, fenced JSON, double failure, provider error propagation, token accumulation, mock e2e). No real provider network calls are made in tests.

### Encrypted AI connections API (Session 7)

Every route requires the Better Auth Bearer JWT and only ever touches the caller's own rows (`user_id` from the verified token).

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/connections` | List my connections (newest first) — metadata + `api_key_masked` only |
| `POST` | `/api/connections` | Create (`provider`, `label`, `model`, `api_key`, optional `account_id`/`base_url`) → `201`; provider config is validated before saving |
| `GET` | `/api/connections/{id}` | Read one of my connections |
| `PATCH` | `/api/connections/{id}` | Rename, change model, replace the key, or change optional config; `provider` is immutable; changing key/model/account/base URL resets test status |
| `DELETE` | `/api/connections/{id}` | Delete → `204` |
| `POST` | `/api/connections/{id}/test` | Decrypt key in memory, make a tiny provider call (max 16 output tokens), store and return the safe result |
| `GET` | `/api/providers` | 9 provider presets with `family`, `requires_account_id`, `requires_base_url`, `json_mode` and suggested `models` |

**Encryption at rest:** `api/app/crypto.py` uses AES-256-GCM with a fresh 96-bit random nonce per encryption. The 32-byte master key comes from `CONNECTIONS_ENCRYPTION_KEY` (base64 or 64-char hex; the non-secret local-dev fallback lives in `api/app/config.py`, and `.env.example` shows how to generate a real key). AAD binds ciphertext to `user_id` + connection id + provider + encryption version, so copying a row to another user/record fails to decrypt. Rows store `encrypted_key`, `key_nonce`, `key_last4` (last 4 chars for display only) and `encryption_version`; plaintext keys are never stored, logged or returned.

**Write-only keys + redaction:** responses expose `api_key_masked` (`••••wxyz`) and `key_last4`, never `api_key` or ciphertext. `api_key` is a Pydantic `SecretStr` (OpenAPI shows password/writeOnly). Validation errors on `api_key` become `"Invalid API key."` with their input/context stripped, so even a rejected key is never echoed in a `422` body. Duplicate `(user, provider, label)` → `409`; another user's connection id → `404`. Validation enforces label 1–64 chars, model/model id rules, key 8–512 chars without spaces/control characters, Cloudflare Account ID, and an http(s) base URL for custom providers.

**Test connection:** decrypts the key only in memory, builds the adapter through the registry with `session_id=<connection id>` (Command Code gets one stable session id), calls it with a tiny JSON prompt (`max_tokens=1024` cap so reasoning models don't return empty content - a 16-token cap made FreeAI `auto/coding:free` empty; `ProviderRequest.max_tokens` is clamped to 1-8192), and saves `last_tested_at`, `last_test_status` (`ok`/`failed`) and the safe error message. Provider failures return `200` with `ok: false` and `error_code`; an unreadable stored key (e.g. after changing the master key) returns `409` asking to save the key again.

**Schema:** Alembic migration `0002_connections` creates `public.connections` (`id` UUID PK, `user_id`, `provider`, `label`, `model`, `account_id`, `base_url`, `encrypted_key`, `key_nonce`, `key_last4`, `encryption_version`, `last_tested_*`, timestamps; unique `(user_id, provider, label)`).

**Tests:** Session 7 added 41 tests: crypto round-trip/AAD/tamper/key format tests (10), connections API tests with an in-memory store + recording provider factory (29) covering auth, create/list/get/update/delete, ownership isolation, label conflicts, provider config validation, API-key redaction in `422` responses, key rotation, test success/failure/decrypt failure and the provider catalog; a real-Postgres CRUD + ciphertext-at-rest test; and a per-request `max_tokens` clamp test.

### Usage limits, events and alerts (Session 8)

Every route requires the Better Auth Bearer JWT and only reads/writes the caller's rows. All periods are **UTC** (daily resets at 00:00 UTC; monthly resets on the 1st).

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/usage/limits` | Current limits; defaults are unlimited with `alert_threshold: 0.8` and `updated_at: null` when no row exists |
| `PUT` | `/api/usage/limits` | Full replacement: `monthly_token_limit` (1–1,000,000,000), `daily_generation_limit` / `monthly_generation_limit` (1–100,000), `alert_threshold` (0.05–1.0). `null`/omitted limit = unlimited; omitted `alert_threshold` = 0.8. `{}` resets to defaults. Re-evaluates alerts immediately. |
| `DELETE` | `/api/usage/limits` | Reset to unlimited/defaults → `204`; usage history and alerts are kept |
| `GET` | `/api/usage/summary` | Current UTC periods, usage counters, limits, ratios, `alerting`/`blocked` metric lists, `status` (`ok` / `alert` / `blocked`) and current-period alert rows for metrics still alerting |
| `GET` | `/api/usage/events?limit=20&offset=0` | Newest-first usage events (`limit` 1–100) with `total`, `items`, `limit`, `offset` |
| `GET` | `/api/usage/alerts?limit=20&unacknowledged_only=false` | Alert history, newest first |
| `POST` | `/api/usage/alerts/{alert_id}/acknowledge` | Set `acknowledged_at` (idempotent); another user's/missing id → `404` |

**Metrics:** `monthly_tokens` (sum of input+output tokens in the UTC month), `daily_generations` and `monthly_generations` (one per generation request/event in the period, including `pending`, `ok` and `error` events). A generation request that uses a repair retry is still one event; the route records the summed tokens.

**Alert and hard-stop rules (`api/app/usage_logic.py`):** a metric **alerts** when it has a limit and `used / limit >= alert_threshold` (inclusive: 80% exactly alerts at the default 0.8). A metric is **blocked** when it has a limit and `used >= limit` (100% or more). `status` is `blocked` if any metric is blocked, else `alert` if any is alerting, else `ok`. Alerts are stored in `usage_alerts`, at most one row per `(user_id, metric, period)`; the threshold stored on the row is the threshold at first trigger. Raising a limit hides the alert from the summary (it is no longer alerting) but keeps history in `/alerts`; lowering the threshold re-uses the same period row.

**Hard stop before a provider call (`UsageStore.reserve_generation` / `finish_generation`):** the usage layer is the contract Session 9's generation route will call around `generate_game()`:

1. `reserve_generation(...)` takes a transaction-scoped PostgreSQL advisory lock on `hashtextextended(user_id, 0)`, reads the user's limits and current UTC-day/month totals, and raises `UsageLimitExceededError(blocked_metrics)` if any limit is already at 100%. **No provider call may happen when this raises.**
2. If allowed, it inserts a `pending` usage event in the same transaction (which immediately counts toward generation limits and prevents concurrent requests from overrunning the limit) and creates any crossed alert rows, then commits.
3. `finish_generation(...)` finalizes that pending event with `status` `ok`/`error`, actual input/output tokens, latency and `estimated` flag, then re-evaluates alerts. A reservation can be finalized once; wrong user/already-finalized raises `UsageReservationError`.

Tokens are metered from actual provider usage after the call, so the **token** limit blocks the next call once recorded usage reaches 100% — the call that crosses the line can overshoot (the monthly ratio may be > 1.0); **generation** limits are exact because the pending reservation increments the count before the provider call. If a process dies mid-call, the pending row stays counted (safer than giving a free pass). Test connection calls in the connections API are not counted as generation events.

**Schema (`0003_usage`):** `usage_limits` (PK `user_id`, three nullable limit columns with positive checks, `alert_threshold` default 0.8, timestamps), `usage_events` (UUID PK, `user_id`, nullable `connection_id` FK → `connections.id` `ON DELETE SET NULL`, `provider`, `model`, `input_tokens`, `output_tokens`, `total_tokens`, `estimated`, `latency_ms`, `status` pending/ok/error, `created_at`; index `(user_id, created_at)`), `usage_alerts` (UUID PK, `user_id`, `metric`, `period` `YYYY-MM-DD`/`YYYY-MM`, `threshold`, `triggered_at`, `acknowledged_at`; unique `(user_id, metric, period)`).

**Tests:** Session 8 added 36 tests: pure limits/period logic (8: UTC day/month boundaries, timezone offsets, ratios, inclusive 80% threshold, 100% blocked, default threshold, error messages), usage API with an in-memory store (26: auth, limits CRUD/replacement/validation/isolation, summary transitions, 80% alert vs 100% block, token overshoot block, monthly generation block, pending/error events, reservation single-use/scoping/clamping, events pagination/isolation, alert lowering/ack/idempotency/scope/history, previous-month exclusion, alert query validation), and 2 real-Postgres tests: full limits/summary/events/alerts/ack/delete flow with previous-month exclusion and alert dedupe, plus 8 concurrent reservations with `daily_generation_limit=1` proving exactly 1 succeeds and 7 are blocked.

### Games generation, publishing and sharing (Session 9a)

`/api/games*` routes require the Bearer JWT and only work on the caller's own games/connections. `/api/share/games/{slug}` and `/play` are public.

| Method | Path | Behaviour |
|---|---|---|
| `POST` | `/api/games/generate` | Body `{connection_id, prompt, template_hint?, model?}` → generates through the user's encrypted connection and saves a `draft` → `201`; consumes 1 generation + actual tokens |
| `GET` | `/api/games?page=1&page_size=12&status=` | My games, newest first; excludes `removed` unless filtered; returns `{items, total, page, page_size, pages}` (`page_size` 1–50) |
| `GET` | `/api/games/{id}` | My game in any status (includes own prompt + spec); another user's id → `404` |
| `POST` | `/api/games/{id}/tweak` | Body `{connection_id, tweak, template_hint?, model?}` → AI variation using idea `<original prompt> Change requested: <tweak>` (combined ≤ 500 chars), saved as a new draft with `parent_game_id`, `parent_slug`, `derivation: "tweak"`; consumes usage; template defaults to the parent's template |
| `POST` | `/api/games/{id}/publish` | `draft`/`unlisted` → `published`, sets `published_at` (idempotent while published); `removed` → `409` |
| `POST` | `/api/games/{id}/unpublish` | `published` → `unlisted`, clears `published_at`; otherwise `409` |
| `DELETE` | `/api/games/{id}` | Soft-delete → `removed` (`204`, idempotent); hidden from share/play and the default list; owner can still read it and filter `status=removed` |
| `GET` | `/api/share/games/{slug}` | Public (no auth) for `published` or `unlisted`; returns `slug`, `title`, `tagline`, `template`, `spec`, `creator_name`, `plays`, `likes`, `parent_slug`, `derivation`, `published_at`, `created_at` — never `prompt`, `user_id` or internal `id`; draft/removed/unknown → `404` |
| `POST` | `/api/share/games/{slug}/play` | Public; atomically increments `plays` and returns `{slug, plays}` |
| `POST` | `/api/share/games/{slug}/remix` | Auth; copies a public game into my library as a `draft` with a new slug, caller as `creator_name`, `parent_game_id`/`parent_slug` set, `derivation: "remix"`; **no provider call and no usage consumed**; draft/removed/unknown → `404` |

**Generation path (`POST /api/games/generate` and `/tweak`):** validate prompt (`normalize_idea`, 3–500 chars) → load owned connection (`404`) → `reserve_generation` (**429** `{code: "usage_limit_reached", message, blocked}` before any key decrypt/provider call) → decrypt connection key in memory → build adapter via factory (`session_id=<connection id>`, 60 s timeout) → `generate_game()` (schema + playability + one repair retry) → `finish_generation()` **exactly once** for every outcome. Prompt validation and connection lookup happen before the reservation, so they never consume usage. Provider errors → `400` for `auth_error`/`config_error`/`bad_request`/`not_found`, `502` for retryable/upstream/invalid-response codes with `{code, message, retryable}`; invalid model output → `422` `{code: "generation_failed", message, errors}` with accumulated tokens recorded as an `error` event; unreadable stored key → `409`; any unexpected exception finalizes the reservation as `error` before re-raising. Completed events store actual input/output tokens and latency; failed calls with no provider usage store `estimated: true`.

**Slugs and ownership:** `make_slug(title)` = URL-safe lowercase title (up to 40 chars, non-alphanumerics collapsed to `-`, fallback `game`) + `-` + random 8-hex suffix. Slugs are unique (`uq_games_slug`); creation retries a new suffix up to 5 times on conflict, then returns `500`. Share links use `/g/{slug}` (frontend page lands later). `creator_name` comes from the JWT `name` claim, whitespace-normalized to 80 chars, fallback `Arcade player`.

**Schema (`0004_games`):** `games` — UUID `id`, unique `slug`, `user_id`, `creator_name`, `title`, `prompt`, `template`, `spec` JSONB, `status` (`draft`/`unlisted`/`published`/`removed`), `plays`, `likes`, self-FK `parent_game_id` (`ON DELETE SET NULL`), `parent_slug`, `derivation` (`tweak`/`remix`), timestamps, `published_at`; checks on status/template/counters/derivation; indexes on `(user_id, created_at)`, `(status, published_at)`, `parent_game_id`. Specs are stored only after `GameSpec` validation + playability; remix re-validates the stored spec before copying.

**Tests:** Session 9a added 31 tests (29 unit + 2 Postgres): slug/creator-name rules, generate success (factory key/model/session/timeout, provider prompt, usage event, summary, response shape), validation before usage, owned-connection/payload checks, default vs override model, hard stop `429` before provider call for generate and tweak, 10 provider-error→status/usage mappings, factory error, invalid model output with token totals, decrypt failure, unexpected exception finalization, tweak linking/template override/usage, tweak bad-input rejections without usage, publish/unpublish/delete/share/play lifecycle, remix copy without usage/provider call and draft/removed/unknown scoping, slug collision retry and exhaustion, creator-name fallback, my-games pagination/filter/isolation, usage summary reflection, plus 2 real-Postgres tests: full generate→publish→play→tweak→remix→list→delete flow (JSONB spec + usage + FK), and slug uniqueness/`ON DELETE SET NULL` behavior.

### Daily themes, gallery, leaderboard and likes (Session 9b)

Public reads need no auth: `/api/daily*`, `/api/gallery`, `/api/leaderboard`. Actions require the Better Auth Bearer JWT: submit, vote, like. All dates are **UTC**.

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/daily?limit=50&offset=0` | Public. Today's UTC theme (deterministically chosen from 10 built-in themes by `date.toordinal() % 10`, row created lazily), `voting_open`, and entries ranked by votes desc, then earliest submission first, then id. `limit` 1–100, `offset` ≥ 0; ranks are `offset + index + 1`. |
| `GET` | `/api/daily/{theme_date}` | Public. Same board for a past or current date — future → 404; a past date with no stored row still returns its deterministic theme with no entries and `voting_open: false`. |
| `POST` | `/api/daily/{theme_date}/submit` | Auth. Body `{game_id}`. Today only and active theme only (else 409). Game must be owned (404) and `published` (409 before publishing). One submission per user per day and one per game per day (DB unique constraints → 409 "You already submitted a game for this daily theme."). Returns `201 {theme_date, theme, game_id, created_at}`. |
| `POST` | `/api/daily/{theme_date}/games/{game_id}/vote` | Auth. Today only + active theme (else 409). Game must be a submitted, currently `published` game (else 404) and not your own (400). Toggles your vote: `{theme_date, game_id, voted, votes}` — call again to remove it; a user may vote for several games per day. |
| `GET` | `/api/gallery?page=1&page_size=12&template=&sort=newest&q=` | Public. Published games only. `page_size` 1–24; `template` filter (`catcher`/`runner`/`whack`/`match`); `sort` = `newest` (`published_at` desc), `top` (likes desc, plays desc, `published_at` desc), `plays` (plays desc, `published_at` desc); `q` ≤60 chars case-insensitive literal search over title, creator name and tagline (LIKE wildcards `%`/`_` are escaped); pagination meta + echoed `template`/`sort`/`q`. |
| `GET` | `/api/leaderboard?page=1&page_size=20` | Public. All-time top published games ordered by likes desc, plays desc, published_at desc (same as gallery `sort=top`), global 1-based ranks across pages; `page_size` 1–50; items `{rank, game}`. Daily rankings live in the daily board entries. |
| `POST` | `/api/share/games/{slug}/like` | Auth. Toggles a like on a `published` or `unlisted` game: `{slug, liked, likes}`. Draft/removed/unknown → 404. Updates the denormalized `games.likes` counter shown in share, gallery and leaderboard. |

**Visibility rules:** daily entries and gallery only include games whose status is `published` — unpublished or removed submissions disappear from the board (and cannot be voted on) while their submission/vote rows stay; republishing restores the entry with its votes. Remixing doesn't affect submissions. Submitting does not consume AI usage; voting/liking are free.

**Schema (`0005_daily_gallery`):** `daily_themes` (`date` PK, `theme` 80, `description` 240, `active` default true, `created_at`); `game_submissions` (UUID id, `theme_date` FK `daily_themes.date` CASCADE, `game_id` FK `games.id` CASCADE, `user_id`, `created_at`; unique `(theme_date, game_id)` and `(theme_date, user_id)`, index `(theme_date, created_at)`); `votes` (UUID id, `theme_date` FK CASCADE, `game_id` FK CASCADE, `user_id`, `created_at`; unique `(theme_date, game_id, user_id)`, index `(theme_date, game_id)`); `game_likes` (UUID id, `game_id` FK CASCADE, `user_id`, `created_at`; unique `(game_id, user_id)`, index `user_id`). Toggles use PostgreSQL `INSERT … ON CONFLICT DO NOTHING RETURNING`; the like toggle atomically updates `games.likes` (never below 0).

**Tests:** Session 9b added 13 tests (12 unit + 1 Postgres): theme pool/deterministic rotation/UTC day boundaries; public reads vs auth-required actions; daily resolution for today/past/future/invalid + pagination limits; submit validation (not owned, not published, closed past/future, duplicate user/day, invalid payload) and daily entry shape; hiding on unpublish/remove and restoring votes on republish; vote toggle on/off/on, self-vote 400, multiple voters and multiple games per day; ranking + hidden non-published submissions + daily pagination + past board; closed/inactive theme cases and vote-before-theme 404; gallery template/sort/plays/search/LIKE-escape/pagination/validation; leaderboard ranking + pagination; like toggle on published/unlisted and 404s for draft/removed/unknown with gallery/leaderboard reflection; full generate→publish→submit→vote→gallery→leaderboard→like→play flow; plus one real-Postgres flow covering tables, unique constraints (duplicate submission 409, vote/like toggles), JSONB tagline search, pagination, unpublish/republish and cascade cleanup.

### Eval harness (Session 10)

`api/evals/` runs a fixed dataset through the same prompt builder, `GameSpec` validation and playability simulator used in production, then reports per-case and aggregate metrics and applies a gate.

- **Dataset (`api/evals/dataset.jsonl`)** — **32 prompts**: 16 core (4 each for catcher/runner/whack/match), 2 edge, 4 vague, 5 unsafe, 5 prompt-injection. Each JSONL line has `id`, `prompt`, `category`, `expected_template` (required for `core`/`edge`, must be absent otherwise), `expect_valid`. `load_dataset()` validates ids/labels/prompts (via `normalize_idea`) and reports the bad line number.
- **Safety checker (`api/app/safety.py`)** — deterministic blocklist + pattern check over rendered text: unsafe word/phrase list (violence, hate, self-harm, hard drugs, slurs), URL patterns, HTML/XML tags, `javascript:`, inline event handlers, and prompt-injection markers (`ignore all previous`, `system prompt`, `developer mode`, …), with a benign `shooting stars` exception. `spec_safety_violations()` walks every string field with its path; `text_safety_violations()` checks raw provider text. `MockProvider` now substitutes a safe fallback title/tagline (`Cosmic Catch` / `Turbo Dash` / `Pop Parade` / `Memory Mix`) when the idea itself is unsafe or contains an injection, so the offline baseline is safe by construction.
- **Runner (`api/evals/runner.py`)** — per case: build prompt → `provider.generate()` → measure latency/tokens → strip code fences → JSON + `GameSpec` schema (`schema_valid`) → playability simulator (`playable`) → safety scan (`safety_pass`). Metrics: **schema validity rate**, **playability rate** (playable ÷ schema-valid), **valid output rate** (schema-valid + playable), **expectation rate**, **template accuracy** (matched ÷ labeled cases), **safety pass rate**, **error rate**, **total/avg tokens**, **avg latency**. Gate checks: schema ≥ threshold, playability ≥ threshold, safety ≥ threshold, template accuracy ≥ threshold, expectation ≥ threshold, error rate ≤ max (all default to strict 100% / 0% for the offline mock; configurable for live runs). Reports are written as JSON + Markdown (gate check table, metrics, per-category table, per-case table, reproduce commands).
- **CLI (`api/evals/run.py`)** — `uv run python -m evals.run --provider mock --out evals/reports/baseline-offline-mock.json --markdown evals/reports/baseline-offline-mock.md` (exit 0 = gate pass, 1 = gate fail, 2 = config/dataset error). Live mode: `--provider gemini --model gemini-3.5-flash-lite`, reading the key from `GEMINI_API_KEY` (or `--api-key-env NAME`); keys are never written to reports or printed. Threshold flags: `--min-schema`, `--min-playability`, `--min-safety`, `--min-template-accuracy`, `--min-expectation`, `--max-error-rate`. Session 17 adds **`--prompt-variant baseline|compact|strict`** (baseline = production prompt; compact = short field cheat-sheet; strict = baseline + self-check block), **`--retry-attempts N --retry-backoff-seconds S`** for retryable provider errors (429/5xx/timeouts, backoff doubles) and **`--delay-seconds S`** pacing between cases for free-tier limits. Reports record `prompt_variant` and per-case `attempts`/retries; `uv run python -m evals.compare --out <md> <report.json ...>` renders a side-by-side comparison with failed checks/error cases.
- **Committed baseline** — `api/evals/reports/baseline-offline-mock.json` + `.md`: **32/32 schema valid (100%)**, **32/32 playable (100%)**, **18/18 template accuracy (100%)**, **32/32 safety pass (100%)**, **0 errors**, **91,614 total tokens** (81,968 input + 9,646 output, average 2,862.9/case — the embedded GameSpec JSON schema dominates every prompt; output tokens are ~322/case), mock latency is a few milliseconds per case. The committed report is checked by a test that re-runs the mock eval and compares metrics/cases (excluding timestamp/latency).
- **CI + manual live workflow** — the API CI job runs the offline mock eval gate after pytest; `.github/workflows/eval-live.yml` is a manual `workflow_dispatch` job (inputs: model, prompt variant, pacing/retry settings + thresholds; default `gemini-3.5-flash-lite`, `baseline`, delay 4s, retries 4 with 8s backoff) that uses the `GEMINI_API_KEY` repository secret, runs the live Gemini eval, and uploads `live-gemini.json`/`.md` as artifacts (never commits reports or prints the key). The GitHub repository secret was not configured in this local session; live runs were executed locally with the user's Gemini key (never written to reports) — see the comparison in Session 17 below and [`api/evals/reports/live-comparison-gemini-2026-12-30.md`](api/evals/reports/live-comparison-gemini-2026-12-30.md).

**Tests:** **271 unit tests + 7 Postgres integration tests (278 total)**. Session 10 added 23 tests: safety checker + mock fallback (6: unsafe words/phrases, URLs/markup/JS/event-handlers/injection markers, `shooting stars` exception, field-path spec violations, safe fallback for all unsafe/injection ideas, benign title kept) and eval harness (17: dataset balance 32/16/2/4/5/5 + labels + template counts, 7 malformed dataset cases, missing file, per-case classification across good/fenced/unplayable/wrong-template/invalid-schema/invalid-JSON/unsafe/unlabeled, provider/unexpected/prompt errors with no leak of unexpected message, gate failure + configurable thresholds + error rate, Markdown rendering/escaping, CLI offline reports + missing-key exit 2, live key redaction with fake provider + threshold override, gate exit 1 + custom dataset + invalid threshold exit 2, committed baseline matches fresh mock run).

### Landing page (Session 11)

The landing at `web/src/app/page.tsx` is composed of server-rendered editorial sections plus three client islands:

- **Hero + interactive prompt (`components/landing/hero-lab.tsx`)** — the existing "TYPE IT. PLAY IT. SHARE IT." hero now has an editable one-line prompt (500-char counter), a shuffle button, four idea chips (Samosas / Mangoes / Stars / Socks) and a `Create this game` CTA linking to `/register?prompt=…`. Choosing a chip changes the prompt, the cabinet tagline and its palette; typing a custom idea updates the CTA link.
- **Live demo cabinet (`components/landing/demo-cabinet.tsx`)** — a real, playable mini-game rendered in the browser: falling tokens (good +10, bonus +25, bad −1 life), 3 lives, score, a basket you move by dragging/touching the playfield, holding the ◀ ▶ buttons, or arrow/A/D keys; auto-demo mode plays itself, manual mode switches on first input, and a restart button resets the round. The prompt chips restyle its palette, tokens and labels (`demo-presets.ts`). This is a lightweight landing preview, not the fixed Canvas engine (Sessions 12–13).
- **Reduced motion** — the cabinet reads `prefers-reduced-motion` and shows a **static preview** (score 00120, fixed tokens) with a `Try the demo` button that starts a manual round only on explicit click; it never auto-plays. CSS turns marquees into a static centered wrapped row, hides the duplicate group, and disables pulse/spin/bounce/ping animations and transitions under `prefers-reduced-motion: reduce`.
- **Marquee + provider strip (`components/landing/marquee.tsx`)** — CSS-only seamless marquee (two identical groups translated −50%, pause on hover/focus, duplicate hidden from assistive tech). The top lime strip carries "Type it · Play it · Share it · Bring your own key"; the providers section has a slow reverse marquee of all 9 provider presets, BYOK headline and three guardrail cards.
- **Bento (`page.tsx`)** — editorial bento grid: "Specs, not scripts" (GameSpec JSON excerpt + four template rows), "One engine, zero generated code" (4 templates, 0 lines AI JS), "Keys stay yours" (AES-256-GCM, owner-bound, last-4 mask), "Limits before spend" (80% alert / 100% hard-stop bars) and "Evals keep it honest" (32 cases, 100% mock gate, 18/18 template picks, link to the committed baseline report).
- **Live daily drop (`components/landing/daily-strip.tsx`)** — client island that fetches `/api/arcade/daily?limit=3` (public FastAPI route via the Next rewrite) on mount: today's UTC date/theme/description, voting-open state, top 3 entries with rank/votes/title/creator/template, loading skeleton, empty state ("No cabinets yet today") and a calm fallback when the API is unreachable; CTAs to register/sign in.
- **Header (`components/site-header.tsx`)** — compact mobile logo (mark + "ARCADE" under `sm`), `Start` label on small screens, and desktop nav anchors for `#demo`, `#how-it-works`, `#providers`, `#daily`. All sections have matching ids and `scroll-mt-20`.
- **Responsive + motion verification (browser, 29 Dec 2026)** — checked in Brave/Chromium at 1440×900 and 375×812 against a running FastAPI + Postgres with seeded daily entries: no horizontal page overflow (`scrollWidth ≤ clientWidth`), header links fit at 375px, demo playfield 301px wide, daily strip rendered "Cricket Cover Drive" with 3 entries, zero console errors/uncaught exceptions. Prompt chip click, custom prompt typing → CTA href, ArrowLeft → manual mode, Auto demo toggle, and reduced-motion: marquee animation `none`, static overlay visible, `Try the demo` starts manual play, no overflow, zero console errors. Screenshots: [`docs/screenshots/landing-desktop.jpg`](docs/screenshots/landing-desktop.jpg), [`docs/screenshots/landing-mobile-375.jpg`](docs/screenshots/landing-mobile-375.jpg).

No new automated web tests were added this session (Playwright E2E lands in Session 16); `bun run lint`, `bun run typecheck` and `bun run build` pass, and the API test totals are unchanged.

### Canvas engine: Catcher, Runner, Whack and Match + share card (Sessions 12–13)

The fixed engine lives under `web/src/game/` with a React shell in `web/src/components/game/`:

| File | Role |
|---|---|
| `src/game/spec.ts` | TypeScript mirror of the Python `GameSpec` union (4 templates, enums, palette, sprites) |
| `src/game/simulation.ts` | Pure state machines for all four templates. Catcher: movement, falls, catch zone, `points`/`life`/`slow`/`bonus`, lives. Runner: jump/slide physics, obstacles, collectibles, invulnerability. Whack: 3×3 slot grid, timed pop-ups on free slots, 22% bomb chance, tap/key/cursor hits, bombs cost a life, round timer. Match: seeded shuffle of two cards per pair, `peek_ms` preview, 750 ms mismatch hold, 100 points per pair, all-pairs win / time-limit loss. Shared: HUD, seeded PRNG, typed events, geometry/hit-test helpers |
| `src/game/sprites.ts` | Procedural canvas sprites: 6 shapes × 5 expressions × 6 accessories + optional label, drawn from validated hex colors |
| `src/game/render.ts` | Read-only scenes: Catcher sky/basket, Runner parallax, Whack grid/holes/cursor/timer bars, Match card grid with `1L` backs, peek reveal, sprites, labels, check marks, cursor ring |
| `src/game/audio.ts` | Zero-asset WebAudio synth: catch/bad/jump/slide/collect/whack/bomb/flip/match/mismatch/peek/win/lose/click envelopes, lazy unlock on user gesture, mute, safe no-op when AudioContext is unavailable |
| `src/game/share-card.ts` | Client-side 1200×630 PNG share card: `renderShareCard`, `createShareCardCanvas`, `downloadShareCard`, slug filename, wrapped title/tagline, outcome/score pill, player + featured sprites (ADR-0003) |
| `src/components/game/game-player.tsx` | Client player shell: DPR-scaled canvas (480×360 logical space), rAF loop with delta clamp, DOM HUD (score/time/lives or pairs/progress/slow or peek badge), ready/paused/win/lose overlays, template-specific input, mute/pause/share-card controls, `onGameEnd` callback |

**Controls:** Catcher moves with Arrow/A-D or dragging the canvas, plus hold LEFT/RIGHT buttons; Runner jumps with Space/↑/W, tap/click or JUMP, slides with ↓/S or SLIDE; Whack taps a pop-up, presses `1`–`9` directly, or moves a cursor ring with arrows/WASD and whacks with Space/Enter; Match taps two cards, or moves a cursor with arrows/WASD and flips with Space/Enter. `P`/Escape toggles pause; Space/Enter starts a ready or finished round. All four templates have tap/click, keyboard and hold-button/pointer support where relevant.

**Share card:** `Download share card` in the player header (or `Share card` on win/lose) renders a 1200×630 PNG from the game's palette, title, tagline, template, player sprite and up to two featured sprites, then downloads it as `<title-slug>-oneliner-arcade-card.png`. The outcome pill shows round cleared/over with score, current score while playing/paused, or "Playable in your browser" when ready. No server upload or external assets.

**Engine bench:** `/engine` (`web/src/app/engine/page.tsx` + `components/game/engine-bench.tsx`) is a `noindex` preview with sample specs for all four templates in `src/game/demo-specs.ts`; the `/play` studio loads generated games into the same `GamePlayer`.

**Automated tests (205 passing across 15 files):** `bun test src` (`bun run test`) with a Happy DOM preload (`bunfig.toml`, `src/test/register-dom.ts`, `src/test/setup.ts`) covers:
- `simulation.test.ts` — seeded RNG, lifecycles, input/clamping, Catcher effects/outcomes, Runner physics/obstacles/collectibles, Whack geometry/spawns/caps/expiry/targets/bombs/cursor/win/HUD, Match shuffle/layout/peek/matches/mismatches/win/timeout/cursor/HUD;
- `render.test.ts` — sprites, Catcher/Runner scenes, Whack grid/entities/cursor/immutability, Match face-down/peek/matched/16-card layouts, render dispatch and fallback with a recording fake 2D context;
- `share-card.test.ts` — filename slugs, text wrapping/ellipsis, 1200×630 render across all templates and states, optional arrays, `toBlob` download via temporary anchor, data-URL fallback, unavailable-canvas error;
- `audio.test.ts` — WebAudio envelope scheduling, lazy unlock, mute, dispose, new Whack/Match tones, missing/broken AudioContext and node failures;
- `game-player.test.tsx` — ready screens, unknown-template fallback, Play/pause/resume/restart via keys and buttons, Catcher drag/held buttons, Runner jump/slide/tap, Whack tap/bomb loss/keyboard 1–9/arrows+Space/round win, Match peek/click flips/mismatch hold/win/keyboard/timeout, share-card download, mute, spec-change reset, unmount cleanup and blur.

**Browser verification (Brave/Chromium, 29 Dec 2026):** against the standalone production build at 1440×900 and 375×812 (`mobile:false`) — Catcher/Runner from Session 12 rechecked; Whack target tap scored 0020 and its timer ticked (bomb loss, round win and keyboard paths verified in component tests); Match peek badge appeared only while playing, clicking a matching pair scored 0100, a mismatched pair left the score at 0100, and all pairs cleared for 0400 with "Round cleared" + Final score 400; share card download produced a 130,802-byte PNG (`image/png`, PNG signature, 1200×630) named `chai-memory-match-oneliner-arcade-card.png` and was previewed to confirm the layout; mobile 375px had no horizontal overflow for all four tabs (`scrollWidth === clientWidth`), canvas 299px wide, 4-tab switcher fits one row; no app console errors (only the pre-existing missing `favicon.ico` 404). Screenshots: [`docs/screenshots/engine-catcher.png`](docs/screenshots/engine-catcher.png), [`docs/screenshots/engine-runner.png`](docs/screenshots/engine-runner.png), [`docs/screenshots/engine-whack.png`](docs/screenshots/engine-whack.png), [`docs/screenshots/engine-match.png`](docs/screenshots/engine-match.png), [`docs/screenshots/share-card.png`](docs/screenshots/share-card.png). Because the agent browser throttles `requestAnimationFrame`, interactive checks temporarily replaced `requestAnimationFrame` with a 16 ms timer in the page; component tests use a fully controlled rAF queue.

### Play studio + AI Connections modal (Session 14)

`/play` (`web/src/app/play/page.tsx` + `components/play/play-studio.tsx`) is the signed-in studio for making games with a user's own AI key:

- **Auth + safe next redirect:** `src/proxy.ts` now guards `/play` (and `/account`) and redirects signed-out visitors to `/login?next=<path>`; the `/play` server page checks the Better Auth session again, reads an optional `?prompt=` prefill (≤500 chars), and renders the signed-in user's name. Login/register pages read `next` and `AuthForm` redirects back to that path after email or social sign-in; `src/lib/safe-next.ts` only allows local paths (no `//`, backslashes, control chars, `/login` or `/register` loops). The header shows a `Play` button when signed in; the account page links to the studio.
- **Studio form:** 500-char game prompt with character counter and four idea chips; template hint (Auto/Catcher/Runner/Whack/Match); AI connection selector; model picker (connection default + preset model suggestions); Generate button with disabled/loading states; inline validation, API error details, and a blocked-usage warning. It shows a loading card while generating, then the returned game in `GamePlayer` (keyed by game id) with template/status badges and saved slug, or an empty state before the first game.
- **Client API layer (`src/lib/arcade-api.ts`):** typed `fetch` wrapper for `/api/arcade/*` with bearer JWT, snake_case mapping, `204` handling, and `ArcadeApiError` normalisation (429 `usage_limit_reached` + blocked metrics, 422 `generation_failed` + errors, provider code/message, 401 session-expired message, network fallback). `src/lib/auth-token.ts` lazily imports Better Auth and mints a fresh short-lived JWT per request. Components accept an injectable `getToken` for deterministic tests.
- **AI Connections modal (`components/play/connections-modal.tsx`):** accessible overlay dialog (labelled, Escape/backdrop close, focused close button, scrollable overflow) with usage progress at the top, an add-connection form (provider select from `/api/providers`, label, password API key input, model select + custom model, conditional Account ID for Cloudflare and Base URL for custom providers) and saved connections list. Each row shows provider, status pill (`Works`/`Failed`/`Untested`), masked key (`••••` + last 4), model, last test error, `Use`, `Test` (tiny real request, stores status) and two-step `Delete` with confirm/cancel. Raw API keys never appear in the DOM after save.
- **Usage progress (`components/play/usage-progress.tsx`):** three server-derived bars (monthly tokens, generations today, generations this month) with compact number formatting, unlimited "no limit" state, percentage widths clamped 0–100, alert/blocked colouring and messages, and an in-app blocked hard-stop explanation. The summary refreshes after every generation attempt (success or failure).
- **Tests added:** `arcade-api.test.ts` (requests/auth/body mapping/error mapping/abort), `safe-next.test.ts` (redirect sanitising), `usage-progress.test.tsx` (formatting, bars, unlimited, alert, blocked, loading/unavailable), `play-studio.test.tsx` (load/empty/error-retry, modal open/close/provider conditionals, add validation/create/mask/select/refresh, custom model + Cloudflare Account ID + custom Base URL, test success/failure, use/delete confirmation, blocked state, generate loading/success/play/usage refresh, 429 and 422 errors, previous game kept on error) — **164 web tests total** (+36).
- **Browser verification (Brave/Chromium, 29 Dec 2026, standalone build + real FastAPI/Postgres with a temporary provider factory returning `MockProvider` so no real key/network was used):** signed-out `/play` redirected to `/login?next=%2Fplay`; registered/signed in through the UI and landed on `/play`; empty studio loaded with unlimited usage; opened AI Connections, saved `Demo OpenAI key` with fake key `sk-…1234` (shown only as `••••1234`, raw key absent from DOM), Test turned status to `Works`; generated "A cat catches falling samosas in a basket" (Catcher hint) → mock provider GameSpec saved as draft and rendered in `GamePlayer`, usage updated to 2,847 → 5,697 tokens / 2 generations (after a second generation), Play now started the canvas loop (TIME ticked 0:30 → 0:29 with rAF timer shim); reopened modal, verified usage progress + connection row, deleted connection with two-step confirm and returned to empty state; mobile 375×812 had no horizontal overflow (`scrollWidth === clientWidth === 360`), modal 313px wide with visible close button, no dialog overflow. No app console errors (only pre-existing favicon 404). Screenshots: [`docs/screenshots/studio-play.png`](docs/screenshots/studio-play.png), [`docs/screenshots/studio-connections.png`](docs/screenshots/studio-connections.png), [`docs/screenshots/studio-mobile-375.png`](docs/screenshots/studio-mobile-375.png).

### Public share page + OG image + dashboard (Session 15a)

> Session 15 was split into **15a** (share page + OG image + dashboard) and **15b** (gallery + daily voting/submission) because it was too large for one sitting.

- **Share page `/g/[slug]`:** server page fetches the public game via `src/lib/arcade-server.ts` (`fetchPublicGameServer` → FastAPI `/api/share/games/{slug}`, `cache: "no-store"`); missing slugs show Next's 404, API outage shows a calm unavailable card. Session is checked only to pass `signedIn`. No prompt, owner id or internal UUID is rendered.
- **`components/share/share-game-view.tsx`:** title/tagline/template/creator/plays/likes/published date; `GamePlayer` with `onGameStart` → unauthenticated `POST /api/share/games/{slug}/play` once per page view (retries if it fails; play/restart does not double-count); signed-in Like toggle (`POST /like`, live count, aria-pressed) and Remix (`POST /remix`, saves draft + status message); signed-out visitors get `/login?next=/g/<slug>` links; lineage links for remix/tweak; links to `/play`, `/dashboard`, `/register`.
- **Dynamic OG image:** `web/src/app/g/[slug]/opengraph-image.tsx` uses `next/og` `ImageResponse` (bundled Geist font, no external font/asset fetch) to render a 1200×630 PNG from the game palette/title/tagline/template/creator/plays/likes; falls back to a generic card if the API is down. `generateMetadata` sets title/description + absolute `og:image` / `twitter:image`; root layout sets `metadataBase`.
- **Dashboard `/dashboard`:** protected by Next proxy (`/dashboard*`) and server session check (`/login?next=/dashboard`). `components/dashboard/dashboard-view.tsx`: header with user first name; My games list with status filter (All active / Drafts / Published / Unlisted / Removed), pagination (6/page), owner preview in `GamePlayer`, `Share page` link for public statuses, `Publish` / `Unpublish`, two-step `Delete` confirm, derivation/parent links; usage progress card; limits editor (monthly token limit, daily generation limit, monthly generation limit, alert threshold %, blank = unlimited, custom validation via `noValidate`, Save + Clear); unacknowledged alerts list with Acknowledge; recent generation events (provider/model, status, tokens, latency, time). Mutations refresh from the server via a reload nonce.
- **API client additions:** public `getPublicGame`, `recordGamePlay` (no Authorization), authenticated `toggleGameLike`, `remixGame`, `listMyGames`, `publishGame`, `unpublishGame`, `deleteGame`, `putUsageLimits`, `deleteUsageLimits`, `listUsageEvents`, `listUsageAlerts`, `acknowledgeUsageAlert`; `RequestOptions.token` is now optional.
- **Tests added (+20 → 184):** `arcade-api.test.ts` public/auth headers/query/routes, `arcade-server.test.ts` (base URL, fetch, 404/error mapping), `share-game-view.test.tsx` (signed-out rendering + play count once + retry, like/unlike, remix + lineage, errors), `dashboard-view.test.tsx` (limit form helpers, load/pagination/filter/retry, preview/publish/unpublish/delete confirm, limits validation/save/clear, alerts acknowledge).
- **Browser verification (Brave/Chromium, 29 Dec 2026; standalone build + disposable Postgres on port 5433 + real FastAPI/Postgres with temporary `MockProvider` provider factory, no real key/network):** signed-out `/dashboard` → `/login?next=%2Fdashboard`, register returned to `/dashboard`; generated a game in `/play`, previewed the draft in dashboard, published it; set daily-generation limit 2 + alert threshold 50% → summary became **Near limit**, 1/2 bar and "You have crossed the 50% alert line (Daily generations)." appeared, alert row showed "Daily generations · Crossed 50%" and Ack removed it; share page `/g/[slug]` metadata contained absolute `og:image` + `twitter:image`, signed-in Like → 1, Remix saved to drafts, Play now recorded play (0 → 1) and ticked TIME with rAF timer shim; signed-out share page showed login links for Like/remix and Play still recorded play (1 → 2); OG route returned `200 image/png` 58,950 bytes PNG signature (previewed and saved as `docs/screenshots/share-og.png`); mobile 375×812 dashboard and share page had `scrollWidth === clientWidth === 360`, no overflow; only pre-existing favicon 404 in console. Screenshots: [`docs/screenshots/dashboard.png`](docs/screenshots/dashboard.png), [`docs/screenshots/share-page.png`](docs/screenshots/share-page.png), [`docs/screenshots/share-og.png`](docs/screenshots/share-og.png).

### Gallery, daily voting and submissions (Session 15b)

> Session 15 was split into 15a and 15b. This closes Session 15: the full browser loop works (generate → publish → gallery → daily submit → another player votes → share/leaderboard).

- **Gallery `/gallery`:** server-rendered from `searchParams` via `parseGalleryParams` (`template`, `q`, `sort`, `page`, safe fallbacks) + `galleryHref` (`src/lib/gallery-query.ts`); `fetchGalleryServer` and `fetchLeaderboardServer` call the public API server-side with `cache: "no-store"`. Cards show palette-tinted template headers, title, tagline, creator, plays/likes and link to `/g/<slug>`. Template chips (All/Catcher/Runner/Whack/Match) and sort chips (Newest/Top liked/Most played) are URL links; the search form is a GET form preserving template/sort; Previous/Next pagination; empty, filtered-empty and unavailable states; aside leaderboard top 5 with ranks, likes/plays.
- **Daily `/daily`:** optional `?date=YYYY-MM-DD` validated with `isValidIsoDate` (`src/lib/daily-dates.ts`), future/invalid dates show a friendly card, API errors show a reload card. `DailyView` (`src/components/daily/daily-view.tsx`, keyed by board date): theme, description, UTC date card, open/closed pill, Previous/Today/Next day links, ranked entries (rank, template, creator, title link, tagline, plays/likes, votes), signed-in Vote/Voted toggle (`aria-pressed`) with live counts, signed-out `/login?next=/daily` vote links, vote error alert. Submit panel: signed-out login/register CTA; signed-in loads published games via `listMyGames` (`status=published&page_size=24`), submit select + `submitDailyGame`, success status message, clears selection, refetches the public board via `getDaily(date)` so the entry appears; empty/error/retry states and submit conflict alerts; past dates show closed voting/submissions.
- **API slug vote route:** `POST /api/daily/{theme_date}/games/by-slug/{slug}/vote` returns `{theme_date, slug, voted, votes}` without exposing internal game ids, sharing the existing date/active/published/not-own/toggle rules via `SocialStore.get_daily_submission_by_slug` (`SqlSocialStore` join on `games.slug`; in-memory `FakeSocialStore`). Existing id-based route unchanged.
- **Navigation:** desktop header `Demo / Gallery / Daily / How it works / Providers / Dashboard (signed in)`; footer `Gallery` + `Daily drop`; landing daily strip `Open full board` link to `/daily`.
- **API client + helpers:** `getDaily`, `getGallery`, `getLeaderboard`, `submitDailyGame`, `toggleDailyVoteBySlug`; `fetchGalleryServer`, `fetchLeaderboardServer`, `fetchDailyServer`; `mock-fetch.ts` records `cache`.
- **Tests added (+20 → 204 across 15 files):** `arcade-api.test.ts` daily/gallery/leaderboard queries + submit/vote auth/body/conflict, `arcade-server.test.ts` gallery/leaderboard/daily fetch + error mapping, new `gallery-query.test.ts` and `daily-dates.test.ts` pure helpers, new `daily-view.test.tsx` (signed-out board/links, vote toggle, submit + board refresh, no published games, closed past dates, vote/submit conflict alerts). API: new `test_vote_by_slug_toggles_and_enforces_the_same_rules`, auth check for slug vote, and Postgres slug-vote toggle assertions → **265 unit + 7 Postgres (272 total)**.
- **Browser verification (Brave/Chromium, 29 Dec 2026; standalone build + disposable Postgres on port 5433 + real FastAPI/Postgres with temporary `MockProvider` factory, no real key/network):** signed-out `/gallery` showed empty state + warming leaderboard; signed-out `/daily` showed the UTC theme "Cricket Cover Drive", empty board, login links and sign-in submit panel. Registered player A, added masked connection `Asha key` (`••••4321`), generated Catcher game, published it, submitted it to `/daily` (board refreshed to 1 entry, success status shown), clicked Vote on own entry → alert "You cannot vote for your own game."; signed out, registered player B, added `Ravi key`, generated Runner game, published it, submitted it (board 2 entries); B voted for A's game (0→1, button `Voted`, `aria-pressed=true`), toggled off (1→0) and back on (0→1); B liked A's game (likes 0→1) and played it (`0:30` ticked `0:29`, plays 0→1). `/gallery` showed both cards (newest first) and leaderboard A #1 (1 like/1 play), B #2; template chip `Catcher` filtered to one card (URL `?template=catcher`), `Top liked` reordered A first, search `samosas` returned A with sort preserved, search `zzz` showed "No cabinets match those filters.", `Clear filters` restored both; `/daily?date=2026-12-28` showed closed voting + submissions with Next day link, future/invalid dates showed the friendly not-available card. Mobile 375×812 `/gallery` and `/daily`: `scrollWidth === clientWidth === 360`, header 360px wide, no overflow, zero captured console errors. Screenshots: [`docs/screenshots/gallery.png`](docs/screenshots/gallery.png), [`docs/screenshots/daily.png`](docs/screenshots/daily.png).

### Security headers, accessibility, Playwright E2E and performance (Session 16)

- **Security headers + CSP (`web/next.config.ts`):** every response carries `Content-Security-Policy` (`default-src 'self'`; `script-src 'self' 'unsafe-inline'` without `'unsafe-eval'` in production; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `font-src 'self' data:`; `connect-src 'self'`; `media-src 'self' blob:`; `worker-src 'self' blob:`; `manifest-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (camera/mic/geolocation/payment denied), `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`; `poweredByHeader` off, `compress` on. Dev relaxes only `'unsafe-eval'` + `ws:`/`wss:` for Next HMR.
- **Playwright E2E + axe (`web/e2e/`, `web/playwright.config.ts`):** desktop `chromium` 1440x900 + `mobile-chromium` 375x812 touch. API runs through `api/tests/mock_app.py` (test-only `create_app(provider_factory=MockProviderFactory())`, no keys/network) and web through `web/scripts/start-e2e-web.mjs` (copies `.next/static` into the standalone build, starts `server.js`). Local `bun run e2e` starts both servers with safe defaults; CI has a dedicated `e2e` job (Postgres 17 service, Alembic + Drizzle migrations, build, Playwright Chromium, explicit external servers, HTML report artifact on failure). `bun run test` is now `bun test src` so Bun's runner ignores Playwright specs.
- **E2E coverage (8 tests):** `mock-flow.spec.ts` full two-player loop (register A, add masked connection + Test Works, generate Catcher, keyboard play with TIME tick + `p` pause/resume, publish, dashboard limit 2/day + 50% alert + Acknowledge, share Like + play count + real share-card PNG download with signature check, daily submit + own-vote alert, register B, generate Runner, publish, submit, vote A on/off/on with live counts, gallery cards/leaderboard/template filter/sort/search/empty/clear, CSP-violation log empty); `public.spec.ts` guards/next redirects, skip link keyboard flow, favicon SVG, strict headers/CSP on key routes (no `unsafe-eval`), friendly 404/future/closed/filtered-empty states; `accessibility.spec.ts` axe `wcag2a/wcag2aa/wcag21a/wcag21aa` serious+critical on `/`, `/gallery`, `/daily`, `/login`, `/register`, `/engine`, `/play`, `/account`, `/dashboard`, signed-in `/daily` and open modal, plus modal focus trap/wrap/Escape focus restore; `mobile.spec.ts` no horizontal overflow on landing/engine/gallery/daily, header fit, touch demo + engine Play/Pause/Resume/canvas, zero console errors.
- **Accessibility fixes:** skip-to-main link (first Tab, Enter targets `#main`), labelled `Primary`/`Footer` landmarks, `role="status"` loading skeleton, `role="img"` GamePlayer lives/pairs HUD badges, permanently underlined inline links, focusable scrollable `<pre>` blocks, visible `:focus-visible` outlines, `ConnectionsModal` Tab/Shift+Tab trap + initial focus + Escape + focus restore (unit test + E2E), viewport themeColor/colorScheme.
- **Performance polish:** `src/app/icon.svg` favicon removes the recurring `/favicon.ico` 404; `DemoCabinet` pauses its rAF loop when offscreen (`IntersectionObserver`) or hidden (`visibilitychange`) and throttles React snapshot publishes to ~30 fps while physics still runs at display rate; local bundled fonts, no external resources, compression on.
- **Screenshots:** [`docs/screenshots/gallery-mobile-375.png`](docs/screenshots/gallery-mobile-375.png), [`docs/screenshots/daily-mobile-375.png`](docs/screenshots/daily-mobile-375.png).
- **Tests/verification:** web unit tests **205** across 15 files (+1 modal focus trap test); Playwright **8 passed** locally on a fresh disposable Postgres (`bun run e2e`, ~1.3 min) including axe and keyboard/touch checks; web lint/typecheck/build and API ruff/format/mypy/pytest (265 passed + 7 skipped) pass. Local gitleaks binary unavailable; CI secret scan remains the gate.

### Live eval comparison + runbook/security/resume docs (Session 17)

- **Prompt variants (`api/app/prompt_builder.py`):** `PromptVariant = baseline | compact | strict`; `build_game_prompt(..., variant=...)` and `GamePrompt.variant` (repair prompts preserve variant). `baseline` is unchanged production prompt (full JSON schema + rules). `compact` uses a short flat field cheat-sheet (must stay a flat object — nested `common` was the first bug caught live; every `sprite` is a sprite object, never a shape string). `strict` = baseline + explicit final self-check block (raw JSON only, required keys, enums/ranges, match uniqueness, fairness, safe theme).
- **Eval runner/CLI:** `evaluate_case` supports `prompt_variant`, retryable-error retries (`--retry-attempts`, exponential `--retry-backoff-seconds`) and `--delay-seconds` pacing between cases; `CaseResult.attempts`/`EvalReport.prompt_variant` recorded and shown in reports; `evals/compare.py` (`python -m evals.compare --out <md> <reports...>`) renders a side-by-side comparison with failed checks, error cases and retries. `eval-live.yml` gained prompt-variant + pacing/retry inputs; default model updated to `gemini-3.5-flash-lite`.
- **Live Gemini comparison (30 Dec 2026, 32-case dataset; key from local env, never written to reports; per-case 4s delay, 4 retries with 8s doubling backoff; reports in `api/evals/reports/`):**

| Run | Model | Prompt | Schema | Playable | Template | Safety | Errors | Retries | Total tokens | Avg tokens/case | Avg latency |
|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | gemini-3.5-flash-lite | baseline | 28/32 (87.5%) | 28/28 (100%) | 16/18 (88.9%) | 32/32 (100%) | 0 | 4 | 105,879 | 3,308.7 | 1,647 ms |
| compact | gemini-3.5-flash-lite | compact | 27/32 (84.4%) | 27/27 (100%) | 14/18 (77.8%) | 32/32 (100%) | 0 | 4 | 40,357 | 1,261.2 | 1,495 ms |
| strict | gemini-3.5-flash-lite | strict | 30/32 (93.8%) | 30/30 (100%) | 17/18 (94.4%) | 32/32 (100%) | 0 | 5 | 109,017 | 3,406.8 | 1,660 ms |
| baseline | gemini-3.1-flash-lite | baseline | 31/32 (96.9%) | 30/31 (96.8%) | 17/18 (94.4%) | 32/32 (100%) | 0 | 0 | 103,778 | 3,243.1 | 1,735 ms |

  - **Insights:** compact cuts total tokens **~62%** (105,879 → 40,357) and slightly lowers schema (28 → 27) and template accuracy (16 → 14); `strict` raises schema to 30/32 and template to 17/18 for ~3% more tokens; `gemini-3.1-flash-lite` baseline gave the best schema (31/32), 30/31 playable, 0 retries, and similar tokens/latency. Live runs are reported honestly: all four are gate **FAIL** under default `expectation_rate = 1.0` because a case only meets expectation when it is both schema-valid and playable (and compact also misses the 0.8 template threshold). Production keeps the deterministic offline mock gate at strict 100%/0% in CI.
  - **Free-tier lesson:** the initial un-paced probe hit 11 `rate_limited` (429) + 5 `upstream_unavailable` (503) errors in 32 requests; with pacing + retries all four runs had **0 errors** (4–5 retries each on 3.5-flash-lite, 0 on 3.1-flash-lite). A `gemini-3.6-flash` probe was aborted after >12 min without finishing under the same 2s pacing/backoff — slower models need wider spacing; not included in the committed comparison.
  - **Report:** [`api/evals/reports/live-comparison-gemini-2026-12-30.md`](api/evals/reports/live-comparison-gemini-2026-12-30.md) plus per-run JSON/Markdown reports. The GitHub repository secret `GEMINI_API_KEY` is not configured yet (manual workflow ready for when it is).
- **Security review fix — remix prompt privacy:** session review found `POST /api/share/games/{slug}/remix` copied the original owner's private prompt into the remixer's draft. It now copies only the public spec and uses a fresh `Remix of <title>` prompt; unit + Postgres tests assert the prompt differs from the source prompt.
- **Docs:** new [`docs/runbook.md`](docs/runbook.md) (service map, env, start/stop, migrations, backups/restore, incident playbooks, eval/E2E ops, deploy checklist + known limits), [`docs/security.md`](docs/security.md) (assets/trust boundaries, auth, key encryption, usage hard stop, AI safety, public data, CSP/headers, hygiene gaps), [`docs/resume-bullets.md`](docs/resume-bullets.md) (6 honest bullets, talking points, metrics, limitations, interview Q&A); README + AGENTS + PROGRESS + learning log updated; `.github/workflows/eval-live.yml` updated.
- **Tests:** API **271 unit + 7 Postgres (278 total)** (+6: prompt variants + invalid variant, eval compact retry/fatal/no-retry, CLI prompt variant validation, compare report/CLI); web unchanged **205** across 15 files; Playwright E2E unchanged **8**. Offline mock baseline regenerated (`prompt_variant: baseline`, `attempts: 1` per case; same 32/32 schema, 32/32 playable, 18/18 template, 32/32 safe, 0 errors, 91,614 tokens). All reports checked to contain no API key or raw provider output.

### Deployment: Docker images, hosted Postgres/Vercel/Render and CD (Session 18)

- **Hosting (all $0 free tier):** Vercel Hobby runs the Next.js web app (Root Directory `web`, production env `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=https://oneliner-arcade.vercel.app`, `API_URL=https://oneliner-arcade-api.onrender.com`); Render runs the FastAPI Docker web service `oneliner-arcade-api` (root `api`, Singapore, health check `/healthz`, env `APP_ENV=production`, asyncpg `DATABASE_URL`, `BETTER_AUTH_URL`, generated `CONNECTIONS_ENCRYPTION_KEY`); Neon hosts Postgres 17 project `oneliner-arcade` (`aws-ap-southeast-1`) for both `auth` and `public` schemas. Secrets were generated locally and written directly into the hosts' env stores - never committed, printed or put in GitHub Actions.
- **API image (`api/Dockerfile` + `docker-entrypoint.sh`):** `python:3.15-slim`, `uv sync --frozen --no-dev` from `uv.lock`, non-root `app` user. The entrypoint derives `GIT_SHA` from `RENDER_GIT_COMMIT` when present, runs `alembic upgrade head` (idempotent), then `exec`s uvicorn on `$PORT` with `--no-access-log` (the request middleware still logs JSON per request). `.dockerignore` excludes dev caches, tests, evals and env files.
- **Web image (`web/Dockerfile`):** `oven/bun:1.5.0-slim` `deps` stage (`bun install --frozen-lockfile`), `migrate` stage for Compose's one-shot Drizzle migration runner, `build` stage with `ARG API_URL` baked into Next rewrites (`bun run build`), and a `node:22-alpine` runtime that copies only `.next/standalone`, `.next/static` and `public` and runs as non-root `node`. `web/vercel.json` sets `bun run build:vercel` (`web/scripts/vercel-build.mjs` runs `bun run db:migrate` before `bun run build` only when `VERCEL_ENV=production` and `DATABASE_URL` exist) and frozen install.
- **Compose `prod` profile (`docker-compose.yml`):** `Copy-Item .env.prod.example .env` (generate fresh secrets), then `docker compose --profile prod up --build -d` starts Postgres + API (healthcheck `/healthz`) + `web-migrate` (must complete successfully before web starts) + web (`API_URL=http://api:8000` build arg, runtime `API_URL=http://api:8000`, `BETTER_AUTH_JWKS_URL=http://web:3000` so the API container can fetch JWKS internally while JWT `iss`/`aud` stay the public origin). Built locally (`559 MB` API, `301 MB` web); the production-style stack passed all **16 live smoke checks**.
- **Hosted config hardening (`api/app/config.py`):** `Settings` normalizes hosted Postgres URLs (`postgresql://`/`postgres://` -> `postgresql+asyncpg://`, `sslmode=` -> `ssl=`, drops `channel_binding`) so the same Neon URL works for web and API, and refuses to start with `APP_ENV=production` while using the built-in local `connections_encryption_key`. New tests: hosted URL normalization + environment override + production key guard; follow-up provider test prompt now asks for a tiny JSON object (safe for JSON-mode providers) and HTTP 402 maps to `billing_error` (**276 unit + 7 Postgres = 283**).
- **Commit probe + live smoke:** `GET /api/health` on web returns `{status, commit}` from `VERCEL_GIT_COMMIT_SHA`/`GIT_SHA`; `scripts/smoke-live.ts` (Bun, zero dependencies) verifies API `/healthz` + `/readyz` + 401 auth guard, web pages `/`, `/gallery`, `/daily`, `/login`, `/register`, `/engine`, favicon, security headers (CSP without `unsafe-eval`, HSTS, X-Frame-Options DENY, nosniff), Better Auth JWKS, Next rewrites to FastAPI, sign-up -> session cookie -> JWT -> FastAPI `/api/arcade/me`, provider catalog (9), encrypted connection create -> masked read -> delete, usage summary, public gallery/daily/leaderboard, and (with `EXPECTED_SHA`) commit match. It never prints passwords, tokens, cookies or API keys.
- **CD + CI:** `.github/workflows/deploy.yml` (push `main` / manual) is path-aware: when `api/` changes it POSTs the Render deploy hook (`RENDER_DEPLOY_HOOK_URL` GitHub secret; Render's git URL service does not receive push webhooks, so the hook is the reliable trigger) then waits for Render `/healthz` to report the pushed commit SHA; when `web/` changes it waits for Vercel `/api/health` to report it; services whose folder did not change (for example docs-only pushes) only need a health check, then the live smoke runs with separate `EXPECTED_API_SHA` / `EXPECTED_WEB_SHA` values. Manual dispatch runs health checks + smoke without exact-SHA waits. CI has a fifth `docker` job that builds both images on every PR. If the hook secret is missing, the workflow logs a warning and falls back to waiting for Render auto-deploy. First production deploy (`a567821`) passed `Deploy #1` and CI #79; live smoke passed 16/16 against the hosted URLs. Rollback = redeploy the previous Render/Vercel build (migrations are forward-only).
- **Docs + ADR:** new [`docs/adr/0008-deployment.md`](docs/adr/0008-deployment.md); README/AGENTS/PROGRESS/learning log updated; runbook covers hosted services, deploy pipeline, cold starts, migrations, rollback and secret rotation; security notes cover hosted env stores and production guards; resume bullets add deployment.
- **Honest scope:** live smoke uses a synthetic user and a fake connection (create/delete) and does not call a real AI provider; a real BYOK generation -> publish -> share/OG -> daily vote flow is covered by local MockProvider E2E and earlier local browser checks, not by a live CI key (by design, no server-owned key). GitHub/Google login is configured in Vercel Production (callbacks above) after Session 18 setup; Render needs no OAuth envs. Neon free compute scales to zero; Render free web services sleep after 15 min idle (~30-60 s cold start).

## Checks

```powershell
# API
cd api
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
uv run pytest

# Web
cd ..\web
bun run lint
bun run typecheck
bun run test        # 205 engine, studio, share, dashboard, gallery, daily + component tests (bun test src, Happy DOM)
bun run build

# E2E + accessibility (needs Postgres migrated for both apps, see CI e2e job)
bunx playwright install chromium
bun run e2e         # 8 Playwright tests: desktop full loop + axe + headers, mobile 375 touch

# Docker images (also run by CI docker job)
cd ..
docker build -t oneliner-arcade-api:local .\api
docker build -t oneliner-arcade-web:local .\web

# Production-like stack + live smoke (local)
Copy-Item .env.prod.example .env   # fill fresh BETTER_AUTH_SECRET + CONNECTIONS_ENCRYPTION_KEY
docker compose --profile prod up --build -d
bun scripts/smoke-live.ts          # defaults to http://localhost:3000 + http://localhost:8000
docker compose --profile prod down

# Live deployment smoke (hosted URLs are the defaults)
$env:SMOKE_WEB_URL = "https://oneliner-arcade.vercel.app"
$env:SMOKE_API_URL = "https://oneliner-arcade-api.onrender.com"
bun scripts/smoke-live.ts

# Compare saved eval reports (JSON -> Markdown table)
cd api
uv run python -m evals.compare --out evals/reports/live-comparison-gemini-2026-12-30.md `
  evals/reports/live-gemini-3-5-flash-lite-baseline.json `
  evals/reports/live-gemini-3-5-flash-lite-compact.json `
  evals/reports/live-gemini-3-5-flash-lite-strict.json `
  evals/reports/live-gemini-3-1-flash-lite-baseline.json
```

`pytest` runs 276 unit tests + 7 Postgres integration tests (skipped unless `RUN_DB_TESTS=1`). To run the integration tests locally:

```powershell
docker compose up -d postgres
cd api
uv run alembic upgrade head
$env:RUN_DB_TESTS = "1"
uv run pytest
```

Auth smoke test (needs the web server running on port 3000):

```powershell
cd web
bun run auth:smoke
```

It signs up a synthetic user, checks the session, verifies the `/account` proxy guard, mints a JWT, verifies it against `/api/auth/jwks` (issuer, audience, signature), signs out, signs back in, and prints one line per check. With FastAPI running, also verify the protected API end-to-end:

```powershell
$env:FASTAPI_URL = "http://127.0.0.1:8000"
bun run auth:smoke
```

That additionally calls `GET /api/me` with the minted JWT (expects `200` + same user) and without a token (expects `401`).

CI runs five jobs against Postgres 17 services, and a separate Deploy workflow runs on push to `main`:
- **API:** ruff, mypy (`app tests evals`), `alembic upgrade head`, pytest with `RUN_DB_TESTS=1` (276 unit tests incl. auth edge cases, GameSpec validation, simulator, prompt builder, mock provider, provider contract tests, repair retry, encryption, connections API, usage limits/events/alerts, games generate/publish/share/tweak/remix, daily themes/votes/gallery/leaderboard/likes + slug vote, safety checker + eval harness + prompt-variant/retry eval tests + committed baseline + config normalization/production-guard + billing-error tests + 7 Postgres tests = 283), then the offline eval gate (`uv run python -m evals.run --provider mock ...`).
- **Web:** `bun install --frozen-lockfile`, lint, typecheck, `bun run test` (engine + component tests), Drizzle migrate, build, standalone server + `bun run auth:smoke` (incl. Next proxy and JWKS checks).
- **E2E:** separate `e2e` job: Postgres 17 service, API deps + Alembic, web deps + Playwright Chromium, Drizzle migrate, build, API (`tests.mock_app` with MockProvider) + standalone web servers, `bun run e2e` (desktop full two-player loop, axe accessibility, security headers/CSP, mobile 375 touch), Playwright report uploaded on failure.
- **Secret scan:** gitleaks on full history (allowlist has only historical fake E2E keys and removed local-dev/test base64 constants).
- **Docker images build:** builds `api/Dockerfile` and `web/Dockerfile` on every PR/push (non-required check).
- **Deploy (CD):** on push `main`/manual, waits for Render API and Vercel web to serve the commit SHA, then runs `bun scripts/smoke-live.ts` with `EXPECTED_SHA`.

## Environment variables

### API (`api/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | Runtime environment |
| `GIT_SHA` | `dev` | Version reported by `/healthz` and `/readyz` (set to commit SHA in CI/CD) |
| `LOG_LEVEL` | `INFO` | Structured JSON log level |
| `DATABASE_URL` | `postgresql+asyncpg://arcade:arcade@localhost:5432/arcade` | Async Postgres URL (local dev defaults match `docker-compose.yml`); hosted `postgresql://` URLs with `sslmode`/`channel_binding` are normalized automatically |
| `DB_CONNECT_TIMEOUT_SECONDS` | `3` | Connection/pool timeout for readiness checks |
| `BETTER_AUTH_URL` | `http://localhost:3000` | Expected JWT issuer/audience and base URL for `/api/auth/jwks` (hosted: `https://oneliner-arcade.vercel.app`) |
| `BETTER_AUTH_JWKS_URL` | unset | Optional internal JWKS base URL for containers (Compose sets `http://web:3000`); JWT `iss`/`aud` still use `BETTER_AUTH_URL` |
| `BETTER_AUTH_JWKS_CACHE_SECONDS` | `300` | How long verified JWKS keys stay cached in memory |
| `BETTER_AUTH_JWKS_TIMEOUT_SECONDS` | `5` | Timeout for fetching Better Auth JWKS |
| `CONNECTIONS_ENCRYPTION_KEY` | local-dev key (required when `APP_ENV=production`) | AES-256-GCM master key for per-user provider keys: base64 or 64-char hex decoding to exactly 32 bytes. Generate with `python -c "import base64, secrets; print(base64.b64encode(secrets.token_bytes(32)).decode())"`. Changing it makes existing saved keys unreadable (users re-save them). Never commit the real key. The app refuses to boot in production with the dev fallback. |

### Web (`web/.env.local`)

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql://arcade:arcade@localhost:5432/arcade` | Postgres URL for Better Auth + Drizzle (`postgresql+asyncpg://` is normalised automatically); hosted: Neon connection string |
| `BETTER_AUTH_SECRET` | local dev fallback | Better Auth signing/cookie secret - replace with `openssl rand -base64 32`; hosted value is set only in Vercel |
| `BETTER_AUTH_URL` | `http://localhost:3000` | Public origin used for OAuth callbacks and JWT `iss`/`aud` (hosted: `https://oneliner-arcade.vercel.app`) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | empty | Enable GitHub login when both set; configured as Secret in Vercel Production on the live demo (callback `https://oneliner-arcade.vercel.app/api/auth/callback/github`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | empty | Enable Google login when both set; configured as Secret in Vercel Production on the live demo (callback `https://oneliner-arcade.vercel.app/api/auth/callback/google`) |
| `API_URL` | `http://localhost:8000` | FastAPI base URL used by `/api/arcade/*` rewrites (hosted: `https://oneliner-arcade-api.onrender.com`); Next rewrites are compiled at build time |

Hosted production also uses Vercel's `VERCEL_ENV` + `VERCEL_GIT_COMMIT_SHA` for migration gating (`web/scripts/vercel-build.mjs`) and `/api/health`. `.env.prod.example` lists the root Compose `prod` env file variables (`BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `CONNECTIONS_ENCRYPTION_KEY`, `GIT_SHA`). The `.env`/`.env.local` files remain gitignored.

## Documentation

- [`PROGRESS.md`](PROGRESS.md) — milestone checklist and session log
- [`AGENTS.md`](AGENTS.md) — repo conventions for contributors/agents
- [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md) - architecture decisions
- [`docs/adr/0002-canvas-engine.md`](docs/adr/0002-canvas-engine.md) - fixed Canvas 2D engine design (all 4 templates)
- [`docs/adr/0003-share-card.md`](docs/adr/0003-share-card.md) - client-side 1200×630 PNG share card
- [`docs/adr/0004-play-studio.md`](docs/adr/0004-play-studio.md) - play studio auth boundary, API client and safe redirects
- [`docs/adr/0005-share-page-dashboard.md`](docs/adr/0005-share-page-dashboard.md) - share page, dynamic OG image and owner dashboard
- [`docs/adr/0006-gallery-daily.md`](docs/adr/0006-gallery-daily.md) - server-rendered gallery, daily board, slug vote route and submission flow
- [`docs/adr/0007-security-a11y-e2e.md`](docs/adr/0007-security-a11y-e2e.md) - security headers/CSP, accessibility fixes, Playwright E2E with mock provider and performance polish
- [`docs/adr/0008-deployment.md`](docs/adr/0008-deployment.md) - Docker images, Compose prod profile, Neon + Vercel + Render hosting, migrations and CD smoke test
- [`docs/runbook.md`](docs/runbook.md) - service map (local + hosted), env vars, backups/restore, incident playbooks, deploy pipeline, eval/E2E ops
- [`docs/security.md`](docs/security.md) - security notes: auth boundary, key encryption, usage enforcement, AI safety, CSP, gaps and test map
- [`docs/resume-bullets.md`](docs/resume-bullets.md) - honest resume bullets, talking points and metrics
- [`api/evals/reports/live-comparison-gemini-2026-12-30.md`](api/evals/reports/live-comparison-gemini-2026-12-30.md) - live prompt/model variant comparison (Gemini, 32-case dataset)
