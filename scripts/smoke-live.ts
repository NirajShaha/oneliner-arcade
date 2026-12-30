// Live deployment smoke test - zero dependencies, runs with Bun (or Node 22+ with a TS loader).
//
// Usage:
//   SMOKE_WEB_URL=https://oneliner-arcade.vercel.app \
//   SMOKE_API_URL=https://oneliner-arcade-api.onrender.com \
//   EXPECTED_SHA=<git sha> bun scripts/smoke-live.ts
//   (or EXPECTED_API_SHA / EXPECTED_WEB_SHA separately for path-aware deploys)
//
// Checks public pages/headers, API health/readiness, Better Auth sign-up ->
// session -> JWT -> FastAPI /api/me, Next rewrite, provider catalog, encrypted
// connection create/delete roundtrip, usage summary, and public daily/gallery.
// It never prints passwords, tokens, cookies or API keys.

const webUrl = (process.env.SMOKE_WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const apiUrl = (process.env.SMOKE_API_URL ?? "http://localhost:8000").replace(/\/+$/, "");
const expectedApiSha =
  process.env.EXPECTED_API_SHA?.trim() || process.env.EXPECTED_SHA?.trim() || null;
const expectedWebSha =
  process.env.EXPECTED_WEB_SHA?.trim() || process.env.EXPECTED_SHA?.trim() || null;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function shaMatches(actual: unknown, expected: string): boolean {
  if (typeof actual !== "string" || !actual) return false;
  return actual === expected || expected.startsWith(actual) || actual.startsWith(expected);
}

function collectCookie(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const raw = headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
  return raw
    .filter(Boolean)
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  assert(text.length > 0, `expected a JSON body, got an empty ${response.status} response`);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`expected JSON, got ${response.status} (${text.slice(0, 80)}...)`);
  }
}

async function getStatus(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    throw new Error(`request failed for ${url}: ${error instanceof Error ? error.message : error}`);
  }
}

const steps: string[] = [];
function ok(label: string): void {
  steps.push(label);
  console.log(`ok  ${label}`);
}

interface Health {
  status?: string;
  service?: string;
  version?: string;
  commit?: string;
}

interface SignUpResponse {
  user?: { id?: string; email?: string };
}

interface TokenResponse {
  token?: string;
}

async function checkApi(): Promise<void> {
  const healthResponse = await getStatus(`${apiUrl}/healthz`);
  assert(healthResponse.status === 200, `API /healthz returned ${healthResponse.status}`);
  const health = await readJson<Health>(healthResponse);
  assert(health.status === "ok", "API /healthz status is not ok");
  if (expectedApiSha) {
    assert(
      shaMatches(health.version, expectedApiSha),
      `API /healthz version does not match the deployed commit`,
    );
  }
  ok(`API /healthz (version ${health.version ?? "unknown"})`);

  const readyResponse = await getStatus(`${apiUrl}/readyz`);
  assert(readyResponse.status === 200, `API /readyz returned ${readyResponse.status}`);
  const ready = await readJson<{ status?: string; database?: string }>(readyResponse);
  assert(ready.status === "ready" && ready.database === "ok", "API /readyz is not ready");
  ok("API /readyz (database ok)");

  const guarded = await getStatus(`${apiUrl}/api/connections`);
  assert(guarded.status === 401, `API /api/connections without a token returned ${guarded.status}`);
  ok("API auth guard (401 without bearer token)");
}

async function checkWeb(): Promise<void> {
  const healthResponse = await getStatus(`${webUrl}/api/health`);
  assert(healthResponse.status === 200, `web /api/health returned ${healthResponse.status}`);
  const health = await readJson<Health>(healthResponse);
  assert(health.status === "ok", "web /api/health status is not ok");
  if (expectedWebSha && health.commit !== "dev") {
    assert(
      shaMatches(health.commit, expectedWebSha),
      "web /api/health commit does not match the deployed commit",
    );
  }
  ok(`web /api/health (commit ${health.commit ?? "unknown"})`);

  for (const path of ["/", "/gallery", "/daily", "/login", "/register", "/engine"]) {
    const response = await getStatus(`${webUrl}${path}`, { redirect: "manual" });
    assert(response.status === 200, `${path} returned ${response.status}`);
    await response.body?.cancel();
  }
  ok("public pages (/, /gallery, /daily, /login, /register, /engine)");

  const icon = await getStatus(`${webUrl}/icon.svg`);
  assert(icon.status === 200, `/icon.svg returned ${icon.status}`);
  await icon.body?.cancel();
  ok("favicon /icon.svg");

  const home = await getStatus(`${webUrl}/`);
  const csp = home.headers.get("content-security-policy") ?? "";
  assert(csp.includes("default-src 'self'"), "CSP default-src is missing");
  assert(!csp.includes("unsafe-eval"), "production CSP still allows unsafe-eval");
  assert(
    (home.headers.get("x-frame-options") ?? "").toUpperCase() === "DENY",
    "X-Frame-Options DENY is missing",
  );
  assert(
    (home.headers.get("x-content-type-options") ?? "").toLowerCase() === "nosniff",
    "X-Content-Type-Options nosniff is missing",
  );
  assert(home.headers.get("strict-transport-security"), "HSTS header is missing");
  await home.body?.cancel();
  ok("security headers (CSP without unsafe-eval, HSTS, frame/content-type guards)");

  const jwksResponse = await getStatus(`${webUrl}/api/auth/jwks`);
  assert(jwksResponse.status === 200, `web /api/auth/jwks returned ${jwksResponse.status}`);
  const jwks = await readJson<{ keys?: unknown[] }>(jwksResponse);
  assert((jwks.keys?.length ?? 0) > 0, "JWKS has no keys");
  ok(`Better Auth JWKS (${jwks.keys?.length ?? 0} key)`);

  const gallery = await getStatus(`${webUrl}/api/arcade/gallery?page=1&page_size=1`);
  assert(gallery.status === 200, `web /api/arcade/gallery returned ${gallery.status}`);
  await gallery.body?.cancel();
  const daily = await getStatus(`${webUrl}/api/arcade/daily`);
  assert(daily.status === 200, `web /api/arcade/daily returned ${daily.status}`);
  await daily.body?.cancel();
  const leaderboard = await getStatus(`${webUrl}/api/arcade/leaderboard`);
  assert(leaderboard.status === 200, `web /api/arcade/leaderboard returned ${leaderboard.status}`);
  await leaderboard.body?.cancel();
  const rewriteGuard = await getStatus(`${webUrl}/api/arcade/connections`);
  assert(
    rewriteGuard.status === 401,
    `web /api/arcade/connections rewrite returned ${rewriteGuard.status}, expected 401`,
  );
  ok("Next rewrites -> FastAPI (public gallery/daily/leaderboard + auth guard)");
}

async function checkAuthAndData(): Promise<void> {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const email = `smoke+${suffix}@example.com`;
  const password = `Smoke-${crypto.randomUUID()}-Aa1!`;
  const origin = webUrl;

  const signUp = await getStatus(`${webUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, name: "Deploy Smoke", password }),
  });
  assert(signUp.status === 200, `sign-up returned ${signUp.status}`);
  const signUpData = await readJson<SignUpResponse>(signUp);
  assert(signUpData.user?.email === email && signUpData.user.id, "sign-up did not return the user");
  const cookie = collectCookie(signUp);
  assert(cookie.includes("better-auth"), "sign-up did not set a session cookie");
  ok("sign-up + session cookie");

  const session = await getStatus(`${webUrl}/api/auth/get-session`, {
    headers: { cookie, origin },
  });
  assert(session.status === 200, `get-session returned ${session.status}`);
  const sessionData = await readJson<SignUpResponse>(session);
  assert(sessionData.user?.email === email, "session is not active after sign-up");
  ok("session lookup");

  const tokenResponse = await getStatus(`${webUrl}/api/auth/token`, {
    headers: { cookie, origin },
  });
  assert(tokenResponse.status === 200, `token endpoint returned ${tokenResponse.status}`);
  const tokenData = await readJson<TokenResponse>(tokenResponse);
  const token = tokenData.token;
  assert(typeof token === "string" && token.split(".").length === 3, "token is not a JWT");
  const auth = { authorization: `Bearer ${token}` };
  ok("JWT minted by Better Auth");

  const meResponse = await getStatus(`${webUrl}/api/arcade/me`, { headers: auth });
  assert(meResponse.status === 200, `web /api/arcade/me returned ${meResponse.status}`);
  const me = await readJson<{ id?: string; email?: string }>(meResponse);
  assert(me.id === signUpData.user.id, "FastAPI /api/me id does not match the auth user");
  ok("web rewrite + FastAPI JWT/JWKS verification (/api/arcade/me)");

  const providersResponse = await getStatus(`${webUrl}/api/arcade/providers`, {
    headers: auth,
  });
  assert(providersResponse.status === 200, `providers returned ${providersResponse.status}`);
  const providers = await readJson<unknown[]>(providersResponse);
  assert(Array.isArray(providers) && providers.length > 0, "provider catalog is empty");
  ok(`provider catalog (${providers.length} providers)`);

  const fakeKey = ["smoke", "fake", "credential", suffix].join("-");
  const createConnection = await getStatus(`${webUrl}/api/arcade/connections`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json", origin },
    body: JSON.stringify({
      provider: "openai",
      label: "Deploy smoke",
      model: "gpt-5.4-mini",
      api_key: fakeKey,
    }),
  });
  assert(
    createConnection.status === 201,
    `connection create returned ${createConnection.status}`,
  );
  const createText = await createConnection.text();
  assert(!createText.includes(fakeKey), "connection response echoed the raw API key");
  const created = JSON.parse(createText) as {
    id?: string;
    api_key_masked?: string;
    key_last4?: string;
  };
  assert(created.id && created.api_key_masked?.endsWith(fakeKey.slice(-4)), "masked key mismatch");
  const deleted = await getStatus(`${webUrl}/api/arcade/connections/${created.id}`, {
    method: "DELETE",
    headers: auth,
  });
  assert(deleted.status === 204, `connection delete returned ${deleted.status}`);
  await deleted.body?.cancel();
  ok("encrypted connection create -> masked read -> delete");

  const usageResponse = await getStatus(`${webUrl}/api/arcade/usage/summary`, {
    headers: auth,
  });
  assert(usageResponse.status === 200, `usage summary returned ${usageResponse.status}`);
  await usageResponse.body?.cancel();
  ok("usage summary (migrations + usage tables)");
}

async function main(): Promise<void> {
  console.log(`Live smoke: web=${webUrl} api=${apiUrl}`);
  await checkApi();
  await checkWeb();
  await checkAuthAndData();
  console.log(`\nLive smoke passed (${steps.length} checks).`);
}

main().catch((error: unknown) => {
  console.error(`\nLIVE SMOKE FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
