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
api/                 FastAPI app + tests + migrations + evals
  app/               application code (config, db, logging, middleware, routes)
    auth.py          Better Auth JWT/JWKS verifier
    game_spec.py     strict Pydantic GameSpec for 4 templates
    game_simulator.py pure-Python playability checks
    prompt_builder.py validated idea -> system/user prompt + JSON schema + repair prompt
    generation.py    provider call -> JSON parse -> GameSpec + simulator -> one repair retry
    safety.py        deterministic text safety checks (unsafe words/phrases, URLs, markup,
                     injection markers) + spec_safety_violations field paths
    providers/       base Provider protocol, MockProvider, common HTTP/error helpers,
                     openai_compatible.py, gemini.py, anthropic.py, registry.py
    crypto.py        AES-256-GCM ConnectionCipher, master key decoding, connection AAD
    models.py        SQLAlchemy models: Connection, UsageLimit, UsageEvent, UsageAlert, Game,
                     DailyTheme, GameSubmission, Vote, GameLike
    connection_store.py  ConnectionStore protocol + SqlConnectionStore
    connections.py   /api/connections CRUD + /test, /api/providers catalog
    usage_logic.py   pure usage rules: UTC periods, ratios, 80% alerts, 100% block
    usage_store.py   UsageStore protocol + SqlUsageStore (advisory lock, reservation)
    usage.py         /api/usage limits, summary, events, alerts + acknowledge
    game_store.py    GameStore protocol + SqlGameStore (slug conflict, plays counter)
    games.py         /api/games generate/list/get/tweak/publish/unpublish/delete
                     + /api/share/games/{slug} public get, play, remix; _run_generation
    daily_logic.py   pure daily rules: 10-theme pool, theme_for_date, utc_today
    social_store.py  SocialStore protocol + SqlSocialStore (themes, submissions, votes, likes,
                     daily board, gallery, leaderboard)
    daily.py         /api/daily board/submit/vote, /api/gallery, /api/leaderboard,
                     POST /api/share/games/{slug}/like
    deps.py          DB session, connection/cipher/factory/usage/game/social store deps
  migrations/        Alembic env + versions (public schema; 0001_baseline, 0002_connections, 0003_usage, 0004_games, 0005_daily_gallery)
  tests/             pytest suite (+ usage_helpers.py, game_test_helpers.py, social_helpers.py in-memory stores)
  evals/             eval harness package
    dataset.jsonl    32 prompts: 16 core (4/template), 2 edge, 4 vague, 5 unsafe, 5 injection
    dataset.py       EvalCase schema + validated JSONL loader (line-numbered errors)
    runner.py        evaluate_case / run_evaluation / metrics / gate / Markdown renderer
    run.py, __main__.py  CLI (`python -m evals.run`), mock + live Gemini providers
    reports/         committed baseline-offline-mock.json/.md; manual live reports land here
web/                 Next.js 16.5 + Tailwind v4 + shadcn app
  bunfig.toml        bun test preload (Happy DOM register + Testing Library cleanup)
  src/app/           pages + /api/auth/[...all] Better Auth route (landing is page.tsx;
                     /engine is the noindex Canvas engine bench preview; /play is the
                     signed-in game studio)
  src/game/          fixed Canvas engine: spec.ts (GameSpec TS mirror), simulation.ts
                     (pure Catcher/Runner/Whack/Match state machines, seeded PRNG, HUD, events),
                     sprites.ts (procedural shapes/faces/accessories/labels), render.ts
                     (480x360 scenes for all 4 templates), audio.ts (WebAudio synth),
                     share-card.ts (client-side 1200x630 PNG share card), demo-specs.ts
  src/components/    auth form, site header/footer, shadcn ui/*
    landing/         hero-lab.tsx (prompt composer + DemoCabinet mount), demo-cabinet.tsx
                     (playable mini demo, auto/manual, reduced-motion static preview),
                     demo-presets.ts, marquee.tsx (CSS dual-group marquee),
                     daily-strip.tsx (client fetch of /api/arcade/daily)
    game/            game-player.tsx (Canvas shell, HUD, keyboard/touch, pause/game over,
                     share card button), engine-bench.tsx (4-template spec switcher)
    play/            play-studio.tsx (prompt/template/connection/model form, generation
                     flow, result GamePlayer, usage aside), connections-modal.tsx
                     (add/test/use/delete connections + usage progress), usage-progress.tsx
  src/lib/           auth.ts, auth-client.ts, auth-schema.ts, db.ts, utils.ts,
                     arcade-api.ts (typed fetch client + ArcadeApiError), auth-token.ts
                     (lazy mintArcadeToken), safe-next.ts (post-auth redirect sanitizer)
  src/test/          register-dom.ts, setup.ts, fake-canvas.ts (recording 2D context)
  drizzle/           Drizzle SQL migration for the Postgres auth schema
  scripts/auth-smoke.ts  end-to-end auth/JWT/JWKS smoke test
docs/screenshots/    landing-desktop.jpg, landing-mobile-375.jpg (Session 11),
                     engine-catcher.png, engine-runner.png (Session 12),
                     engine-whack.png, engine-match.png, share-card.png (Session 13),
                     studio-play.png, studio-connections.png, studio-mobile-375.png (Session 14)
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
uv run mypy app tests evals
uv run pytest        # 264 unit tests + 7 skipped Postgres tests
$env:RUN_DB_TESTS = "1"; uv run pytest   # 271 tests incl. real Postgres
uv run python -m evals.run --provider mock --out evals/reports/baseline-offline-mock.json --markdown evals/reports/baseline-offline-mock.md

# Web
cd ..\web
bun install --frozen-lockfile
Copy-Item .env.example .env.local
bun run db:migrate
bun run dev
# or: bun run build; bun run start -- -p 3000
bun run lint
bun run typecheck
bun run test         # 164 engine, studio + component tests (bun test + Happy DOM)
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
- **Usage periods:** all usage limits use **UTC** day/month windows computed once by `usage_logic.period_window(now)`; limits without a row are unlimited with threshold 0.8. Metrics: `monthly_tokens` (input+output in month), `daily_generations` and `monthly_generations` (all usage events in period, including `pending`/`error`). `alerting` = `used / limit >= alert_threshold` (inclusive); `blocked` = `used >= limit`; summary status is `blocked` > `alert` > `ok`. `usage_limits`/`usage_events`/`usage_alerts` are created by Alembic `0003_usage`.
- **Hard stop contract:** before any provider call, a generation route MUST call `UsageStore.reserve_generation(user_id=..., connection_id=..., provider=..., model=..., now=...)`; if it raises `UsageLimitExceededError`, do not decrypt the key or call the provider. On success the pending event is already counted (generation limits are exact). After the call/failure, always call `finish_generation(reservation_id=..., user_id=..., status="ok"|"error", input_tokens=..., output_tokens=..., latency_ms=..., estimated=..., now=...)` exactly once; use actual summed tokens across repair attempts (`GameGenerationError` carries `input_tokens`/`output_tokens`). `UsageReservationError` means the reservation was missing or already finalized. Token limits block the *next* call after recorded tokens reach 100%, so the crossing call may overshoot; document/report ratios as-is (can exceed 1.0). `games._run_generation` implements this contract for `/api/games/generate` and `/tweak`; reuse it rather than duplicating reserve/finish logic.
- **Games rules (`app/games.py`):** `_run_generation` order is validate idea (`normalize_idea`, 422) → load owned connection (404) → reserve usage (429 with `{code:"usage_limit_reached", message, blocked}`) → decrypt key in memory (409 + finalize error) → build provider via factory with `session_id=<connection id>` and 60 s timeout → `generate_game` → finalize usage exactly once for `ok`, `ProviderError` (mapped 400 for `auth_error`/`config_error`/`bad_request`/`not_found`, else 502), `GameGenerationError` (422 `{code:"generation_failed", message, errors}` with accumulated tokens), or any unexpected exception (finalize `error` before re-raising). Prompt validation and connection lookup must stay before the reservation so they never spend usage. New games and tweaks save as `draft`; tweak prompt = `<parent prompt> Change requested: <tweak>` (≤500 chars) and defaults `template_hint` to the parent template; both link `parent_game_id`/`parent_slug`/`derivation`. Remix copies a public (`published`/`unlisted`) game into the caller's `draft` with a new slug and attribution, performs **no provider call and consumes no usage**, and re-validates the stored spec first. `DELETE` is a soft delete (`status="removed"`, clears `published_at`, idempotent); publish is idempotent while published; unpublish only works from `published`. Public share responses (`PublicGameResponse`) must never expose `prompt`, `user_id`, or internal `id`; owner responses (`GameResponse`) may. `plays` only increments for public statuses. Slugs: `make_slug` (slugified title ≤40 chars + `-` + 8 random hex, fallback `game-…`), unique in DB, retry suffix up to 5 times on `GameSlugConflict` then 500; never change a slug after creation.
- **Game tests:** unit tests override `get_current_user`, `get_game_store`, `get_connection_store`, `get_usage_store` with `FakeGameStore`/`FakeConnectionStore`/`FakeUsageStore` and pass `provider_factory=GameProviderFactory(ScriptedGameProvider([...]))` into `create_app`; use `tests/game_test_helpers.py` (`spec_result`, `seed_game`). Postgres tests override only `get_current_user`, use per-run UUID user ids, and clean up in `finally` in this order: `UPDATE games SET parent_game_id=NULL` → delete games → delete usage alerts/events/limits → delete connections (submissions/votes/likes cascade from games).
- **Social loop rules (`daily_logic.py`, `social_store.py`, `daily.py`):** daily themes are deterministic from the 10-entry pool (`DAILY_THEME_POOL[date.toordinal() % 10]`); today's row is lazily created (`ensure_daily_theme`), past dates without a row return the deterministic seed virtually (not persisted), future dates 404. All periods are **UTC** (`utc_today`). Submissions: today only + active theme + owned `published` game; unique `(theme_date, user_id)` and `(theme_date, game_id)` (IntegrityError → `DailySubmissionConflict` → 409). Votes: today only + active theme + submitted and currently `published` game + not own game; toggle via `INSERT … ON CONFLICT DO NOTHING RETURNING` (present → delete) and return the fresh count; unique `(theme_date, game_id, user_id)`. Likes: toggle on `published`/`unlisted` games by slug; unique `(game_id, user_id)`; `games.likes` counter incremented/decremented atomically (never below 0). Daily board and gallery only show `published` games, so unpublishing/removing hides entries while keeping rows; republishing restores them with votes. Gallery search (`q`, literal case-insensitive over title + creator_name + JSONB `spec.tagline` with LIKE escapes) is public; daily/leaderboard/gallery never expose `prompt`, `user_id` or internal `id` (use `PublicGameResponse` from `games.py`). Gallery sorts: newest `published_at DESC`; top `likes DESC, plays DESC, published_at DESC`; plays `plays DESC, published_at DESC`; leaderboard = top with global ranks across pages. Don't add auth dependencies to public GET routes.
- **Social tests:** `tests/social_helpers.py` has `FakeSocialStore(games)` sharing the same `FakeGameStore` plus `seed_submission`/`seed_votes`; override `get_social_store`. Postgres social test uses real `SqlSocialStore`, unique UUID user ids, cleans games/usage/connections in `finally` (daily theme rows are deterministic and left in place). Check `utc_today()` at test start rather than hardcoding dates (near-midnight UTC edge is accepted).
- **Safety + eval rules:** `app/safety.py` is the single checker for unsafe words/phrases, URLs, HTML/XML tags, `javascript:`, inline event handlers and prompt-injection markers (`text_safety_violations` on raw text; `spec_safety_violations` walks string leaves with paths). Keep the benign `shooting stars` exception and allowlist wording deliberately: false positives fail safe-labeled live model copy. `MockProvider` must keep substituting safe fallback titles/taglines when the idea triggers safety violations (offline baseline relies on it). Eval dataset changes: keep schema rules (core/edge need `expected_template`; other categories must not set it; prompts must pass `normalize_idea`), and regenerate both baseline files (`uv run python -m evals.run --provider mock --out evals/reports/baseline-offline-mock.json --markdown evals/reports/baseline-offline-mock.md`) because `tests/test_evals.py` compares the committed baseline against a fresh mock run (metrics/cases ignoring latency/timestamp). Offline gate defaults are strict (schema/playability/safety/template/expectation 100%, errors 0%); live runs pass looser thresholds via CLI flags. Eval reports must never contain API keys or provider headers — live CLI reads the key from an env var and only writes metrics/results; manual live workflow is `.github/workflows/eval-live.yml` (`workflow_dispatch`, secret `GEMINI_API_KEY`, artifact upload, no commits). CI API job runs mypy over `app tests evals` and the offline eval gate after pytest.
- **Eval tests:** `tests/test_evals.py` uses in-memory `StaticProvider`/`FailingProvider`/`SequenceProvider` fakes; `test_safety.py` covers the checker + mock fallback. Always run eval CLI via `uv run python -m evals.run ...` from `api/`; never call live providers in tests.
- **Landing page rules (Session 11):** `web/src/app/page.tsx` is a server component that composes server sections (top marquee, how-it-works, bento, provider strip) with three client islands in `web/src/components/landing/`: `HeroLab` (prompt composer + demo), `DemoCabinet` (playable DOM/rAF mini-game preview, not the fixed Canvas engine), and `DailyStrip` (client fetch of public `/api/arcade/daily?limit=3` with loading/empty/error states; no build-time API dependency). Keep landing sections' ids (`#demo`, `#how-it-works`, `#bento`, `#providers`, `#daily`) in sync with `site-header.tsx` nav. The demo cabinet must honor `prefers-reduced-motion`: start as a static preview with a manual `Try the demo` button, never auto-play; `globals.css` disables marquees/pulse/spin/bounce/ping and transitions under reduced motion. Marquees use `Marquee` (two identical groups + `-50%` translate, duplicate `aria-hidden`, reduced-motion CSS wraps a single group and hides `.marquee-duplicate`; avoid `flex-shrink-0`/nowrap overflow there). Avoid non-deterministic render values (dates, Math.random, matchMedia) in initial render to keep hydration clean; the demo initializes static, then starts its loop/media listener in `useEffect`. Header must fit 375px (`ARCADE` label only under `sm`, `Start` label, hidden nav under `lg`). Verify UI changes with `bun run lint`, `bun run typecheck`, `bun run build` and (when changing layout/demo) a real browser at 1440px and 375px plus reduced-motion emulation; background tabs throttle rAF so test the running demo in a visible tab. Do not add dead links to pages that do not exist yet (studio/share/daily pages arrive in Sessions 14–15).
- **Canvas engine rules (Sessions 12-13):** `web/src/game/simulation.ts` is pure TypeScript (no DOM/canvas): fixed 480x360 logical playfield, dt clamped to 100 ms, injectable `random` (seeded mulberry32 for tests), typed events. All four templates are playable. `render.ts`/`sprites.ts` only read state and draw with Canvas 2D primitives (6 shapes, 5 expressions, 6 accessories, optional labels, validated hex colors); never load external images/fonts or AI-provided code. Paint an opaque background before semi-transparent sky tints/glows so the canvas stays predictable on any backing surface. `audio.ts` is a zero-asset WebAudio synth that unlocks on a user gesture and no-ops when AudioContext is missing/blocked. `GamePlayer` runs one rAF loop (dt capped 100 ms), keeps per-frame state in refs and only updates the DOM HUD when values change, syncs `state.status` to overlays, keys the inner player by `JSON.stringify(spec)` so a spec change remounts fresh, and cancels rAF on pause/unmount/spec change. Keyboard shortcuts are ignored inside inputs/textareas/selects/buttons/contenteditable; Arrow/Space/`p`/digit defaults are only prevented when the key is actually handled. Tuning constants (catcher speed 310/pointer 460 px/s, catch half-width 44, slow 0.55x for 3200 ms, bonus +25; runner jump 390, gravity 1150, slide 650 ms, invuln 900 ms, jump clear 40, collect jump 15, speed 150 + base*35; whack 3x3 slots with `WHACK_BOUNDS` left 42/top 54/cell 132x92, 22% bomb chance, `target_lifetime_ms` pop-up life, cursor starts 4; match 4 columns, cardW 88/gap 12/available height 274, 750 ms mismatch hold, 100 points per pair, `peek_ms` blocks flips) are mirrored in `simulation.test.ts` — update tests with any tuning change. Discrete actions (`whackSlot`, `flipCardAt`, `activateMatchCursor`, `moveWhackCursor`, `moveMatchCursor`) mutate state directly and return events; `GamePlayer.applyEvents` plays sounds, redraws, updates HUD and handles win/lose (cancels loop, sets status, fires `onGameEnd` once). Whack/Match pointer coordinates come from `worldPointFromEvent` (canvas rect -> 480x360); taps operate on pointerdown. Match peek badge shows only while `status === "playing"`; ready HUD starts with `peekMs: 0`. Match timeout uses "Time's up" (not "Out of lives").
- **Share card rules (Session 13):** `web/src/game/share-card.ts` draws a 1200x630 card with pure Canvas 2D from the validated spec (palette, title, tagline, template badge, player + up to 2 featured sprites, outcome/score pill); `renderShareCard` is read-only on the spec. `downloadShareCard` uses `canvas.toBlob("image/png")` -> object URL -> temporary `<a download>` -> click -> remove -> revoke after 1 s (capture the revoke function before scheduling); falls back to `toDataURL` if `toBlob` is missing/throws. `shareCardFilename` = ASCII slug of title (max 48 chars, fallback `game`) + `-oneliner-arcade-card.png`. Export constants `SHARE_CARD_WIDTH`/`HEIGHT`; keep wrap helper deterministic via `measureText`. Do not add external images/fonts/uploads; server OG images are a separate Session 15 concern. See ADR-0003.
- **Play studio rules (Session 14):** `/play` is protected twice: Next `src/proxy.ts` matcher includes `/play` + `/play/:path*` (redirects to `/login?next=<path>`), and the `/play` server page checks `auth.api.getSession` and redirects with the same `next` (including `?prompt=`). Login/register pages read `next` from `searchParams` and pass `safeNextPath()` (local paths only; rejects `//`, backslashes, control chars, >512 chars, `/login*` and `/register*`; fallback `/account`) to `AuthForm`, which uses it for email/social `callbackURL` and `router.push`. Browser calls FastAPI via Next rewrite `/api/arcade/*` using the typed client in `src/lib/arcade-api.ts`; components receive an injectable `getToken?: () => Promise<string>` defaulting to `mintArcadeToken()` (lazy `import("@/lib/auth-client")` so importing components in tests does not evaluate Better Auth). `arcadeRequest` adds `Authorization: Bearer`, maps to snake_case request bodies, handles 204, normalises errors into `ArcadeApiError` (`status`, `code`, `blocked`, `errors`, message; 401 -> session-expired message; network -> friendly message; rethrows AbortError). `PlayStudio` loads providers/connections/usage in a cancellable effect (do not call a setState-sync function from useEffect — the React lint rule flags it), owns selected connection/model override/template/prompt/game state, disables Generate when loading/generating/blocked/no connection/empty prompt, maps 429 + 422 errors into an alert, refreshes usage after every generation attempt in `finally`, and keys `GamePlayer` by game id. `ConnectionsModal` is a custom overlay dialog (fixed inset overflow-y-auto; dialog `mx-auto` — do NOT vertically center with `items-center` when content can exceed viewport or the top gets clipped), labelled `role="dialog" aria-modal="true"`, closes on Escape/backdrop/close button, focuses close on open (full focus trap is Session 16). It supports add form (provider from catalog, label, password API key, model select + custom, conditional Account ID/Base URL), validation, two-step delete confirm, Test/Use rows, and shows `UsageProgress`. Raw API keys are never rendered after save; only `api_key_masked`. `UsageProgress` renders server summary metrics/limits/ratios/status; unlimited shows "no limit" with 0% bar, alert/blocked colors use CSS vars `--accent`/`--destructive`. Browser verification can run real FastAPI/Postgres with a temporary `create_app(provider_factory=...)` returning `MockProvider` (no real key/network) on a disposable Postgres on port 5433; never modify the existing local `oneliner-arcade-postgres` volume.
- **Web test rules:** `bunfig.toml` preloads `src/test/register-dom.ts` (register Happy DOM + set `IS_REACT_ACT_ENVIRONMENT`) BEFORE `src/test/setup.ts` (imports Testing Library and registers cleanup) because `@testing-library/dom` captures `document` at import time. Component tests stub `requestAnimationFrame`/`cancelAnimationFrame` with a controlled queue, stub `HTMLCanvasElement.prototype.getContext` with `createFakeCanvasContext()` (recording 2D context, including `measureText` and `quadraticCurveTo`), advance frames inside `act()`, and restore globals after each test. Give the canvas a 480x360 `getBoundingClientRect()` when testing pointer coordinates (`useWorldRect`). For deterministic Match shuffles, pass a constant `random` (`() => 0.5`) or read labels during peek; constant random makes initial and restarted decks identical. Studio tests mock `globalThis.fetch` with a small request router returning `Response` objects, pass a stable `getToken` function, assert Authorization headers and snake_case bodies, and use `within(dialog)` for modal queries (row labels are `Connection <label>`, buttons `Test <label>`, `Delete <label>`, `Confirm delete <label>`, `Use <label>`). Stub `requestAnimationFrame`/`cancelAnimationFrame` in studio tests so clicking Play now in a generated game does not start real rAF. Don't import Testing Library or `auth-client` before Happy DOM / test setup. Keep tests deterministic (seeded RNG, controlled timestamps) and never use real timers for game loops.
- **Usage concurrency:** `SqlUsageStore` mutations (`reserve_generation`, `finish_generation`, `save_limits`) take `pg_advisory_xact_lock(hashtextextended(user_id, 0))` inside the transaction; `reserve_generation` inserts the `pending` row + alert rows and commits in the same transaction. Never replace this with an unlocked read-then-write check. The in-memory fake in `tests/usage_helpers.py` is for API tests only; concurrency is proven by the Postgres test in `tests/test_usage_postgres.py`.
- **Alerts:** one row per `(user_id, metric, period)` via insert-on-conflict-do-nothing; row stores the threshold at first trigger. `save_limits` re-evaluates alerts (so lowering the threshold can create an alert immediately). Summary `alerts` only includes current-period rows for metrics still alerting; `/api/usage/alerts` keeps history. Acknowledgement is idempotent and scoped to the owner. If you add a metric, update `METRICS`/messages/period mapping in `usage_logic.py`, the Pydantic response models, and the DB check if needed.
- **Usage tests:** override `get_current_user` and `get_usage_store` (fake) for route tests; use `reserve(...)`/`finish(...)` helpers in `tests/usage_helpers.py` to seed events; Postgres tests use per-run UUID user ids and clean up `usage_alerts`/`usage_events`/`usage_limits` in `finally`. Never include provider keys or secret material in usage records.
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
