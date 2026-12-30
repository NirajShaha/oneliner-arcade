# ADR-0008: Deployment - Docker images, managed Postgres, Vercel web and Render API

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Session 18 moves OneLine Arcade from local development to a public, $0 demo:
two Next.js/FastAPI services plus Postgres, migrations before traffic, generated
secrets outside git, a repeatable container path for local production testing,
and a deploy pipeline that waits for the new commit and runs a live smoke test.
The app is a monorepo (`api/` Python/FastAPI, `web/` Next.js 16.5 standalone)
and stores both Better Auth (`auth` schema) and app data (`public` schema) in
one Postgres database.

## Decisions

1. **Hosting split (all free tiers, no card):**
   - **Neon** hosts Postgres 17 (`aws-ap-southeast-1`). Neon gives one connection
     string usable by both services; free compute scales to zero when idle.
   - **Render** hosts the FastAPI API as a Docker web service built from
     `api/Dockerfile` (root dir `api`, health check `/healthz`, free plan,
     Singapore region). Render free web services sleep after 15 minutes idle and
     wake on the next request. Deploys are triggered by Deploy workflow POSTing
     the service's deploy hook (`RENDER_DEPLOY_HOOK_URL` GitHub secret) when
     `api/` changes because the service was created from a Git URL and does not
     get GitHub push webhooks automatically.
   - **Vercel** hosts the Next.js web app with Root Directory `web` and
     `output: "standalone"`. Vercel builds from `web/vercel.json` and auto-deploys
     `main`.
   - **Why not all-in-one:** Vercel functions are a poor fit for synchronous
     multi-second provider generation and async SQLAlchemy pools; Render runs
     the real stateless FastAPI container and Vercel is the natural Next.js host.
2. **API container (`api/Dockerfile`):** `python:3.15-slim`, `uv sync --frozen
   --no-dev` from `uv.lock`, non-root `app` user, and a tiny
   `docker-entrypoint.sh` that derives `GIT_SHA` from `RENDER_GIT_COMMIT` (when
   present), runs `alembic upgrade head` (idempotent, forward-only), then
   `exec`s uvicorn on `$PORT`. Migrations therefore run before the service
   accepts traffic without a separate release job. `api/.dockerignore` excludes
   dev caches, tests, evals and `.env`.
3. **Web container (`web/Dockerfile`):** Bun 1.5.0 `deps` stage installs from
   `bun.lock`; `migrate` stage runs `bun run db:migrate` for Docker Compose;
   `build` stage bakes `API_URL` into Next rewrites with `bun run build`; a
   minimal `node:22-alpine` runtime copies only `.next/standalone`, `.next/static`
   and `public` and runs as the non-root `node` user. Locally,
   `docker compose --profile prod up --build -d` runs Postgres + API +
   `web-migrate` + web (secrets from root `.env`, example in
   `.env.prod.example`). The API container reaches web's JWKS via an internal
   `BETTER_AUTH_JWKS_URL=http://web:3000` override while `BETTER_AUTH_URL`
   stays the public origin used for JWT `iss`/`aud`.
4. **Migrations on hosted deploys:** API Alembic migrations run in the Render
   entrypoint. Drizzle auth migrations run from `web/scripts/vercel-build.mjs`
   when `VERCEL_ENV=production` and `DATABASE_URL` exist, immediately before the
   Vercel production build; preview builds skip migrations. Both are idempotent
   and additive; no GitHub Actions secret for the database is needed.
5. **Config hardening for production:** `Settings` normalizes hosted Postgres
   URLs (`postgresql://` -> `postgresql+asyncpg://`, `sslmode=require` ->
   `ssl=require`, drops `channel_binding`) so the same Neon URL works for both
   services in the right form, and refuses to boot with `APP_ENV=production`
   while still using the built-in development `CONNECTIONS_ENCRYPTION_KEY`.
   Production env values:
   - Render API: `APP_ENV=production`, `DATABASE_URL` (asyncpg form),
     `BETTER_AUTH_URL=https://<web origin>`, `CONNECTIONS_ENCRYPTION_KEY`
     (generated 32-byte key), `LOG_LEVEL=INFO`.
   - Vercel web (production): `DATABASE_URL` (hosted Postgres URL),
     `BETTER_AUTH_SECRET` (generated), `BETTER_AUTH_URL=https://<web origin>`,
     `API_URL=https://<api origin>`.
   - Secrets are generated locally, set directly in the hosts' env stores and
     never committed, logged or echoed. Optional GitHub OAuth login remains off
     until real OAuth app credentials are added.
6. **Web version probe and live smoke:** `GET /api/health` returns
   `{ status, commit }` from `VERCEL_GIT_COMMIT_SHA`/`GIT_SHA` for deploy
   verification. `scripts/smoke-live.ts` (zero-dependency Bun script) checks:
   API `/healthz` + `/readyz` + auth guard; web pages `/`, `/gallery`, `/daily`,
   `/login`, `/register`, `/engine`, favicon, strict headers (CSP without
   `unsafe-eval`, HSTS, frame/content-type guards), Better Auth JWKS, Next
   rewrites to FastAPI, sign-up -> session cookie -> JWT -> FastAPI
   `/api/arcade/me`, provider catalog, encrypted connection create -> masked
   read -> delete, usage summary, and public gallery/daily/leaderboard. It
   never prints keys, tokens, cookies or passwords.
7. **CD (`deploy.yml`):** on push to `main` (and manual dispatch) Render and
   Vercel auto-deploy. The workflow is path-aware: if `api/` changed it polls
   `API_URL/healthz` until `version` is the pushed SHA (15 min); if `web/`
   changed it polls `WEB_URL/api/health` until `commit` is the pushed SHA
   (10 min); unchanged folders only get a health check (Render's root dir
   `api` skips docs-only pushes; Vercel redeploys main). Then it runs
   `scripts/smoke-live.ts` with `EXPECTED_API_SHA`/`EXPECTED_WEB_SHA` (manual
   dispatch runs health checks + smoke without exact-SHA waits). On `api/`
   changes it first POSTs `secrets.RENDER_DEPLOY_HOOK_URL`; if the secret is
   missing it warns and falls back to Render auto-deploy. CI adds
   a `docker` job that builds both images on every PR to keep the Dockerfiles
   honest. Rollback is a redeploy of the previous Render/Vercel build; DB
   migrations are forward-only, so fixes are additive or a backup restore.

### Deployed resources and live record

- Neon project oneliner-arcade (shiny-dream-52146875, ws-ap-southeast-1, Postgres 17, free org).
- Render free Docker web service oneliner-arcade-api (srv-dcq759h42hec73aoevrg, Singapore) -> https://oneliner-arcade-api.onrender.com.
- Vercel Hobby project oneliner-arcade (prj_hRvuqE2XeZ37MIoN7v3HMtEiTdjc, Root Directory web) -> https://oneliner-arcade.vercel.app.
- First production deploy at 567821bffaeb70a64fbf756ab2c45540836f944: CI #79 green, Deploy #1 green, live smoke 16/16; local Compose prod smoke 16/16; API 274 unit + 7 Postgres = 281, web 205, Playwright 8.

## Consequences

- **Positive:** public HTTPS demo at $0; both images build and run
  identically locally (`--profile prod`) and hosted; same-origin cookies/JWT
  work with no CORS middleware; secrets stay in host env stores; every push to
  `main` is verified against the commit SHA with a real end-to-end smoke test
  (including write/delete of encrypted data) without needing a provider key.
- **Trade-offs:** Render free tier cold-starts (~30-60 s) after 15 min idle and
  Neon free tier scales to zero; no custom domain; Vercel preview deployments
  are build-only because production secrets are scoped to Production.
  `BETTER_AUTH_SECRET` rotation requires clearing stored JWKS rows (or using a
  fresh database) because Better Auth encrypts its private key with it.
- **Deferred:** custom domain/CDN, edge rate limiting/WAF, email
  verification/password reset, GitHub/Google OAuth login, provider-backed
  generation in CI smoke (manual BYOK test after deploy).
