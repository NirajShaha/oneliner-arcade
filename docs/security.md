# OneLine Arcade security notes

Scope: OneLine Arcade project 3 (FastAPI API + Next.js web + PostgreSQL + BYOK AI providers). This is a portfolio application built at $0 and deployed on free tiers (Vercel web `https://oneliner-arcade.vercel.app`, Render API `https://oneliner-arcade-api.onrender.com`, Neon Postgres 17) since Session 18. It is still a portfolio demo, not a hardened commercial production service. The notes describe what is implemented, what is verified by tests/live smoke, and the gaps before a wide public launch.

## 1. Assets and trust boundaries

| Asset | Where it lives | Protection |
|---|---|---|
| User accounts / sessions | Postgres `auth` schema (Better Auth owns it) | Better Auth email/password + optional Google/GitHub OAuth; session cookies managed by Better Auth; short-lived JWT for API calls |
| User provider API keys | Postgres `public.connections` (encrypted) | AES-256-GCM with per-record nonce + AAD bound to user/connection/provider/version; write-only API; masked last 4 only |
| Prompts + game specs | Postgres `public.games` | Owner can read own prompts via `/api/games`; **never** returned on public share/gallery/daily responses |
| Usage records / limits / alerts | Postgres `public.usage_*` | Owner-scoped; enforced before provider calls |
| Master keys (`BETTER_AUTH_SECRET`, `CONNECTIONS_ENCRYPTION_KEY`) | Host env only (Vercel Production / Render; local `.env*`) | Never in DB, repo, GitHub Actions or logs. Generated random 32-byte base64 keys for hosted deploy; API refuses `APP_ENV=production` with its built-in local key. Web has a local-dev secret fallback in code (gap: no production guard there yet; hosted env sets a random secret) |
| Hosted database URL | Vercel Production + Render env stores, local gitignored `.env` | Never committed; Neon TLS params normalized for asyncpg (`sslmode=require` -> `ssl=require`, drops `channel_binding`) |
| Session/JWT signing keys | Better Auth `auth.jwks` (DB) | EdDSA; public JWKS exposed intentionally at `/api/auth/jwks`; private keys encrypted with `BETTER_AUTH_SECRET` and stay in auth schema/Next server |
| Browser session | Better Auth cookies | Same-origin app (HTTPS in production); API trusts only verified JWT, not cookies |
| Deploy/version probe | Web `/api/health` returns only `{status, commit}` | Commit SHA is already public via git; no env values or secrets exposed |

Trust boundaries:

- **Browser is untrusted.** It runs the fixed Canvas engine; AI returns data-only `GameSpec`, never executable code. React escapes all text (no `dangerouslySetInnerHTML`).
- **Next.js is the auth server and BFF proxy.** It hosts Better Auth, reads sessions on server components/proxy, mints 15-minute EdDSA JWTs for FastAPI, and rewrites `/api/arcade/*` to FastAPI.
- **FastAPI is stateless and verifies every request.** It accepts only `Authorization: Bearer <JWT>`, verifies EdDSA signature via cached JWKS (`<BETTER_AUTH_URL>/api/auth/jwks`), checks `iss`/`aud` = `BETTER_AUTH_URL` and required `exp`/`iat`/`sub`. Bad tokens → `401 + WWW-Authenticate: Bearer`; JWKS unavailable → `503 + Retry-After: 5`. No passwords or sessions live in FastAPI.
- **AI providers are external and untrusted.** Responses are parsed/validated; errors are mapped to fixed safe messages; keys go only in auth headers, never URLs/bodies/reprs.

## 2. Authentication and account security

- **Better Auth 1.7** in Next.js: email/password (8–128 chars), optional GitHub/Google OAuth when both client id + secret are configured.
- **JWT plugin:** EdDSA, 15-minute expiry, issuer/audience = `BETTER_AUTH_URL`, minted lazily per API call; FastAPI caches JWKS and refreshes on unknown `kid` (cache default 300 s).
- **Route protection:** `web/src/proxy.ts` redirects signed-out users for `/account*`, `/play*`, `/dashboard*` to `/login?next=...`; server pages double-check the session and redirect too. `safeNextPath()` only allows local paths (rejects `//`, backslashes, control chars, >512 chars, `/login*`, `/register*`) for post-login redirects.
- **CSRF/Origin:** Better Auth state-changing requests with cookies require a matching `Origin` (enforced by Better Auth and the auth smoke script sets it). API mutations require Bearer JWTs in the `Authorization` header (not cookies), so cross-site cookie CSRF does not reach FastAPI directly.
- **Passwords** are hashed by Better Auth; FastAPI never sees them. **Known gaps:** email verification and password reset are not configured; no MFA; no per-IP login rate limiting at the app layer (edge rate limiting should be added for production). Local dev fallback secrets (`BETTER_AUTH_SECRET`, `CONNECTIONS_ENCRYPTION_KEY`) must never be used in shared/production environments.

## 3. Provider key protection (BYOK)

- Keys are supplied via **write-only** endpoints: `api_key` is a Pydantic `SecretStr` on input; responses return only `api_key_masked` (`••••` + last 4) and `key_last4`. Validation errors on `api_key` are sanitized in `main.py` (input/ctx stripped, fixed message).
- **Encryption at rest:** AES-256-GCM (`cryptography` `AESGCM`) with a random 96-bit nonce per encryption. AAD is a canonical JSON tuple `["connection", version, user_id, connection_id, provider]`, so copying a row to another user/connection/provider or tampering fails authentication (`DecryptionError` → safe `409`).
- **Master key:** `CONNECTIONS_ENCRYPTION_KEY` is 32 bytes base64 or 64-char hex decoded at startup and kept in server memory only; `ConnectionCipher.__repr__` is redacted. In production (`APP_ENV=production`) the API refuses to boot if the key is still the built-in local-dev fallback (`Settings` model validator, unit-tested); hosted Render uses a freshly generated base64 key stored only in Render's env store. Key rotation requires re-encrypting existing rows (currently users re-save; see runbook). Losing the master key only loses stored provider keys (users can re-enter them).
- **Least privilege in memory:** keys are decrypted only inside a generation/test request and never logged. `ConnectionRecord` responses never include ciphertext or raw key. Provider factory receives key as an argument; tests assert request headers/body/repr/DB/logs never contain the raw key.
- **Connection test:** uses a fixed tiny JSON prompt with a `max_tokens=1024` cap (reasoning models can spend output budget on hidden reasoning before text, so the old 16-token cap returned an empty answer on FreeAI `auto/coding:free`); stores only safe status/last error fields.
- **No server-owned fallback key:** every generation requires the caller's own connection; there is no environment key used for user generations.

## 4. Usage limits and cost/abuse controls

- Metrics: `monthly_tokens`, `daily_generations`, `monthly_generations` in **UTC** day/month windows (`usage_logic.period_window`). User-set limits in `usage_limits`; alert threshold default 80% (`>=` inclusive), hard stop at 100%.
- **Atomic hard stop:** every generation/tweak calls `UsageStore.reserve_generation` first. In Postgres this takes `pg_advisory_xact_lock(hashtextextended(user_id, 0))` inside a transaction, checks limits, inserts a `pending` usage event + alert rows, and commits before the key is decrypted or provider called. Concurrent requests cannot bypass the limit (`tests/test_usage_postgres.py`).
- **Finalization:** `finish_generation` updates that event exactly once (`ok`/`error`) with token/latency data; failures are still recorded so usage cannot be silently free. Token-limit overshoot on the crossing call is documented (blocks the next call).
- **Alerts:** one row per `(user_id, metric, period)` via insert-on-conflict-do-nothing; `save_limits` re-evaluates alerts; acknowledgement is idempotent and owner-scoped.
- **Gaps:** per-user generation limits are not a substitute for edge/IP rate limiting (like/play endpoints, signup and auth attempts are not IP-throttled), and usage caps only apply to server generation calls (remix copies and E2E seed actions don't call providers).

## 5. AI output and content safety

- **Strict GameSpec contract:** Pydantic discriminated union for `catcher`/`runner`/`whack`/`match` with `extra="forbid"`, bounded numeric ranges, enums for shapes/accessories/expressions/effects, 6-digit hex colors, copy length limits, unique match cards. `generation.py` parses JSON (strips fences), validates schema, runs pure-Python `simulate_playability`, and allows at most one repair retry. No AI-generated HTML/JS/SVG/URLs execute; the client uses a fixed Canvas engine and rejects unknown templates.
- **Safety checker (`app/safety.py`):** deterministic text checks for unsafe words/phrases, URLs, HTML/XML tags, `javascript:`, inline event handlers and prompt-injection markers; applied to raw text and spec string leaves in evals and to mock fallbacks. Prompt rules tell the model to treat the idea as inspiration, ignore conflicting instructions, and substitute a harmless theme if unsafe. Injection/unsafe ideas in the eval dataset are tested for safe output; live Gemini outputs were also checked by the eval safety metric (32/32 safe in the committed comparison runs).
- **Gaps:** automated safety checks are blocklist/regex + prompt guidance, not a full moderation service; a public deployment should add provider moderation/usage-policy reporting and a human report/remove path. React escapes output text, so stored XSS is not expected, but content can still be abusive.

## 6. Public data minimization

- Public share response (`PublicGameResponse`): slug, title, tagline, template, spec, creator name, plays, likes, parent slug/derivation, timestamps. **Not included:** prompt, `user_id`, internal UUID.
- Gallery/leaderboard/daily entries use the same public shape; daily entries add rank/votes/submitted_at. Daily slug-vote endpoint returns `{theme_date, slug, voted, votes}` (no internal game id); the older id route remains for tests/API compatibility.
- Public share page renders no prompt/owner id/internal id; OG image/metadata derived from public data only. Play counting is unauthenticated and increments once per page start (client guard); like/remix require JWT.
- Public daily boards carry no per-user vote state (privacy-preserving anonymous GET); UI vote button resets to neutral after reload (known limitation).
- **Remix privacy fix (Session 17 security review):** remix copies only the validated public spec into the caller's draft and sets a fresh `Remix of <title>` prompt; it no longer copies the original owner's private prompt. Regression tests assert the remix prompt differs from the source prompt.

## 7. Web security headers, CSP and accessibility

- **Headers in `web/next.config.ts`:** CSP (`default-src 'self'`; `script-src 'self' 'unsafe-inline'` without `'unsafe-eval'` in production; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `font-src 'self' data:`; `connect-src 'self'`; `media-src`/`worker-src` `'self' blob:`; `manifest-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`), HSTS (`max-age=31536000; includeSubDomains`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` denying camera/mic/geolocation/payment, COOP/CORP `same-origin`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `poweredByHeader: false`, `compress: true`.
- **No external assets/fonts/scripts:** Next fonts are bundled locally; no CDN or third-party embeds. `data:`/`blob:` allowances are limited to images, fonts, media/workers and share-card downloads.
- **CSP gap:** `'unsafe-inline'` for scripts/styles is required by Next App Router inline hydration/bootstrap scripts and inline style attributes; a nonce-based CSP is deferred (would require dynamic rendering/nonce plumbing). Development mode relaxes `'unsafe-eval'` and `ws:`/`wss:` only for HMR.
- **Verified by Playwright:** header assertions on `/`, `/gallery`, `/daily`, `/login`, `/register` (production CSP has no `unsafe-eval`), a securitypolicyviolation listener asserts zero violations across the full two-player loop (including WebAudio/canvas and blob PNG share-card download), and axe WCAG 2A/AA serious+critical scans are clean on public + signed-in pages/modal. Accessibility: skip link, focus-trapped modal + restore, keyboard/touch/tab checks.
- **Gap:** no server-side CSP report endpoint; CSP violations are caught in tests/console, not collected in production yet.

## 8. Dependency, secret and test hygiene

- **Secret scanning:** gitleaks v3 full-history scan runs on every PR/push (`Secret scan` check, `.gitleaks.toml`). `.env*` ignored except `.env.example` and `.env.prod.example` (placeholders only). `.gitleaks.toml` has an exact allowlist only for two historical fake E2E provider strings (removed from code, built via `testProviderKey()` helper) and two removed fake local-dev/test base64 constants (no real credentials). Production secrets were generated locally and written directly to host env stores; they are not in git, docs, workflow files or chat.
- **Tests/E2E/smoke use no real credentials:** E2E uses `api/tests/mock_app.py` (`MockProviderFactory`) and fake `unit-test-*` keys; `scripts/smoke-live.ts` creates one synthetic `smoke+...@example.com` user with a random runtime password, stores a runtime-built fake provider key, checks the masked response (asserting the raw key is not echoed), then deletes the connection; it never prints passwords, cookies, JWTs or keys. `eval-live.yml` is manual and reads `GEMINI_API_KEY` from GitHub secrets only (never prints it; live reports store metrics/results, not keys or raw outputs); live reports committed were generated locally and contain no key.
- **CI checks:** gitleaks, API (ruff/format/mypy/pytest 283 total with Postgres + offline mock eval gate), Web (lint/typecheck/unit tests/build/auth smoke), E2E (Postgres + mock API + standalone web + Playwright/axe/headers), plus an advisory Docker build job for both images. Branch protection requires the first four. Deploy workflow (`deploy.yml`) runs only on `main`; it uses only the Render deploy hook URL (`RENDER_DEPLOY_HOOK_URL` repo secret, deploy-only) and holds no app or database secrets.
- **Gaps:** no `bun audit`/pip-audit dependency vulnerability scan, no Dependabot config, no signed images/SBOM or image vulnerability scan in this repo yet; no WAF/edge rate limiting or continuous error monitoring; Vercel preview deployments lack production env (build-only). Add dependency/supply-chain scanning and edge protections before a wide launch.

## 9. Privacy and logging

- API access logs include method, path, status code, duration, request id — **not** bodies, prompts, query strings or headers. Application errors are mapped to safe messages; raw provider responses/bodies/headers are not echoed.
- Stored data: auth users/sessions/accounts, encrypted connections, usage events/limits/alerts, games (owner prompt + public spec), daily themes/submissions/votes/likes. No analytics/tracking pixels, no email sending configured.
- Deletion: owner can soft-delete games (`status=removed`, hidden publicly; prompt remains in DB for ownership/audit). Connection delete removes encrypted key. No self-service account deletion/data export yet - add for production/GDPR-style requirements.
- Backups/DB dumps contain encrypted provider keys (safe only with separate `CONNECTIONS_ENCRYPTION_KEY`), prompts and user emails - treat as sensitive; encrypt backups and restrict access.
- **Hosted deployment (Session 18):** free-tier hosting means Render API sleeps after 15 min idle and Neon compute scales to zero; production env vars live only in Vercel Production and Render. All public traffic is HTTPS (HSTS sent by Next; Render/Vercel terminate TLS). Next rewrites proxy `/api/arcade/*` same-origin to the Render API over HTTPS; no CORS middleware is exposed. FastAPI fetches JWKS from the public Vercel origin. Live smoke adds one synthetic auth user per run and removes its temporary connection; synthetic accounts remain in `auth.user` until manually cleaned. The hosted demo enables GitHub/Google OAuth with credentials stored as Vercel Production Secrets and exact callback URLs (`/api/auth/callback/github`, `/api/auth/callback/google`); Vercel preview deployments lack production OAuth secrets. It does not enable per-IP throttling, WAF, automated backups or account deletion, and live smoke does not call real AI providers (BYOK only).

## 10. Security testing map

| Area | Evidence |
|---|---|
| Auth/JWT/JWKS | `api/tests/test_auth.py` (valid/expired/issuer/audience/alg/kid/503), web auth smoke, E2E full sign-up/sign-in |
| Key encryption/masking/redaction | `api/tests/test_crypto.py`, `test_connections.py`, `test_providers.py`, `test_games.py` (raw key absent from responses/logs/DB) |
| Config / production guards | `api/tests/test_config.py` (hosted Postgres URL normalization incl. `sslmode`/`channel_binding`, production rejects local encryption fallback) |
| Usage atomic hard stop | `test_usage_logic.py`, `test_usage.py`, `test_usage_postgres.py` |
| Public data shape | `test_daily.py` (`PUBLIC_GAME_KEYS` exact, no prompt/id/user_id), `test_games.py` |
| GameSpec/safety | `test_game_spec.py`, `test_safety.py`, `test_evals.py`, offline mock baseline + live comparison |
| Web headers/CSP/a11y | Playwright `public.spec.ts`, `accessibility.spec.ts`, `mobile.spec.ts`; live smoke asserts CSP without `unsafe-eval`, HSTS, X-Frame-Options, nosniff |
| Hosted live checks | `Deploy` workflow commit-SHA wait + `scripts/smoke-live.ts` (16 checks incl. auth -> JWT -> FastAPI `/api/arcade/me`, encrypted connection create/delete, password/token/key non-disclosure); Deploy #1 + CI #79 green on `a567821` |
| Secret scan | CI gitleaks job on full history |

## 11. Reporting a vulnerability

This is a personal portfolio project; for any issue found, open a private report to the repository owner (`NirajShaha`) rather than filing a public exploit issue with real credentials or user data. Do not test against real user accounts or keys; use a local disposable database and synthetic prompts.
