# OneLine Arcade — Repository Guide

“Type it. Play it. Share it.” A prompt becomes a tiny playable browser game. Everything runs locally at $0; deployment is added later.

## Stack

- **API:** Python 3.15 (`.python-version`), `uv`, FastAPI, Pydantic v2, `pydantic-settings`, httpx, structlog; SQLAlchemy 2 async + asyncpg + Alembic + PostgreSQL 17 (Docker Compose locally)
- **Web:** Next.js 16.5 App Router, React 19, Tailwind v4, shadcn/ui (radix-nova style), Lucide, Sonner
- **Auth:** Better Auth 1.7 in Next.js (email/password + optional Google/GitHub) with its JWT plugin (EdDSA keys + JWKS); Drizzle owns the Postgres `auth` schema; FastAPI verifies JWT via cached JWKS + issuer/audience/expiry (`app/auth.py`) and owns no passwords/sessions; Next `src/proxy.ts` guards `/account`
- **AI connections:** per-user provider connections; OpenAI API key for now (no OpenAI ChatGPT partner login); providers: OpenAI, Gemini, Anthropic Claude, OpenRouter, OpenCode, Command Code, Cloudflare Workers AI, NVIDIA NIM, custom OpenAI-compatible
- **Secrets:** API keys encrypted per user (AES-256-GCM, env master key); write-only after save, masked display, never logged
- **Usage controls:** token + generation usage records; user-set limits enforced server-side; alerts near limit; hard stop at limit
- **Games:** AI returns a strict `GameSpec` JSON, never code; fixed Next.js Canvas engine renders 4 templates in the browser
- **Evals:** deterministic mock provider in CI/E2E; live eval reports via manual workflow

## Layout

```text
api/                 FastAPI app + tests + migrations + (later) evals
  app/               application code (config, db, logging, middleware, routes)
    auth.py          Better Auth JWT/JWKS verifier
    game_spec.py     strict Pydantic GameSpec for 4 templates
    game_simulator.py pure-Python playability checks
    prompt_builder.py validated idea -> system/user prompt + JSON schema + repair prompt
    generation.py    provider call -> JSON parse -> GameSpec + simulator -> one repair retry
    providers/       base Provider protocol, MockProvider, common HTTP/error helpers,
                     openai_compatible.py, gemini.py, anthropic.py, registry.py
    crypto.py        AES-256-GCM ConnectionCipher, master key decoding, connection AAD
    models.py        SQLAlchemy Connection model (public.connections)
    connection_store.py  ConnectionStore protocol + SqlConnectionStore
    connections.py   /api/connections CRUD + /test, /api/providers catalog
    deps.py          DB session, connection store, cipher and provider factory deps
  migrations/        Alembic env + versions (public schema; 0001_baseline, 0002_connections)
  tests/             pytest suite
web/                 Next.js 16.5 + Tailwind v4 + shadcn app
  src/app/           pages + /api/auth/[...all] Better Auth route
  src/components/    auth form, site header/footer, shadcn ui/*
  src/lib/           auth.ts, auth-client.ts, auth-schema.ts, db.ts, utils.ts
  drizzle/           Drizzle SQL migration for the Postgres auth schema
  scripts/auth-smoke.ts  end-to-end auth/JWT/JWKS smoke test
docker-compose.yml   Postgres 17 (local dev)
.github/workflows/   CI (gitleaks + API job + web job with Postgres)
docs/adr/            architecture decision records
```

## Commands

```powershell
docker compose up -d postgres

# API
cd api
uv sync --frozen
Copy-Item .env.example .env
uv run alembic upgrade head
uv run uvicorn app.main:app --reload

uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
uv run pytest        # 166 unit tests + 2 skipped Postgres tests
$env:RUN_DB_TESTS = "1"; uv run pytest   # 168 tests incl. real Postgres

# Web
cd ..\web
bun install --frozen-lockfile
Copy-Item .env.example .env.local
bun run db:migrate
bun run dev
# or: bun run build; bun run start -- -p 3000
bun run lint
bun run typecheck
bun run auth:smoke   # with server running on :3000
$env:FASTAPI_URL = "http://127.0.0.1:8000"; bun run auth:smoke   # also checks FastAPI /api/me
```

**Web env (`web/.env.local`):** `DATABASE_URL` (shared Postgres; `postgresql+asyncpg://` normalised), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, optional `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` + `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `API_URL` (default `http://localhost:8000`; Next rewrite `/api/arcade/:path*` → `${API_URL}/api/:path*`). OAuth redirects: `http://localhost:3000/api/auth/callback/github` and `.../google`.

**API env (`api/.env`):** `DATABASE_URL`, `BETTER_AUTH_URL` (must match web `BETTER_AUTH_URL`; used as JWT issuer + audience and JWKS base), `BETTER_AUTH_JWKS_CACHE_SECONDS` (300), `BETTER_AUTH_JWKS_TIMEOUT_SECONDS` (5), `CONNECTIONS_ENCRYPTION_KEY` (base64 or 64-char hex decoding to 32 bytes; local-dev default only — generate a random key for any shared/production environment).

**Auth bridge rules:** FastAPI accepts only `Authorization: Bearer <JWT>` with `alg=EdDSA`, verifies signature via `<BETTER_AUTH_URL>/api/auth/jwks`, checks `iss`/`aud` = `BETTER_AUTH_URL`, requires `exp`/`iat`/`sub`, and returns `401` + `WWW-Authenticate: Bearer` on bad tokens or `503` + `Retry-After: 5` when JWKS is unreachable. `/api/me` is canonical; `/me` is a hidden alias. `src/proxy.ts` uses `auth.api.getSession({ headers: request.headers })` and must stay in sync with protected routes (matcher `/account`, `/account/:path*`).

**Web gotchas:** TypeScript is pinned to 5.9.x because typescript-eslint does not support TS 7 yet (shadcn init pulls TS 7 by default). Better Auth CLI must run without `--adapter/--dialect` so it reads `schemaName: "auth"` and generates `pgSchema("auth")`. Drizzle migration SQL must use `CREATE SCHEMA IF NOT EXISTS "auth"` because Drizzle creates the schema for its own migrations table first. Better Auth state-changing requests with cookies need a matching `Origin` header (smoke script sets it). After sign-out `GET /api/auth/get-session` returns JSON `null`.

## Conventions & rules

- **Never commit secrets** (`.env`, provider keys, tokens). `.env.example` only.
- **Never log or return provider keys**; tests must prove headers/bodies/DB/logs do not contain them.
- **Auth boundary:** Better Auth owns users/sessions; FastAPI trusts only verified JWT (`sub` = user id).
- **AI output is untrusted:** Pydantic validation + one repair retry; game specs contain enums/numbers/colors only, no HTML/JS/URLs. `GameSpec` is an `Annotated[Union[4 models], Field(discriminator="template")]` validated through `TypeAdapter`; models use `extra="forbid"`. Check playability with `simulate_playability()` before accepting. Mock provider must stay deterministic and cover all 4 templates (run `pytest tests/test_mock_provider.py`).
- **API keys encrypted at rest** with AES-256-GCM and per-record nonce; only last 4 chars stored/displayed; rotation allowed.
- **Connections API rules (`app/connections.py`, `app/crypto.py`):** every route filters by `user_id` from the verified JWT and returns `404` for other users' ids. `api_key` is `SecretStr` on input and never returned; responses only carry `api_key_masked` (`••••` + last 4) and `key_last4`. Encryption AAD binds ciphertext to `user_id` + connection id + provider + encryption version (`connection_aad()`), so moved rows fail to decrypt. `provider` is immutable on PATCH; changing `api_key`/`model`/`account_id`/`base_url` resets test status; a label-only edit keeps the key and test status. Duplicate `(user_id, provider, label)` → `409` (also enforced by a DB unique constraint). Validation errors on `api_key` are sanitized in `main.py` (`"Invalid API key."`, input/ctx stripped) — keep this if you add fields. Provider config is validated at create/update through `validate_provider_config()` without network calls. `POST /{id}/test` decrypts in memory, calls the provider factory with `session_id=str(connection.id)` and `max_tokens=16`, saves safe `last_test_*` fields, returns `200` with `ok:false` + `error_code` on provider failure and `409` if the stored key cannot be decrypted.
- **Connection tests:** unit tests inject an in-memory `ConnectionStore` via `app.dependency_overrides[get_connection_store]`, a fake user via `get_current_user`, and `provider_factory`/`connection_cipher` into `create_app(...)`; the Postgres test is skipped unless `RUN_DB_TESTS=1` and cleans up its own rows. Never assert on or store real keys.
- **`ProviderRequest.max_tokens`:** optional per-call output cap; adapters clamp it with `effective_max_tokens()` (1–8192) and fall back to their default when `None`.
- **Usage limits enforced before provider calls**, never only in the browser.
- **Provider adapter pattern:** one `Provider` protocol, `build_provider()` registry with presets for openai/gemini/anthropic/openrouter/opencode/command_code/cloudflare/nvidia/custom; OpenAI-compatible family sends JSON mode where preset enables it; Cloudflare needs Account ID (URL-quoted), custom needs validated http(s) base URL, Command Code routes `claude` models to `/messages` and always sends `CommandCode-Session-Id` (same ID per provider instance). Tests must use `httpx.MockTransport` (never live network).
- **Provider errors:** raise `ProviderError` with fixed safe messages + `code`/`retryable`; never echo upstream response bodies, keys, headers or secret-bearing causes. Keys go only in auth headers, never URLs/bodies/reprs.
- **Generation:** `generate_game()` wraps `build_game_prompt` -> provider -> parse (strip fences) -> `parse_game_spec` -> `simulate_playability` -> at most one `build_repair_prompt` retry; accumulate tokens; provider errors propagate without hidden retry; invalid final output raises `GameGenerationError`.
- **Mypy/ruff gotchas:** don't name an async function parameter `timeout` (ruff ASYNC109); pass `timeout_seconds`; test helpers that call `base_payload()` need `GameTemplate`-typed params, not plain `str`.
- **Schema changes via Alembic**; `auth` schema belongs to Better Auth, `public` schema to FastAPI. Run `alembic upgrade head` from `api/` with `DATABASE_URL` set.
- **Logging:** structlog emits one JSON object per line; request-scoped `request_id` is bound by `RequestContextMiddleware` and echoed in `X-Request-Id` (incoming value accepted only if `[A-Za-z0-9._-]{1,64}`). `/healthz` = liveness (no DB), `/readyz` = readiness (`SELECT 1`, 503 when DB unavailable).
- **Workflow:** feature branch → PR → green CI → squash merge → delete branch → pull `main`. Public repo; `main` protected.
- **No cloud spend**; all local tooling works without paid keys (mock provider).
- **Simple English** in docs and commit messages; explain jargon with everyday examples.
