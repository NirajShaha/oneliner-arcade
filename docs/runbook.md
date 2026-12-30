# OneLine Arcade runbook

How to run, check, debug, back up and recover OneLine Arcade locally and on its **$0 hosted deployment** (Vercel web + Render API + Neon Postgres 17). Keep secrets out of chat, logs and git.

## 1. Service map

### Local

| Service | Where | Port | Health check | Notes |
|---|---|---|---|---|
| Postgres 17 | `docker compose up -d postgres` (`oneliner-arcade-postgres`, volume `postgres-data`) | 5432 | `pg_isready -U arcade -d arcade` | Schemas `auth` (Better Auth/Drizzle) and `public` (FastAPI/Alembic) |
| FastAPI API | `cd api; uv run uvicorn app.main:app --reload` | 8000 | `GET /healthz` (no DB), `GET /readyz` (`SELECT 1`) | Stateless; owns connections, usage, games, daily/gallery, evals CLI |
| Next.js web | `cd web; bun run dev` or standalone `node .next/standalone/server.js` | 3000 | `GET /` or `GET /gallery` | Better Auth + Drizzle auth migrations + `/api/arcade/*` rewrite to FastAPI |
| External AI providers | OpenAI/Gemini/Anthropic/etc. | 443 | per-connection `POST /api/connections/{id}/test` | Only called with the user's decrypted key per request; never in CI/E2E |

### Hosted (free tier, no card)

| Service | Where | URL | Health check | Notes |
|---|---|---|---|---|
| Web | Vercel Hobby project `oneliner-arcade` (`prj_hRvuqE2XeZ37MIoN7v3HMtEiTdjc`, Root Directory `web`) | **https://oneliner-arcade.vercel.app** | `GET /`, `GET /api/health` | Next.js standalone build; auto-deploys `main`; production env vars only in Vercel Production |
| API | Render free Docker web service `oneliner-arcade-api` (`srv-dcq759h42hec73aoevrg`, Singapore, root `api`) | **https://oneliner-arcade-api.onrender.com** | `GET /healthz`, `GET /readyz` | Stateless; sleeps after 15 min idle (~30-60 s cold start); `alembic upgrade head` on boot; API deploys are triggered by Deploy workflow POSTing `RENDER_DEPLOY_HOOK_URL` on `api/` changes |
| Postgres 17 | Neon project `oneliner-arcade` (`shiny-dream-52146875`, `aws-ap-southeast-1`, free org) | connection string only in hosts/env | via API `/readyz` | One database for `auth` + `public` schemas; free compute scales to zero when idle |
| CI | GitHub Actions `.github/workflows/ci.yml` | repo Actions | 5 jobs | gitleaks, API, web, E2E, Docker image builds |
| CD | GitHub Actions `.github/workflows/deploy.yml` + `scripts/smoke-live.ts` | repo Actions | Render deploy hook + commit SHA wait + 16-check live smoke | Runs on push `main` or manual dispatch; needs repo secret `RENDER_DEPLOY_HOOK_URL` for API deploys |

Local disposable Postgres pattern for tests/browser checks: run a throwaway container on port **5433** with `postgres:17`, set `DATABASE_URL` to it, run both migrations, and remove it with `docker rm -f -v` when done. Never delete the existing `oneliner-arcade-postgres` volume.

## 2. Environment variables

**API (`api/.env`):**

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Async SQLAlchemy URL locally. Hosted `postgresql://`/`postgres://` URLs with `sslmode`/`channel_binding` (Neon) are auto-normalized to `postgresql+asyncpg://...?ssl=...` by `Settings` |
| `BETTER_AUTH_URL` | yes | Must exactly match web's value (`http://localhost:3000` locally, `https://oneliner-arcade.vercel.app` hosted). Used as JWT issuer + audience and default JWKS base (`<url>/api/auth/jwks`) |
| `BETTER_AUTH_JWKS_URL` | no | Optional internal JWKS base; Docker Compose sets `http://web:3000` so the API container reaches web while JWT `iss`/`aud` stay public. Hosted Render uses `BETTER_AUTH_URL` directly |
| `CONNECTIONS_ENCRYPTION_KEY` | shared/prod yes | Base64-encoded 32 bytes or 64-char hex. `APP_ENV=production` refuses to start with the built-in dev fallback. Generate with `python -c "import base64,secrets;print(base64.b64encode(secrets.token_bytes(32)).decode())"` |
| `BETTER_AUTH_JWKS_CACHE_SECONDS` | no | Default 300 |
| `BETTER_AUTH_JWKS_TIMEOUT_SECONDS` | no | Default 5 |
| `DB_CONNECT_TIMEOUT_SECONDS` | no | Default 3 |
| `LOG_LEVEL` | no | Default `INFO`; logs are JSON via structlog |
| `APP_ENV`, `GIT_SHA` | no | `APP_ENV=production` on Render. `GIT_SHA` defaults to `RENDER_GIT_COMMIT` in the container entrypoint and is returned as `/healthz` `version` |

**Web (`web/.env.local`):**

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | `postgresql://arcade:arcade@localhost:5432/arcade` (web normalises `postgresql+asyncpg://` too); hosted uses the Neon connection string in Vercel Production |
| `BETTER_AUTH_SECRET` | shared/prod yes | Long random string (`openssl rand -base64 32`); local fallback exists but never use it in a shared environment; hosted value lives only in Vercel Production |
| `BETTER_AUTH_URL` | yes | `http://localhost:3000` locally, `https://oneliner-arcade.vercel.app` hosted; must match API |
| `API_URL` | no | FastAPI base for server-side fetches and `/api/arcade/*` rewrite; default `http://localhost:8000`, hosted `https://oneliner-arcade-api.onrender.com`. **Baked into Next rewrites at build time** - change and redeploy |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | Enables GitHub login when both set; OAuth callback `http://localhost:3000/api/auth/callback/github` locally, `https://oneliner-arcade.vercel.app/api/auth/callback/github` hosted. Not configured on the live demo |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | Enables Google login when both set; callback `.../callback/google` |

**Compose `prod` env (repo-root `.env`, template `.env.prod.example`):** `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `CONNECTIONS_ENCRYPTION_KEY`, optional `GIT_SHA`. `vercel-build.mjs` reads Vercel's `VERCEL_ENV` (only `production` runs Drizzle migrations).

**Hosted env stores:** Vercel Production holds `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `API_URL`, plus the live OAuth Secrets `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; Render holds `APP_ENV=production`, `LOG_LEVEL=INFO`, `DATABASE_URL` (asyncpg form), `BETTER_AUTH_URL`, `CONNECTIONS_ENCRYPTION_KEY` (no OAuth vars needed). GitHub Actions holds no app/database secrets; `deploy.yml` only needs the public URLs.

**Evals only:** `GEMINI_API_KEY` (or the env name passed to `--api-key-env`) is read in-process for live runs and never written to reports or printed. Manual GitHub workflow uses repository secret `GEMINI_API_KEY` (not configured in this local session; live runs were executed locally).

Never commit `.env`, `.env.local`, `.env.prod`, real provider keys, tokens or OAuth secrets. `.env.example` and `.env.prod.example` are placeholders only. Live secrets were generated locally and written directly to host env stores - never printed or committed.

## 3. Start, stop and smoke-check locally

```powershell
# 1) Postgres
docker compose up -d postgres
docker compose ps                       # wait for healthy

# 2) API (terminal 1)
cd api
uv sync --frozen
Copy-Item .env.example .env
uv run alembic upgrade head
uv run uvicorn app.main:app --reload

# 3) Web (terminal 2)
cd web
bun install --frozen-lockfile
Copy-Item .env.example .env.local       # fill BETTER_AUTH_SECRET + BETTER_AUTH_URL
bun run db:migrate
bun run dev
```

Smoke checks:

```powershell
curl.exe -s http://127.0.0.1:8000/healthz             # {"status":"ok","service":"oneliner-arcade-api","version":"dev"}
curl.exe -s http://127.0.0.1:8000/readyz              # {"status":"ready","database":"ok",...}; 503 if DB down
curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:3000/       # 200
curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:3000/api/auth/jwks  # 200 JSON keys
curl.exe -s -o NUL -w "%{http_code}" http://127.0.0.1:8000/api/me # 401 + WWW-Authenticate: Bearer without token
```

Stop: Ctrl+C each dev server, then `docker compose stop postgres` (add `down` to stop/remove the container; keep the named volume unless you intentionally wipe data).

### Standalone production-style local run

```powershell
cd web
bun run build
Copy-Item -Recurse -Force .next\static .next\standalone\.next\static
$env:DATABASE_URL="postgresql://arcade:arcade@localhost:5432/arcade"
$env:BETTER_AUTH_URL="http://127.0.0.1:3000"
$env:BETTER_AUTH_SECRET="<secret>"
$env:API_URL="http://127.0.0.1:8000"
$env:PORT="3000"; $env:HOSTNAME="127.0.0.1"
node .next/standalone/server.js
```

Build with `API_URL` set to the target API: Next rewrites are compiled at build time. If you change `API_URL`, rebuild.

### Production-style container stack (Compose `prod`)

```powershell
Copy-Item .env.prod.example .env   # fill fresh random BETTER_AUTH_SECRET + CONNECTIONS_ENCRYPTION_KEY (never commit .env)
docker compose --profile prod up --build -d
docker compose --profile prod ps   # postgres healthy, api healthy, web-migrate exited 0, web running
bun scripts/smoke-live.ts          # 16 checks against http://localhost:3000 + http://localhost:8000
docker compose --profile prod down # stops/removes containers; postgres-data volume is kept
```

What runs: `api` builds `api/Dockerfile`, its entrypoint applies Alembic migrations and starts uvicorn; `web-migrate` builds the web `migrate` stage and runs `bun run db:migrate` once; `web` builds the standalone Next server with build arg + runtime `API_URL=http://api:8000`. The API container uses `BETTER_AUTH_JWKS_URL=http://web:3000` for internal JWKS fetches while `BETTER_AUTH_URL=http://localhost:3000` stays the JWT issuer/audience.

**Local gotcha:** if the existing local Postgres volume already has Better Auth `auth.jwks` rows encrypted with a different `BETTER_AUTH_SECRET`, sign-up/get-session returns 500 `Failed to decrypt private key`. Use the same secret as that data, clear `auth.jwks` on the disposable DB, or use a fresh database/volume; on hosted Neon the DB starts fresh with the generated secret.

### Hosted deployment check

```powershell
curl.exe -s https://oneliner-arcade-api.onrender.com/readyz
curl.exe -s https://oneliner-arcade.vercel.app/api/health
$env:SMOKE_WEB_URL="https://oneliner-arcade.vercel.app"
$env:SMOKE_API_URL="https://oneliner-arcade-api.onrender.com"
$env:EXPECTED_SHA="<git sha>"   # optional; checks /healthz version and /api/health commit match
bun scripts/smoke-live.ts
```

First request after 15 min idle may need ~30-60 s while Render wakes; Neon free compute may also resume on the first query.

## 4. Migrations and database operations

- **API migrations (Alembic, `public` schema):** `cd api; uv run alembic upgrade head` (needs `DATABASE_URL`; use `postgresql+asyncpg://...`). Downgrade one step: `uv run alembic downgrade -1` only on disposable/local data; production rollbacks should prefer forward migrations/restore. **Hosted:** `api/docker-entrypoint.sh` runs `alembic upgrade head` on every Render boot before uvicorn accepts requests; migrations are idempotent (no-op when current) and must stay additive/forward-only.
- **Web auth migrations (Drizzle, `auth` schema):** `cd web; bun run db:migrate`. History lives in `drizzle/`. **Hosted:** `web/scripts/vercel-build.mjs` runs `bun run db:migrate` before `bun run build` only when `VERCEL_ENV=production` and `DATABASE_URL` is set; Vercel preview builds skip migrations. Compose `prod` runs the one-shot `web-migrate` service before web starts.
- Order does not matter (separate schemas); fresh database needs both. CI runs both before E2E and tests.
- **Hosted backup/restore:** Neon's console offers branch/restore features subject to the free plan limits; no automated backup job is configured in this repo. For an ad-hoc logical dump, run `pg_dump` from a machine with `pg_dump` using the Neon connection string stored in an env var (never paste it in chat or commit dumps); test restores on a Neon branch rather than overwriting the production branch. Dumps contain encrypted provider keys, prompts and user emails - treat as sensitive and encrypt at rest.
- **Backup (local):**
  ```powershell
  docker exec oneliner-arcade-postgres pg_dump -U arcade -d arcade --format=custom --file=/tmp/arcade.dump
  docker cp oneliner-arcade-postgres:/tmp/arcade.dump .\arcade-backup.dump
  ```
  Or plain SQL: `docker compose exec -T postgres pg_dump -U arcade arcade > arcade-backup.sql`.
- **Restore (disposable or empty DB only; confirm before destroying data):** `docker compose exec -T postgres psql -U arcade arcade < arcade-backup.sql` (plain) or `pg_restore -U arcade -d arcade --clean --if-exists /tmp/arcade.dump` (custom).
- **Useful read-only queries:**
  ```sql
  SELECT count(*) AS users FROM auth."user";
  SELECT status, count(*) FROM public.games GROUP BY status;
  SELECT count(*) FROM public.connections;
  SELECT date, theme, active FROM public.daily_themes ORDER BY date DESC LIMIT 5;
  SELECT status, count(*) FROM public.usage_events GROUP BY status;
  ```
- **Encryption key rotation:** `CONNECTIONS_ENCRYPTION_KEY` decrypts every stored provider key. Replacing it makes existing connection rows fail with `DecryptionError` (`409` on generation/test) until users delete and re-save connections. To rotate safely you need a re-encryption script that decrypts with the old key and re-encrypts with the new key in one transaction (not implemented yet; keep the old key safe until then). Losing the key makes provider keys unrecoverable — that is intentional; users re-enter keys.
- **Changing `BETTER_AUTH_SECRET`** invalidates Better Auth sessions/keys; old JWTs fail until users sign in again. Better Auth encrypts its stored JWKS private key with this secret, so changing it requires clearing `auth.jwks` rows (or using a fresh database) as well as updating the Vercel Production env and redeploying. Keep the old secret available until the switch is verified.
- **Cleanup in local tests:** remove only disposable containers (`docker rm -f -v <name>`) and truncate disposable DB rows; never touch `oneliner-arcade-postgres` volume unless intentionally resetting local dev data.

## 5. Logs and observability

- FastAPI emits one JSON line per request: `{"method","path","status_code","duration_ms","event":"http_request","request_id",...}`. It accepts `X-Request-Id` matching `[A-Za-z0-9._-]{1,64}` or generates a UUID, and echoes it on the response. Bodies, prompts and headers are not logged.
- Each request log has `request_id`; grep logs by `request_id` or `path`/`status_code`. Connection test results and usage events are in Postgres, not logs.
- Web logs go to stdout (Next errors/startup). Browser CSP violations appear as console errors/`securitypolicyviolation`; Playwright fails E2E if any CSP violation happens.
- **Hosted:** Render dashboard `oneliner-arcade-api` logs/events (build, deploy, runtime; structured JSON API logs; no bodies/prompts/headers), Vercel project `oneliner-arcade` deployment + function logs, GitHub Actions `Deploy` run logs (poll output shows only `/healthz` and `/api/health` JSON), and Neon console monitoring/query stats. No Sentry/uptime monitor is configured for this project; the Deploy workflow is deploy-time verification, not continuous monitoring.
- `/api/health` (web) returns `{ "status": "ok", "commit": "<sha>" }` and is the deploy commit probe; API `/healthz` returns `version` = Render `RENDER_GIT_COMMIT` (via `GIT_SHA`).
- Provider errors are normalized to safe messages/codes (`auth_error`, `billing_error` for HTTP 402, `config_error`, `bad_request`, `rate_limited`, `timeout`, `upstream_unavailable`, `not_found`, etc.); never echo raw upstream bodies in incident notes. OpenCode's API endpoint is pay-as-you-go for external clients: HTTP 402 means the OpenCode Console account has no credits/active billing plan (free models/Go are for OpenCode's own clients; Go requires a coding-agent user agent + session ID). Add credits or use a different provider.

## 6. Incident playbooks

### API not ready (`/readyz` 503) or web 500s
1. `docker compose ps` — is Postgres healthy? `docker compose logs --tail=80 postgres`.
2. Check API env `DATABASE_URL` points at the right host/port/user (asyncpg URL).
3. `curl /healthz` works but `/readyz` fails → database/auth issue, not app process.
4. Restart Postgres/API; if disk full, free space; restore from backup if corrupted.

### Auth loops, 401s, or 503 on API calls
- 401 from FastAPI while signed in on web: `BETTER_AUTH_URL` mismatch (JWT `iss`/`aud`) or expired JWT (15 min) / stale session. Make both services use the exact same URL (avoid mixing `localhost` and `127.0.0.1`).
- 503 with `Retry-After: 5` from FastAPI means JWKS could not be fetched: check web `/api/auth/jwks` is up and `BETTER_AUTH_URL` reachable from the API process. JWKS cache is 300 s and refreshes on unknown `kid`.
- OAuth login fails: callback URL must match provider settings exactly (`/api/auth/callback/github|google`), both client id + secret present. Live callbacks are `https://oneliner-arcade.vercel.app/api/auth/callback/github` and `https://oneliner-arcade.vercel.app/api/auth/callback/google` (configured as Vercel Production Secrets). To verify initiation without logging in, `POST /api/auth/sign-in/social` with `{"provider":"github","callbackURL":"/account"}` returns a `github.com/login/oauth/authorize` URL with the expected `redirect_uri`; same for `google` (`accounts.google.com`). A provider `redirect_uri_mismatch` page means the provider console callback differs (e.g., `localhost` or trailing slash). After adding/changing OAuth env vars, redeploy Vercel.
- Signup/login returns 403/Origin error: Better Auth state-changing requests require a matching `Origin` header; access the app through `BETTER_AUTH_URL` origin.
- After changing `BETTER_AUTH_SECRET` users must sign in again.

### Generation fails in `/play`
- `429 usage_limit_reached` with `blocked` metrics: user reached a limit in UTC period. Check `/api/usage/summary` or dashboard; `PUT /api/usage/limits` / DELETE to raise/clear; limits are enforced before decrypting the key or calling provider.
- `409` connection/key decryption: re-save the connection (master key changed/corrupt row).
- `400 auth_error/config_error/bad_request/not_found/billing_error`: wrong key, wrong model id, unsupported base URL/account id, or provider account needs credits/billing (HTTP 402). Fix connection config or top up the provider; `POST /api/connections/{id}/test` uses a tiny JSON request with a 1024-token output cap (enough for reasoning models; an empty answer with finish_reason length means the provider used the whole cap on reasoning - raise the cap if needed).
- `502 upstream_unavailable/timeout`: provider down/rate limited; retry later or switch model/provider.
- `502 invalid_response` / "returned an empty answer (output token limit reached)": a reasoning model spent the whole output cap on hidden reasoning (FreeAI `auto/coding:free` did this at the old 2500 generation / 16 test caps). OpenAI-compatible generation now defaults to `max_tokens=8192` and connection test to 1024; if a provider still returns length-only output, raise its budget or use a faster model route (`auto/chat:free`).
- `422 generation_failed`: model output failed validation/playability after one repair retry - safe to retry; details list errors (no raw key).
- `422` prompt validation: idea must be 3-500 chars after whitespace cleanup.

### Daily/gallery looks empty
- Gallery only shows `published` games. Publish from `/dashboard`.
- Daily entries hide when a game is unpublished/removed; republishing restores entries and votes.
- Dates and voting windows are **UTC** (`utc_today`). After 00:00 UTC yesterday is closed; future dates 404. Submissions: one per user per day, only today, only owned published games. Votes: once per game per player; own game rejected with 400.
- Public daily boards are anonymous: after reload the vote button shows neutral even if the vote exists; clicking again toggles it (known limitation).

### Hosted deployment (Vercel / Render / Neon) issues
- **Deploy workflow stuck or failed:** check the Render service events (`oneliner-arcade-api`) and Vercel deployment list for `oneliner-arcade`. The workflow is path-aware: changes under `api/` make it poll API `/healthz` up to 15 minutes for the pushed SHA; changes under `web/` make it poll web `/api/health` up to 10 minutes for the pushed SHA; folders that did not change only get a health check (Render ignores docs-only pushes because its root dir is `api/`). Then it runs `smoke-live.ts` with separate `EXPECTED_API_SHA`/`EXPECTED_WEB_SHA`. Re-run it from GitHub Actions (`workflow_dispatch` runs health checks + smoke without exact-SHA waits). If `/api/health` still reports an old commit, Vercel did not deploy the push: inspect its build logs (most common causes: a failed `db:migrate` step in production build, missing production env var, or Next build error). If `/healthz` reports an old version or 502, Render's Docker build or startup failed: check Render build logs (uv lockfile install, Dockerfile) and runtime logs (Alembic error, missing `CONNECTIONS_ENCRYPTION_KEY`, Neon URL problem).
- **First request slow / 502 / 503 after idle:** Render free web services sleep after 15 minutes and Neon free compute scales to zero. The first request can take ~30-60 s; retry once or check `https://oneliner-arcade-api.onrender.com/healthz` in a browser. If `/healthz` is 200 but `/readyz` is 503, the API cannot reach Postgres (Neon project paused/limit or wrong `DATABASE_URL`); verify the Neon project is active and the Render env URL is set (normalization is automatic). If Render logs show a crash loop, check env vars and redeploy.
- **Hosted auth 401/503 (`/api/arcade/me`):** `BETTER_AUTH_URL` must be exactly `https://oneliner-arcade.vercel.app` on **both** Render and Vercel; FastAPI fetches JWKS from `<BETTER_AUTH_URL>/api/auth/jwks` over the public internet. If `/api/auth/jwks` is up but FastAPI returns `503 Retry-After: 5`, check Render outbound connectivity/logs; JWKS cache is 300 s and refreshes on unknown `kid`. Vercel preview deployments (`*.vercel.app` preview URLs) do not have production env vars and are build-only - use the production URL.
- **Changing env vars on Render:** use the Render dashboard (or MCP `update_environment_variables`) and let it redeploy; the new env takes effect on the next deploy/boot. On Vercel, changing `API_URL` requires a redeploy because Next rewrites are baked at build time; `BETTER_AUTH_SECRET`/`DATABASE_URL` changes take effect on the next deployment.
- **Rollback:** Render dashboard → service `oneliner-arcade-api` → Deploys → roll back/redeploy the previous working deploy; Vercel dashboard → project `oneliner-arcade` → Deployments → promote/roll back to the previous production deployment. Database migrations are forward-only: deploy additive fixes, or restore a Neon branch if data is corrupted. Keep the previous encryption/auth secrets until the rollback/rotation is verified.
- **Synthetic smoke users:** each live smoke run signs up one `smoke+<timestamp>-<random>@example.com` user and creates/deletes a fake connection. Harmless rows accumulate in `auth.user`; clean up with Neon SQL if desired (`DELETE FROM auth.user WHERE email LIKE 'smoke+%@example.com'` cascades to `auth.session`/`auth.account`, while public rows are not FK-linked to auth users; confirm the filter first).

### E2E or CI failures
- **Web unit:** `cd web; bun run test` (runs `bun test src`; Playwright specs live in `web/e2e` and must not be run by Bun).
- **Playwright locally:** needs both migrations on `DATABASE_URL`, `.next` build, and env `BETTER_AUTH_URL=http://127.0.0.1:3000`; Playwright starts `tests.mock_app` API and standalone web itself. `bunx playwright install chromium` once. Use `E2E_EXTERNAL_SERVERS=1` if you start servers yourself.
- **CI e2e job:** fails in migrations if API gets the web (sync) `DATABASE_URL`; API must use `postgresql+asyncpg://`, web `postgresql://`. Build must have `API_URL=http://127.0.0.1:8000`.
- **Playwright helpers:** E2E uses unique emails + token prompts; single worker keeps daily board deterministic. Tests tolerate extra local rows by scoping selectors to their own cards/tokens. If CI retries after a failure, new users are created each attempt.
- **Axe/CSP failures:** check `playwright-report` artifact / `test-results/*/error-context.md`; fix markup roles, link underlines, focus trap/focus restoration, or update CSP only for same-origin/data:/blob: resources and keep `public.spec.ts` header assertions in sync.
- **Secret scan:** gitleaks scans PR commits; never inline literal key-like strings in tests (use `testProviderKey()`); `.gitleaks.toml` has an exact allowlist only for two historical fake E2E strings and two removed local-dev/test base64 constants (never real secrets).

### Eval gate failures
- **Offline CI gate** must stay deterministic (`MockProvider`): `cd api; uv run python -m evals.run --provider mock --out evals/reports/baseline-offline-mock.json --markdown evals/reports/baseline-offline-mock.md`. If prompt/schema/mock changes alter metrics or cases, regenerate both committed baseline files and verify `tests/test_evals.py::test_committed_offline_baseline_matches_a_fresh_mock_run`. Never edit baselines by hand.
- **Live Gemini run:** needs `GEMINI_API_KEY` in env (exit 2 if missing); the key is never written to reports or printed. Free tier rate-limits bursts — use `--retry-attempts 4 --retry-backoff-seconds 8 --delay-seconds 4` (and `--delay-seconds 2` for slower models). Use relaxed thresholds via flags (`--min-schema 0.9 --min-safety 0.95 --min-template-accuracy 0.8 --max-error-rate 0.1`) when comparing variants; any gate failure exits 1 after writing reports.
- **Prompt variants:** `--prompt-variant baseline|compact|strict`. `baseline` is production; `compact` uses a short field cheat-sheet (fewer tokens, lower schema validity in live tests); `strict` adds a self-check block (higher schema validity, more tokens). Compare reports with `uv run python -m evals.compare --out <md> <reports...>`.
- If live models change behavior, rerun and commit a new dated comparison rather than overwriting historical numbers.

## 7. Hosted deployment and CD (Session 18)

### Hosted resources

| Piece | Provider / id | Notes |
|---|---|---|
| Web | Vercel Hobby `oneliner-arcade` (`prj_hRvuqE2XeZ37MIoN7v3HMtEiTdjc`), Root Directory `web` | https://oneliner-arcade.vercel.app; `web/vercel.json` build/install commands; auto-deploys `main` |
| API | Render free Docker web service `oneliner-arcade-api` (`srv-dcq759h42hec73aoevrg`), Singapore, root `api` | https://oneliner-arcade-api.onrender.com; health check `/healthz`; sleeps after 15 min idle; deploys via Render deploy hook POSTed by Deploy workflow (`RENDER_DEPLOY_HOOK_URL` GitHub secret) |
| Database | Neon free Postgres 17 project `oneliner-arcade` (`shiny-dream-52146875`), `aws-ap-southeast-1` | One database for `auth` + `public` schemas; compute scales to zero when idle |
| Docker images | `api/Dockerfile`, `web/Dockerfile` | Built in CI `docker` job and tested locally with Compose `prod` |
| CD | `.github/workflows/deploy.yml` | On push `main` / manual: POST Render deploy hook for `api/` changes, wait for changed-service commit SHA, then live smoke; needs `RENDER_DEPLOY_HOOK_URL` repo secret |

Secrets: generated locally (32 random bytes base64 for `BETTER_AUTH_SECRET` and `CONNECTIONS_ENCRYPTION_KEY`), written only to Render/Vercel env stores and never committed or printed. GitHub repo secret **`RENDER_DEPLOY_HOOK_URL`** is used by Deploy to trigger API deploys on `api/` changes: Render dashboard → service `oneliner-arcade-api` → Settings → Deploy Hook → create/copy URL → GitHub repo Settings → Secrets and variables → Actions → New repository secret `RENDER_DEPLOY_HOOK_URL`. Without it the workflow only warns and relies on Render auto-deploy (which may not fire when the service was created from a Git URL rather than the Render GitHub App). The optional `GEMINI_API_KEY` repo secret for `.github/workflows/eval-live.yml` is still unset.

### How a deploy flows

1. Open PR → CI runs 5 jobs: Secret scan (gitleaks), API (ruff/mypy/pytest 283 + offline eval gate), Web (lint/typecheck/205 tests/build/auth smoke), E2E (Playwright 8 + axe/CSP), Docker images build. First four are required checks on `main`; Docker build is advisory.
2. Squash merge to `main` → Vercel auto-deploys the web project (production build runs `bun run db:migrate` first via `vercel-build.mjs` then `next build`). For the API, `deploy.yml` POSTs `RENDER_DEPLOY_HOOK_URL` when `api/` changed; Render builds the Docker image (entrypoint runs `alembic upgrade head` then uvicorn). Render's Git URL service does not receive GitHub push webhooks automatically, so the hook is the reliable trigger (if auto-deploy is also enabled once GitHub integration is connected, a duplicate build is harmless).
3. `deploy.yml` is path-aware (`fetch-depth: 0`, diff against `github.event.before`): if `api/` changed it triggers the Render deploy hook, then polls `https://oneliner-arcade-api.onrender.com/healthz` until `version == GITHUB_SHA` (60 attempts × ~15 s); if `web/` changed it polls `https://oneliner-arcade.vercel.app/api/health` until `commit == GITHUB_SHA` (40 attempts × ~15 s); unchanged services only need a health check (docs-only pushes do not deploy Render). Then it runs `bun scripts/smoke-live.ts` with `EXPECTED_API_SHA`/`EXPECTED_WEB_SHA` for the changed services. Manual dispatch runs health checks + smoke without exact-SHA waits.
4. Live smoke (16 checks): API `/healthz`, `/readyz`, 401 guard; web `/`, `/gallery`, `/daily`, `/login`, `/register`, `/engine`, `/icon.svg`; CSP (no `unsafe-eval`), HSTS, X-Frame-Options DENY, nosniff; Better Auth JWKS; Next rewrites → FastAPI (gallery/daily/leaderboard + 401 guard); sign-up → session → JWT → FastAPI `/api/arcade/me`; provider catalog (9); encrypted connection create → masked → delete; usage summary.

### First live deploy record (30 Dec 2026)

- Commit `a567821bffaeb70a64fbf756ab2c45540836f944` (Session 18 feature PR #37) deployed live; **Deploy workflow #1 passed** and **CI #79 passed** on `main`.
- `scripts/smoke-live.ts` passed **16/16 checks** against the hosted URLs (run locally and in the Deploy workflow).
- Post-deploy follow-ups: PR #41 (`ae64d13`) mapped HTTP 402 to `billing_error` with a clear message and changed the connection-test prompt to JSON - tests **276 unit + 7 Postgres = 283**; Render did not auto-deploy the Git URL service on `api/` changes, so the deploy was triggered manually and PR #42 adds `RENDER_DEPLOY_HOOK_URL` hook support to `deploy.yml` - **Deploy #5 + CI #87 green** on `ae64d13`.
- Local verification before merge: API **276 unit + 7 Postgres = 283**; web **205** unit/component tests; Playwright **8**; Docker builds (API `559 MB`, web `301 MB`); Compose `prod` stack + live smoke **16/16**.
- Honest scope: live smoke creates a synthetic user and fake connection (create/delete) and does **not** call a real AI provider. The full BYOK generation → publish → share/OG → daily vote flow is covered by local MockProvider E2E and earlier local browser checks. To verify on the live demo, sign in on the web URL, add your own provider key under `/play` → AI Connections, Test it, generate a game, publish, open the share page/OG image, like/remix, submit/vote on `/daily`, and set a usage limit/alert in `/dashboard`.

### Rollback and rotation

- **Rollback:** Vercel dashboard → `oneliner-arcade` → Deployments → promote/roll back to the previous production deployment; Render dashboard → `oneliner-arcade-api` → Deploys → roll back/redeploy the previous deploy. Migrations are forward-only: ship additive fixes or restore a Neon branch if data is corrupted. Keep previous secrets until rollback is verified.
- **Rotate `CONNECTIONS_ENCRYPTION_KEY`:** requires re-encrypting stored connections (no script yet; users re-save keys). Update the Render env var and redeploy; old rows fail with safe 409 until re-saved.
- **Rotate `BETTER_AUTH_SECRET`:** update the Vercel env var, clear `auth.jwks` rows (or fresh DB; Better Auth encrypts its JWKS private key with the secret), redeploy; sessions invalidate and users sign in again.
- **Cost guardrails:** stay on free plans only; do not create paid Render/Vercel/Neon resources or custom domains without owner approval. No paid monitoring/backups configured.

## 8. Known operational limits

- Single Postgres dependency; no Redis/queue by design (generation is synchronous per request, watch provider latency/timeouts at scale).
- **Free-tier hosting:** Render API sleeps after 15 min idle (~30-60 s cold start), Neon free compute scales to zero, Render free instances have 512 MB RAM and shared CPU, and Render/Vercel/Neon free tiers have usage limits. Not sized for public launch traffic; move to a paid instance or add rate limits/caching before promoting widely.
- Per-user usage limits cover cost control, but there is no global/IP rate limit, WAF or CAPTCHA yet - add at the edge before a large public launch.
- Public OG image route is generated on demand; add CDN/cache headers if traffic grows.
- Free provider tiers can rate-limit or change model ids; always verify a model with a tiny call and keep model ids in provider presets configurable.
- No email verification/password reset/MFA, no self-service account deletion/export, no automated backup schedule, no continuous uptime/error monitoring (no Sentry for OneLine Arcade). GitHub and Google OAuth login are configured for the production origin only (callbacks above); Vercel preview deployments lack production OAuth secrets. Add the missing account/ops features before a real public launch.
- The live smoke test does not call any AI provider (BYOK only, no server-owned key); real-provider generation is verified manually with a user key and locally with MockProvider E2E.
- Vercel preview deployments do not have production secrets and are build-only; use the production domain for real testing.
