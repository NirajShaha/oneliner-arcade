import { createRemoteJWKSet, jwtVerify } from "jose";

const baseUrl = (process.env.SMOKE_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const password = "SmokeTest123!";

interface AuthUser {
  id: string;
  email: string;
  name: string;
}

interface AuthResponse {
  user?: AuthUser;
  token?: string;
  session?: { id?: string };
  message?: string;
}

function collectCookie(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
  return cookies
    .filter(Boolean)
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Smoke test failed: ${message}`);
  }
}

async function request(
  path: string,
  init: RequestInit & { cookie?: string } = {},
): Promise<{ response: Response; data: AuthResponse; cookie: string }> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (init.cookie) {
    headers.set("cookie", init.cookie);
  }
  headers.set("origin", baseUrl);
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  let data: AuthResponse = {};
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      data = parsed && typeof parsed === "object" ? (parsed as AuthResponse) : {};
    } catch {
      data = { message: text };
    }
  }
  return { response, data, cookie: collectCookie(response) };
}

async function main(): Promise<void> {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const email = `smoke+${suffix}@example.com`;
  const name = "Smoke Tester";

  const signUp = await request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, name, password }),
  });
  assert(signUp.response.ok, `sign-up returned ${signUp.response.status}: ${signUp.data.message ?? ""}`);
  assert(signUp.data.user?.email === email, "sign-up response should include the new user");
  assert(signUp.cookie.includes("better-auth"), "sign-up should set a Better Auth session cookie");
  console.log(`✓ sign-up: ${email}`);

  const session = await request("/api/auth/get-session", { cookie: signUp.cookie });
  assert(session.response.ok && session.data.user?.email === email, "session should be active after sign-up");
  console.log(`✓ session: ${session.data.user.name} (${session.data.user.id})`);

  const guardedPage = await fetch(`${baseUrl}/account`, {
    headers: { cookie: signUp.cookie },
    redirect: "manual",
  });
  assert(guardedPage.status === 200, `signed-in /account should render 200, got ${guardedPage.status}`);
  const signedOutPage = await fetch(`${baseUrl}/account`, { redirect: "manual" });
  assert(
    signedOutPage.status === 307 || signedOutPage.status === 302,
    `signed-out /account should redirect, got ${signedOutPage.status}`,
  );
  assert(
    (signedOutPage.headers.get("location") ?? "").includes("/login"),
    "signed-out /account redirect should point at /login",
  );
  console.log("✓ Next proxy: /account guarded for signed-in users and redirects when signed out");

  const tokenResponse = await request("/api/auth/token", { cookie: signUp.cookie });
  assert(tokenResponse.response.ok, `token endpoint returned ${tokenResponse.response.status}`);
  const token = tokenResponse.data.token;
  assert(typeof token === "string" && token.split(".").length === 3, "token endpoint should return a JWT");
  console.log(`✓ jwt minted: ${token.slice(0, 24)}…`);

  const jwksResponse = await fetch(`${baseUrl}/api/auth/jwks`);
  assert(jwksResponse.ok, `jwks endpoint returned ${jwksResponse.status}`);
  const jwksJson = (await jwksResponse.json()) as { keys?: unknown[] };
  assert((jwksJson.keys?.length ?? 0) > 0, "JWKS must expose at least one key");
  console.log(`✓ jwks: ${jwksJson.keys?.length ?? 0} key(s)`);

  const remoteJwks = createRemoteJWKSet(new URL(`${baseUrl}/api/auth/jwks`));
  const verified = await jwtVerify(token, remoteJwks, { issuer: baseUrl, audience: baseUrl });
  assert(verified.payload.sub === signUp.data.user.id, "JWT sub should match the Better Auth user id");
  console.log("✓ jwt verified with remote JWKS (issuer + audience + signature)");

  const fastApiUrl = (process.env.FASTAPI_URL ?? "").replace(/\/+$/, "");
  if (fastApiUrl) {
    const meResponse = await fetch(`${fastApiUrl}/api/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert(meResponse.ok, `FastAPI /api/me returned ${meResponse.status}`);
    const me = (await meResponse.json()) as { id?: string; email?: string };
    assert(me.id === signUp.data.user.id, "FastAPI /api/me user id should match Better Auth user id");
    assert(me.email === email, "FastAPI /api/me email should match");
    const unauthorized = await fetch(`${fastApiUrl}/api/me`);
    assert(unauthorized.status === 401, "FastAPI /api/me should reject a missing token with 401");
    console.log("✓ FastAPI /api/me: accepts JWT, rejects missing token (401)");
  }

  const signOut = await request("/api/auth/sign-out", {
    method: "POST",
    cookie: signUp.cookie,
    body: JSON.stringify({}),
  });
  assert(signOut.response.ok, `sign-out returned ${signOut.response.status}`);
  const afterSignOut = await request("/api/auth/get-session", { cookie: signUp.cookie });
  assert(!afterSignOut.data.user, "session should be empty after sign-out");
  console.log("✓ sign-out clears the session");

  const signIn = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  assert(signIn.response.ok && signIn.cookie.includes("better-auth"), "email sign-in should succeed");
  const sessionAfterSignIn = await request("/api/auth/get-session", { cookie: signIn.cookie });
  assert(sessionAfterSignIn.data.user?.email === email, "session should be active after sign-in");
  console.log("✓ sign-in: works again with email + password");

  console.log("\nAuth smoke test passed.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
