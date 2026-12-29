# OneLine Arcade Progress

**Project:** OneLine Arcade — prompt → playable browser game arcade (Project 3)
**Goal:** Python/FastAPI + Next.js 16.5/shadcn + AI app with Better Auth, encrypted per-user AI connections, usage limits/alerts, and an eval harness. $0 local development; deploy later.

## Milestones

| Area | Status | Details |
|---|---|---|
| API scaffold + CI | Done | `api/` (`uv`, FastAPI, Pydantic settings, `/healthz`), ruff + mypy + pytest, gitleaks CI, README/AGENTS/ADR-001 |
| Database (Postgres) | Done | Docker Compose Postgres 17, SQLAlchemy 2 async + asyncpg, Alembic baseline migration, `/readyz` (`SELECT 1`, 503 when unavailable), structured JSON logs + `X-Request-Id` |
| Better Auth | Planned | Next.js 16.5 + shadcn scaffold; Better Auth email/password + Google + GitHub; JWT plugin; FastAPI JWKS verifier |
| GameSpec + mock provider | Planned | Strict Pydantic game schema, 4 templates, Python playability simulator, deterministic mock provider |
| Provider adapters + connections | Planned | Encrypted per-user keys, OpenAI/Gemini/Claude/OpenRouter/OpenCode/Command Code/Cloudflare/NVIDIA/custom, test connection |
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
