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
| Connections API | Planned | Encrypted per-user keys (AES-256-GCM), test connection, provider/model presets wiring |
| Usage limits + alerts | Planned | Token/generation usage records, user-set limits, 80% alert, hard stop, usage dashboard |
| Generation + games API | Planned | Generate/tweak/publish/share, daily themes, gallery, votes, leaderboard |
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
