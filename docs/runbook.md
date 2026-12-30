# OneLine Arcade runbook

How to run, check, debug, back up and recover OneLine Arcade. The app is **local-first today** (Docker Compose Postgres + FastAPI + Next.js). Hosted deployment is Session 18; the health checks, env rules, backup steps and incident playbooks below apply there too. Keep secrets out of chat, logs and git.

## 1. Service map

| Service | Where | Port | Health check | Notes |
|---|---|---|---|---|
| Postgres 17 | `docker compose up -d postgres` (`oneliner-arcade-postgres`, volume `postgres-data`) | 5432 | `pg_isready -U arcade -d arcade` | Schemas `auth` (Better Auth/Drizzle) and `public` (FastAPI/Alembic) |
| FastAPI API | `cd api; uv run uvicorn app.main:app --reload` | 8000 | `GET /healthz` (no DB), `GET /readyz` (`SELECT 1`) | Stateless; owns connections, usage, games, daily/gallery, evals CLI |
| Next.js web | `cd web; bun run dev` or standalone `node .next/standalone/server.js` | 3000 | `GET /` or `GET /gallery` | Better Auth + Drizzle auth migrations + `/api/arcade/*` rewrite to FastAPI |
| External AI providers | OpenAI/Gemini/Anthropic/etc. | 443 | per-connection `POST /api/connections/{id}/test` | Only called with the user's decrypted key per request; never in CI/E2E |

Local disposable Postgres pattern for tests/browser checks: run a throwaway container on port **5433** with `postgres:17`, set `DATABASE_URL` to it, run both migrations, and remove it with `docker rm -f -v` when done. Never delete the existing `oneliner-arcade-postgres` volume.

## 2. Environment variables

**API (`api/.env`):**

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Must be async SQLAlchemy URL: `postgresql+asyncpg://arcade:arcade@localhost:5432/arcade` |
| `BETTER_AUTH_URL` | yes | Must exactly match web's value (`http://localhost:3000` locally). Used as JWT issuer + audience and JWKS base (`<url>/api/auth/jwks`) |
| `CONNECTIONS_ENCRYPTION_KEY` | shared/prod yes | Base64-encoded 32 bytes or 64-char hex. Local dev falls back to a built-in non-secret key; generate with `python -c "import base64,secrets;print(base64.b64encode(secrets.token_bytes(32)).decode())"` |
| `BETTER_AUTH_JWKS_CACHE_SECONDS` | no | Default 300 |
| `BETTER_AUTH_JWKS_TIMEOUT_SECONDS` | no | Default 5 |
| `DB_CONNECT_TIMEOUT_SECONDS` | no | Default 3 |
| `LOG_LEVEL` | no | Default `INFO`; logs are JSON via structlog |
| `APP_ENV`, `GIT_SHA` | no | Display/diagnostics only (`/healthz` returns `version`) |

**Web (`web/.env.local`):**

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | `postgresql://arcade:arcade@localhost:5432/arcade` (web normalises `postgresql+asyncpg://` too) |
| `BETTER_AUTH_SECRET` | shared/prod yes | Long random string (`openssl rand -base64 32`); local fallback exists but never use it in a shared environment |
| `BETTER_AUTH_URL` | yes | `http://localhost:3000` locally; must match API |
| `API_URL` | no | FastAPI base for server-side fetches and `/api/arcade/*` rewrite; default `http://localhost:8000` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | Enables GitHub login when both set; OAuth callback `http://localhost:3000/api/auth/callback/github` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | Enables Google login when both set; callback `.../callback/google` |

**Evals only:** `GEMINI_API_KEY` (or the env name passed to `--api-key-env`) is read in-process for live runs and never written to reports or printed. Manual GitHub workflow uses repository secret `GEMINI_API_KEY` (not configured in this local session).

Never commit `.env`, `.env.local`, real provider keys, tokens or OAuth secrets. `.env.example` files are templates only.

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

## 4. Migrations and database operations

- **API migrations (Alembic, `public` schema):** `cd api; uv run alembic upgrade head` (needs `DATABASE_URL`; use `postgresql+asyncpg://...`). Downgrade one step: `uv run alembic downgrade -1` only on disposable/local data; production rollbacks should prefer forward migrations/restore.
- **Web auth migrations (Drizzle, `auth` schema):** `cd web; bun run db:migrate`. History lives in `drizzle/`.
- Order does not matter (separate schemas); fresh database needs both. CI runs both before E2E.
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
- **Changing `BETTER_AUTH_SECRET`** invalidates Better Auth sessions/keys; old JWTs fail until users sign in again.
- **Cleanup in local tests:** remove only disposable containers (`docker rm -f -v <name>`) and truncate disposable DB rows; never touch `oneliner-arcade-postgres` volume unless intentionally resetting local dev data.

## 5. Logs and observability

- FastAPI emits one JSON line per request: `{"method","path","status_code","duration_ms","event":"http_request","request_id",...}`. It accepts `X-Request-Id` matching `[A-Za-z0-9._-]{1,64}` or generates a UUID, and echoes it on the response. Bodies, prompts and headers are not logged.
- Each request log has `request_id`; grep logs by `request_id` or `path`/`status_code`. Connection test results and usage events are in Postgres, not logs.
- Web logs go to stdout (Next errors/startup). Browser CSP violations appear as console errors/`securitypolicyviolation`; Playwright fails E2E if any CSP violation happens.
- Provider errors are normalized to safe messages/codes (`auth_error`, `config_error`, `bad_request`, `rate_limited`, `timeout`, `upstream_unavailable`, `not_found`, etc.); never echo raw upstream bodies in incident notes.

## 6. Incident playbooks

### API not ready (`/readyz` 503) or web 500s
1. `docker compose ps` — is Postgres healthy? `docker compose logs --tail=80 postgres`.
2. Check API env `DATABASE_URL` points at the right host/port/user (asyncpg URL).
3. `curl /healthz` works but `/readyz` fails → database/auth issue, not app process.
4. Restart Postgres/API; if disk full, free space; restore from backup if corrupted.

### Auth loops, 401s, or 503 on API calls
- 401 from FastAPI while signed in on web: `BETTER_AUTH_URL` mismatch (JWT `iss`/`aud`) or expired JWT (15 min) / stale session. Make both services use the exact same URL (avoid mixing `localhost` and `127.0.0.1`).
- 503 with `Retry-After: 5` from FastAPI means JWKS could not be fetched: check web `/api/auth/jwks` is up and `BETTER_AUTH_URL` reachable from the API process. JWKS cache is 300 s and refreshes on unknown `kid`.
- OAuth login fails: callback URL must match provider settings exactly (`/api/auth/callback/github|google`), both client id + secret present.
- Signup/login returns 403/Origin error: Better Auth state-changing requests require a matching `Origin` header; access the app through `BETTER_AUTH_URL` origin.
- After changing `BETTER_AUTH_SECRET` users must sign in again.

### Generation fails in `/play`
- `429 usage_limit_reached` with `blocked` metrics: user reached a limit in UTC period. Check `/api/usage/summary` or dashboard; `PUT /api/usage/limits` / DELETE to raise/clear; limits are enforced before decrypting the key or calling provider.
- `409` connection/key decryption: re-save the connection (master key changed/corrupt row).
- `400 auth_error/config_error/bad_request/not_found`: wrong key, wrong model id, unsupported base URL/account id. Fix connection config; `POST /api/connections/{id}/test` uses a 16-token request.
- `502 upstream_unavailable/timeout`: provider down/rate limited; retry later or switch model/provider.
- `422 generation_failed`: model output failed validation/playability after one repair retry — safe to retry; details list errors (no raw key).
- `422` prompt validation: idea must be 3-500 chars after whitespace cleanup.

### Daily/gallery looks empty
- Gallery only shows `published` games. Publish from `/dashboard`.
- Daily entries hide when a game is unpublished/removed; republishing restores entries and votes.
- Dates and voting windows are **UTC** (`utc_today`). After 00:00 UTC yesterday is closed; future dates 404. Submissions: one per user per day, only today, only owned published games. Votes: once per game per player; own game rejected with 400.
- Public daily boards are anonymous: after reload the vote button shows neutral even if the vote exists; clicking again toggles it (known limitation).

### E2E or CI failures
- **Web unit:** `cd web; bun run test` (runs `bun test src`; Playwright specs live in `web/e2e` and must not be run by Bun).
- **Playwright locally:** needs both migrations on `DATABASE_URL`, `.next` build, and env `BETTER_AUTH_URL=http://127.0.0.1:3000`; Playwright starts `tests.mock_app` API and standalone web itself. `bunx playwright install chromium` once. Use `E2E_EXTERNAL_SERVERS=1` if you start servers yourself.
- **CI e2e job:** fails in migrations if API gets the web (sync) `DATABASE_URL`; API must use `postgresql+asyncpg://`, web `postgresql://`. Build must have `API_URL=http://127.0.0.1:8000`.
- **Playwright helpers:** E2E uses unique emails + token prompts; single worker keeps daily board deterministic. Tests tolerate extra local rows by scoping selectors to their own cards/tokens. If CI retries after a failure, new users are created each attempt.
- **Axe/CSP failures:** check `playwright-report` artifact / `test-results/*/error-context.md`; fix markup roles, link underlines, focus trap/focus restoration, or update CSP only for same-origin/data:/blob: resources and keep `public.spec.ts` header assertions in sync.
- **Secret scan:** gitleaks scans PR commits; never inline literal key-like strings in tests (use `testProviderKey()`); `.gitleaks.toml` has an exact allowlist for two historical fake E2E strings only.

### Eval gate failures
- **Offline CI gate** must stay deterministic (`MockProvider`): `cd api; uv run python -m evals.run --provider mock --out evals/reports/baseline-offline-mock.json --markdown evals/reports/baseline-offline-mock.md`. If prompt/schema/mock changes alter metrics or cases, regenerate both committed baseline files and verify `tests/test_evals.py::test_committed_offline_baseline_matches_a_fresh_mock_run`. Never edit baselines by hand.
- **Live Gemini run:** needs `GEMINI_API_KEY` in env (exit 2 if missing); the key is never written to reports or printed. Free tier rate-limits bursts — use `--retry-attempts 4 --retry-backoff-seconds 8 --delay-seconds 4` (and `--delay-seconds 2` for slower models). Use relaxed thresholds via flags (`--min-schema 0.9 --min-safety 0.95 --min-template-accuracy 0.8 --max-error-rate 0.1`) when comparing variants; any gate failure exits 1 after writing reports.
- **Prompt variants:** `--prompt-variant baseline|compact|strict`. `baseline` is production; `compact` uses a short field cheat-sheet (fewer tokens, lower schema validity in live tests); `strict` adds a self-check block (higher schema validity, more tokens). Compare reports with `uv run python -m evals.compare --out <md> <reports...>`.
- If live models change behavior, rerun and commit a new dated comparison rather than overwriting historical numbers.

## 7. Deploy checklist (for Session 18; not yet automated)

1. Rotate/generate real `BETTER_AUTH_SECRET` + `CONNECTIONS_ENCRYPTION_KEY`; store only in host/CI secret stores. Keep Postgres backups encrypted.
2. Run API Alembic migrations and web Drizzle migrations **before** switching traffic (use a one-off release step).
3. Build web with production `API_URL`; deploy API (stateless, health `/healthz`/`/readyz`) and web (Vercel or container); set exact shared `BETTER_AUTH_URL` and `API_URL`.
4. Ensure provider OAuth callbacks and CORS/cookie settings use the public origin (HTTPS; HSTS is already sent).
5. Add per-IP edge rate limiting/WAF for public routes (app only enforces per-user generation limits today).
6. Smoke test: `/healthz`, `/readyz`, `/`, `/gallery`, `/daily`, sign-up/login, add masked key + Test, generate a small game, publish, share metadata + OG PNG, daily submit/vote, dashboard alert.
7. Rollback: redeploy previous web/API build; forward-only DB migrations (prefer additive changes) or restore latest backup if data is corrupted. Keep previous encryption/auth secrets available until rotation is verified.

## 8. Known operational limits

- Single Postgres dependency; no Redis/queue by design (generation is synchronous per request, watch provider latency/timeouts at scale).
- Per-user usage limits cover cost control, but there is no global/IP rate limit or CAPTCHA yet — add at the edge before a large public launch.
- Public OG image route is generated on demand; add CDN/cache headers if traffic grows.
- Free provider tiers can rate-limit or change model ids; always verify a model with a tiny call and keep model ids in provider presets configurable.
- No email verification/password reset or automated backups in the local build; add for production.
