# OneLine Arcade Learning Log

## 2026-12-29 — Session 1: API scaffold + CI

- **Built:** local repo `oneliner-arcade`, `api/` FastAPI app with `pydantic-settings`, `/healthz` reporting `service` + `GIT_SHA`, ruff (lint + format), strict mypy, pytest health/config tests, gitleaks + API CI workflow, README, AGENTS, ADR-001 and the updated Project 3 plan (Better Auth + encrypted per-user AI connections + usage limits/alerts + fixed Canvas game engine).
- **Why:** FastAPI foundation first so later sessions (Postgres, Better Auth JWT verification, provider adapters, game engine) plug into a checked base. We chose a fixed game engine + strict `GameSpec` JSON instead of AI-generated code to remove code-execution risk. Better Auth lives in Next.js and FastAPI only verifies JWTs via JWKS so password/session handling stays in one library. OpenAI ChatGPT partner OAuth is deferred until OpenAI approval; OpenAI supports API key now.
- **What broke / lessons:**
  - uv resolved Python 3.15.2 locally; `pytest` could not import `app` with `uv` package=false until `pythonpath = ["."]` was added to pytest config.
  - FastAPI 0.170 + Starlette 1.11's `TestClient` warned about `httpx` deprecation and asked for `httpx2`; adding `httpx2` as a dev dependency removed the warning.
  - Ruff needed `known-first-party = ["app"]` so local imports sort after third-party imports.
  - `pydantic-settings` reads `GIT_SHA`/`APP_ENV` from env; tests pass `_env_file=None` so a local `.env` never affects test results.
  - On the very first push to a new `main` branch, `gitleaks-action@v3` tried to scan `root^..tip` and failed because the root commit has no parent. Subsequent push/PR runs scan a valid commit range; the initial root commit itself contained only scaffold files and passed the local gitleaks scan.
- **Revision question:** Why does the FastAPI service not need login/password tables, and what does it verify instead? *Because Better Auth owns login and sessions in Next.js; FastAPI verifies the short-lived JWT against Better Auth's JWKS (signature, issuer, audience, expiry) and uses `sub` as the user id.*

## 2026-12-29 — Session 2: PostgreSQL, Alembic, readiness and request logging

- **Built:** `docker-compose.yml` with Postgres 17 (healthcheck + volume), SQLAlchemy 2 async engine (`asyncpg`) + `DeclarativeBase`, Alembic async environment reading `DATABASE_URL` from settings with baseline revision `0001_baseline`, `/readyz` (`SELECT 1`, 503 `not_ready` when DB unavailable, `/healthz` stays DB-free), structlog JSON logging + pure-ASGI `RequestContextMiddleware` that binds/echoes `X-Request-Id` (validated) and logs `http_request` with method/path/status/duration. CI now runs a Postgres service, `alembic upgrade head`, and `RUN_DB_TESTS=1` integration test. 10 tests with Postgres (9 unit + 1 integration skipped by default).
- **Why:** The app needs a real database and safe readiness probe before auth/tables. A pure-ASGI middleware keeps request IDs and structured logs consistent without BaseHTTPMiddleware's streaming/exception quirks. `/healthz` (liveness) must not fail just because the DB is slow; `/readyz` is the DB check used by load balancers.
- **What broke / lessons:**
  - Alembic's template uses `config.set_main_option("sqlalchemy.url", ...)`; `%` in passwords/URLs must be escaped as `%%` or configparser breaks.
  - Ruff B008 rejects `Depends(...)` in a default argument; use `Annotated[AsyncEngine, Depends(get_engine)]` (also better typing).
  - `structlog.contextvars.bound_contextvars` keeps `request_id` attached across `await` calls in the same task and cleans up automatically, so concurrent requests don't leak IDs.
  - Async Postgres connection failures should not leak DSNs or passwords: `/readyz` returns a fixed JSON body and `check_database` swallows the exception (logging comes later via safe fields).
- **Revision question:** What is the difference between `/healthz` and `/readyz`, and what should each return when Postgres is temporarily down? *`/healthz` is liveness: process is up, return 200 without touching the DB. `/readyz` is readiness: check `SELECT 1`; return 503 `not_ready` while DB is unavailable so traffic is not routed to an instance that cannot serve requests.*
