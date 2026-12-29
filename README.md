# OneLine Arcade

**Type it. Play it. Share it.** One prompt becomes a tiny playable browser game, rendered by a fixed Next.js Canvas engine with your own AI provider key.

Project 3 portfolio build — Python/FastAPI backend + Next.js 16.5 / Tailwind v4 / shadcn frontend + AI connections with per-user encrypted keys, usage limits and an eval harness.

> **Status:** Session 2 — API scaffold, PostgreSQL + Alembic, `/healthz` + `/readyz`, structured JSON logs with request IDs and CI are in place. Product features are built session by session (see [`PROGRESS.md`](PROGRESS.md)).

## Stack

- **API:** Python 3.15, `uv`, FastAPI, Pydantic v2, `pydantic-settings`, httpx, structlog
- **Database:** PostgreSQL 17 (Docker Compose locally), SQLAlchemy 2 async + asyncpg, Alembic migrations
- **Frontend (Session 3+):** Next.js 16.5 App Router, React 19, Tailwind CSS v4, shadcn/ui
- **App auth (Session 3+):** Better Auth — email/password, Google, GitHub; JWT/JWKS verified by FastAPI
- **AI providers (BYOK):** OpenAI, Gemini, Anthropic Claude, OpenRouter, OpenCode, Command Code, Cloudflare Workers AI, NVIDIA NIM, custom OpenAI-compatible
- **Ops:** Docker Compose, GitHub Actions CI, gitleaks, Trivy (later), stateless API + Postgres

## Planned architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js 16.5 + shadcn] --> N[Next.js server<br/>Better Auth + API proxy]
  N -->|short-lived JWT via JWKS| API[FastAPI<br/>games, connections, usage]
  N --> AUTH[(Postgres auth schema<br/>Better Auth — Session 3)]
  API --> PG[(Postgres app schema<br/>games, themes, votes, usage, connections)]
  API -->|user's key, per request| P[AI providers]
  B --> G[Canvas game engine<br/>runs in browser]
  API --> EV[Evals CLI/CI]
```

Key decisions are recorded in [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md).

## Quick start (API)

Prerequisites: Docker Desktop and [`uv`](https://docs.astral.sh/uv/) (repo uses Python 3.15).

```powershell
docker compose up -d postgres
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

## Checks

```powershell
cd api
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
uv run pytest
```

`pytest` runs 9 unit tests + 1 Postgres integration test (skipped unless `RUN_DB_TESTS=1`). To run the integration test locally:

```powershell
docker compose up -d postgres
cd api
uv run alembic upgrade head
$env:RUN_DB_TESTS = "1"
uv run pytest
```

CI spins up a Postgres 17 service, runs the same lint/type checks, runs `alembic upgrade head`, then runs pytest with `RUN_DB_TESTS=1`. The gitleaks secret scan also runs on every PR and push to `main`.

## Environment variables (API)

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | Runtime environment |
| `GIT_SHA` | `dev` | Version reported by `/healthz` and `/readyz` (set to commit SHA in CI/CD) |
| `LOG_LEVEL` | `INFO` | Structured JSON log level |
| `DATABASE_URL` | `postgresql+asyncpg://arcade:arcade@localhost:5432/arcade` | Async Postgres URL (local dev defaults match `docker-compose.yml`) |
| `DB_CONNECT_TIMEOUT_SECONDS` | `3` | Connection/pool timeout for readiness checks |

More variables (Better Auth, token encryption, provider settings) are added in the sessions that introduce them.

## Documentation

- [`PROGRESS.md`](PROGRESS.md) — milestone checklist and session log
- [`AGENTS.md`](AGENTS.md) — repo conventions for contributors/agents
- [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md) — architecture decisions
