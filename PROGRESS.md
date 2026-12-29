# OneLine Arcade Progress

**Project:** OneLine Arcade — prompt → playable browser game arcade (Project 3)
**Goal:** Python/FastAPI + Next.js 16.5/shadcn + AI app with Better Auth, encrypted per-user AI connections, usage limits/alerts, and an eval harness. $0 local development; deploy later.

## Milestones

| Area | Status | Details |
|---|---|---|
| API scaffold + CI | Done | `api/` (`uv`, FastAPI, Pydantic settings, `/healthz`), ruff + mypy + pytest, gitleaks CI, README/AGENTS/ADR-001 |
| Database (Postgres) | Done | Docker Compose Postgres 17, SQLAlchemy 2 async + asyncpg, Alembic baseline migration, `/readyz` (`SELECT 1`, 503 when unavailable), structured JSON logs + `X-Request-Id` |
| Web + Better Auth + API bridge | Done | `web/`: Next.js 16.5 + Tailwind v4 + shadcn landing/auth/account pages, Better Auth 1.7 email/password + optional Google/GitHub, Drizzle `auth` schema, JWT plugin (EdDSA) + `/api/auth/jwks`; FastAPI verifies JWT via JWKS (`api/app/auth.py`), `GET /api/me`; Next `proxy.ts` guards `/account*`; 15 auth tests (valid/expired/wrong issuer/audience/missing sub/unknown kid/HS256/503/cache/refresh); auth smoke incl. FastAPI end-to-end |
| GameSpec + mock provider | Done | Strict Pydantic discriminated union `GameSpec` for catcher/runner/whack/match (extra=forbid, enums, hex colors, bounded ranges); prompt builder with schema + guard rules; pure-Python playability simulator; deterministic `MockProvider`; 59 new tests (83 unit + 1 Postgres) |
| Provider adapters + repair | Done | 9 presets/registry (`build_provider`), OpenAI-compatible family, Gemini native, Anthropic Messages, Command Code routing (`/chat/completions` vs `/messages`) + session ID, safe error mapping/redaction, `generate_game` with validation + playability + one repair retry; 42 new tests (MockTransport contracts, repair flows) |
| Connections API | Done | `public.connections` (Alembic `0002_connections`), AES-256-GCM per-record nonce + AAD bound to user/connection/provider/version, write-only keys (masked last 4), CRUD `/api/connections`, ownership scoping, duplicate-label 409, rotate key, `/api/providers` catalog with model suggestions, `POST /api/connections/{id}/test` small real provider call (16 tokens) with safe stored result; 422 validation errors strip API key input; 41 new tests (166 unit + 2 Postgres) |
| Usage limits + alerts | Done | `usage_limits` / `usage_events` / `usage_alerts` (Alembic `0003_usage`), pure UTC period/ratio/alert/block logic (`usage_logic.py`), `UsageStore` + `SqlUsageStore` with advisory-lock `reserve_generation` (atomic hard stop + pending event) and `finish_generation`, `/api/usage` limits CRUD, summary, events pagination, alerts list/acknowledge, alert dedupe + threshold changes; 36 new tests (200 unit + 4 Postgres); generation route wiring lands in Session 9 |
| Game generation + sharing (Session 9a) | Done | `public.games` (Alembic `0004_games`, unique slug, JSONB spec, self-FK parent, status draft/unlisted/published/removed), `POST /api/games/generate` + `/tweak` wired through `reserve_generation`/`finish_generation` with owned encrypted connection, safe provider/generation error mapping + one-shot usage finalization; slug generation + collision retry; `GET /api/games` pagination/filter + own get; publish/unpublish/soft delete; public `/api/share/games/{slug}` get, play counter, remix copy (no provider/usage); 31 new tests (229 unit + 6 Postgres) |
| Daily themes + gallery/votes (Session 9b) | Done | `daily_themes`/`game_submissions`/`votes`/`game_likes` (Alembic `0005_daily_gallery`), deterministic 10-theme pool + UTC day (`daily_logic.py`), `SocialStore`/`SqlSocialStore`, public `GET /api/daily` (+ by-date pagination, ranks, hidden unpublished) and `GET /api/daily/{date}`, auth `POST /api/daily/{date}/submit` (today/active, owned published, 1 per user/day, 409s) and toggle `POST /api/daily/{date}/games/{id}/vote` (today/active, not own), public `GET /api/gallery` (published only; template, literal `q` over title/creator/tagline, sort newest/top/plays, page/page_size 1–24), public `GET /api/leaderboard` (likes/plays/published, global ranks), auth `POST /api/share/games/{slug}/like` toggle with atomic `games.likes`; 13 new tests (241 unit + 7 Postgres = 248) |
| Eval harness | Planned | Offline gate with mock provider; live manual Gemini reports |
| Frontend | Planned | Awwwards-inspired retro-future arcade editorial UI; landing, studio, game share page, daily, gallery, dashboard, settings |
| Canvas engine + E2E | Planned | Catcher/Runner/Whack/Match templates, keyboard/touch, WebAudio, Playwright E2E, accessibility |
| Deployment | Later | Dockerfiles, Compose, Vercel + Render/Fly + Neon, smoke test — after the app is complete |

## Sessions

| Session | Date | What | Commit |
|---|---|---|---|
| 1 | 2026-12-29 | Repo + FastAPI scaffold, `/healthz`, lint/type/test, CI, ADR-001 | `05bec1e` |
| 2 | 2026-12-29 | Docker Compose Postgres 17, SQLAlchemy 2 async, Alembic baseline, `/readyz`, structlog JSON + request IDs, CI Postgres service | `b92edcb` |
| 3 | 2026-12-29 | Next.js 16.5 + Tailwind v4 + shadcn scaffold/landing/auth pages; Better Auth email/password + Google + GitHub; Drizzle auth schema; JWT plugin + JWKS; web CI + auth smoke | `508ee38` |
| 4 | 2026-12-29 | FastAPI Better Auth JWT/JWKS verifier (`app/auth.py`), `/api/me` (+ `/me` alias), 15 auth tests, Next `proxy.ts` `/account` protection, account FastAPI check + auth smoke extended (`FASTAPI_URL`) | `30b6184` |
| 5 | 2026-12-29 | `GameSpec` discriminated union for 4 templates (`game_spec.py`), prompt builder (`prompt_builder.py`), playability simulator (`game_simulator.py`), deterministic mock provider (`providers/mock.py`), 59 new tests → 83 unit + 1 Postgres | `01e178e` |
| 6 | 2026-12-29 | Real provider adapters (OpenAI-compatible, Gemini, Anthropic, Command Code + registry), safe `ProviderError` mapping/redaction, `generate_game` validation + one repair retry, 42 new tests → 126 unit + 1 Postgres (127) | `77a139d` |
| 7 | 2026-12-29 | Encrypted per-user connections API (AES-256-GCM + AAD), masked keys + 422 sanitization, CRUD/rotate/delete, test-connection endpoint, `/api/providers` catalog with model suggestions, migration `0002_connections`, 41 new tests → 166 unit + 2 Postgres (168) | `3e5c8ac` |
| 8 | 2026-12-29 | Usage events/limits/alerts tables (`0003_usage`), UTC usage logic, limits CRUD, usage summary, events pagination, alerts + acknowledge, atomic `reserve_generation`/`finish_generation` hard stop with advisory lock + pending reservation, 36 new tests → 200 unit + 4 Postgres (204) | `14afb17` |
| 9a | 2026-12-29 | Session 9 split. `games` table (`0004_games`), `GameStore`/`SqlGameStore`, `games.py`: generate/tweak via usage hard stop + connection + provider (safe errors, tokens on failure), slugs + retry, my-games pagination/filter, publish/unpublish/soft delete, public share get/play + remix copy, 31 new tests → 229 unit + 6 Postgres (235) | `5785ea7` |
| 9b | 2026-12-29 | Daily themes + submissions + votes + likes (`0005_daily_gallery`), deterministic theme pool/UTC day logic, `SocialStore`/`SqlSocialStore`, daily board + submit + toggle vote, gallery filters/search/sort/pagination, leaderboard, share like toggle; 13 new tests → 241 unit + 7 Postgres (248) | `049d783` |
