# OneLine Arcade

**Type it. Play it. Share it.** One prompt becomes a tiny playable browser game, rendered by a fixed Next.js Canvas engine with your own AI provider key.

Project 3 portfolio build — Python/FastAPI backend + Next.js 16.5 / Tailwind v4 / shadcn frontend + AI connections with per-user encrypted keys, usage limits and an eval harness.

> **Status:** Session 1 — API scaffold, health endpoint and CI are in place. Product features are built session by session (see [`PROGRESS.md`](PROGRESS.md)).

## Stack

- **API:** Python 3.15, `uv`, FastAPI, Pydantic v2, `pydantic-settings`, httpx, structlog
- **Database (Session 2+):** PostgreSQL 17, SQLAlchemy 2 async, Alembic
- **Frontend (Session 3+):** Next.js 16.5 App Router, React 19, Tailwind CSS v4, shadcn/ui
- **App auth (Session 3+):** Better Auth — email/password, Google, GitHub; JWT/JWKS verified by FastAPI
- **AI providers (BYOK):** OpenAI, Gemini, Anthropic Claude, OpenRouter, OpenCode, Command Code, Cloudflare Workers AI, NVIDIA NIM, custom OpenAI-compatible
- **Ops:** Docker Compose, GitHub Actions CI, gitleaks, Trivy (later), stateless API + Postgres

## Planned architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js 16.5 + shadcn] --> N[Next.js server<br/>Better Auth + API proxy]
  N -->|short-lived JWT via JWKS| API[FastAPI<br/>games, connections, usage]
  N --> AUTH[(Postgres auth schema<br/>Better Auth)]
  API --> PG[(Postgres app schema<br/>games, themes, votes, usage, connections)]
  API -->|user's key, per request| P[AI providers]
  B --> G[Canvas game engine<br/>runs in browser]
  API --> EV[Evals CLI/CI]
```

Key decisions are recorded in [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md).

## Quick start (API)

Prerequisites: Python delegated to [`uv`](https://docs.astral.sh/uv/) (repo uses Python 3.15).

```powershell
cd api
uv sync --frozen
Copy-Item .env.example .env
uv run uvicorn app.main:app --reload
```

Open http://127.0.0.1:8000/healthz — expected:

```json
{"status":"ok","service":"oneliner-arcade-api","version":"dev"}
```

Interactive API docs: http://127.0.0.1:8000/docs

## Checks

```powershell
cd api
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
uv run pytest
```

CI runs the same checks plus a gitleaks secret scan on every PR and push to `main`.

## Environment variables (API)

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | Runtime environment |
| `GIT_SHA` | `dev` | Version reported by `/healthz` (set to commit SHA in CI/CD) |
| `LOG_LEVEL` | `INFO` | Log level |

More variables (database, Better Auth, token encryption, provider settings) are added in the sessions that introduce them.

## Documentation

- [`PROGRESS.md`](PROGRESS.md) — milestone checklist and session log
- [`AGENTS.md`](AGENTS.md) — repo conventions for contributors/agents
- [`docs/adr/0001-architecture.md`](docs/adr/0001-architecture.md) — architecture decisions
