# OneLine Arcade — Repository Guide

“Type it. Play it. Share it.” A prompt becomes a tiny playable browser game. Everything runs locally at $0; deployment is added later.

## Stack

- **API:** Python 3.15 (`.python-version`), `uv`, FastAPI, Pydantic v2, `pydantic-settings`, httpx, structlog; SQLAlchemy 2 async + Alembic + PostgreSQL (Session 2+)
- **Web:** Next.js 16.5 App Router, React 19, Tailwind v4, shadcn/ui (Session 3+)
- **Auth:** Better Auth in Next.js (email/password + Google + GitHub) with its JWT plugin; FastAPI verifies JWT via cached JWKS and owns no passwords/sessions
- **AI connections:** per-user provider connections; OpenAI API key for now (no OpenAI ChatGPT partner login); providers: OpenAI, Gemini, Anthropic Claude, OpenRouter, OpenCode, Command Code, Cloudflare Workers AI, NVIDIA NIM, custom OpenAI-compatible
- **Secrets:** API keys encrypted per user (AES-256-GCM, env master key); write-only after save, masked display, never logged
- **Usage controls:** token + generation usage records; user-set limits enforced server-side; alerts near limit; hard stop at limit
- **Games:** AI returns a strict `GameSpec` JSON, never code; fixed Next.js Canvas engine renders 4 templates in the browser
- **Evals:** deterministic mock provider in CI/E2E; live eval reports via manual workflow

## Layout

```text
api/                 FastAPI app + tests + (later) evals
  app/               application code
  tests/             pytest suite
.github/workflows/   CI (gitleaks + ruff + mypy + pytest)
docs/adr/            architecture decision records
web/                 Next.js app (Session 3+)
```

## Commands

```powershell
cd api
uv sync --frozen
uv run uvicorn app.main:app --reload

uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
uv run pytest
```

## Conventions & rules

- **Never commit secrets** (`.env`, provider keys, tokens). `.env.example` only.
- **Never log or return provider keys**; tests must prove headers/bodies/DB/logs do not contain them.
- **Auth boundary:** Better Auth owns users/sessions; FastAPI trusts only verified JWT (`sub` = user id).
- **AI output is untrusted:** Pydantic validation + one repair retry; game specs contain enums/numbers/colors only, no HTML/JS/URLs.
- **API keys encrypted at rest** with AES-256-GCM and per-record nonce; only last 4 chars stored/displayed; rotation allowed.
- **Usage limits enforced before provider calls**, never only in the browser.
- **Provider adapter pattern:** one interface, OpenAI-compatible family + Gemini + Anthropic families; mock provider is deterministic for CI.
- **Schema changes via Alembic**; `auth` schema belongs to Better Auth, `public` schema to FastAPI.
- **Workflow:** feature branch → PR → green CI → squash merge → delete branch → pull `main`. Public repo; `main` protected.
- **No cloud spend**; all local tooling works without paid keys (mock provider).
- **Simple English** in docs and commit messages; explain jargon with everyday examples.
