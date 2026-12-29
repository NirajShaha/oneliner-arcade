import { expect, test } from "@playwright/test";

import { monitorBrowserIssues } from "./helpers";

test("signed-out guards redirect to login with the next path", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to the arcade" })).toBeVisible();

  await page.goto("/play?prompt=hello");
  await expect(page).toHaveURL(/\/login\?next=%2Fplay%3Fprompt%3Dhello$/);

  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
});

test("landing page has sections, skip link and working keyboard focus", async ({ page }) => {
  const issues = await monitorBrowserIssues(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /TYPE IT\./i }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Gallery", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Daily", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("group", { name: /Live demo game/i })).toBeVisible();
  const icon = page.locator('link[rel="icon"]');
  const iconHref = await icon.getAttribute("href");
  expect(iconHref).toContain("icon.svg");
  const iconResponse = await page.request.get(iconHref as string);
  expect(iconResponse.status()).toBe(200);
  expect(iconResponse.headers()["content-type"]).toContain("image/svg+xml");

  // First Tab reveals the skip link; Enter jumps to #main.
  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "Skip to main content" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);

  expect(await issues.getCspViolations()).toEqual([]);
  expect(issues.pageErrors).toEqual([]);
  expect(issues.consoleErrors).toEqual([]);
});

test("responses carry strict security headers and production CSP", async ({ request }) => {
  for (const path of ["/", "/gallery", "/daily", "/login", "/register"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const headers = response.headers();
    const csp = headers["content-security-policy"] ?? "";
    expect(csp, path).toContain("default-src 'self'");
    expect(csp, path).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp, path).not.toContain("unsafe-eval");
    expect(csp, path).toContain("object-src 'none'");
    expect(csp, path).toContain("base-uri 'self'");
    expect(csp, path).toContain("form-action 'self'");
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).toContain("img-src 'self' data: blob:");
    expect(csp, path).toContain("connect-src 'self'");
    expect(headers["strict-transport-security"], path).toContain("max-age=31536000");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"], path).toContain("camera=()");
    expect(headers["cross-origin-opener-policy"], path).toBe("same-origin");
    expect(headers["cross-origin-resource-policy"], path).toBe("same-origin");
    expect(headers["x-dns-prefetch-control"], path).toBe("off");
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("public pages show friendly empty, closed and not-found states", async ({ page }) => {
  const issues = await monitorBrowserIssues(page);

  const missing = await page.goto("/g/missing-e2e-slug-0000");
  expect(missing?.status()).toBe(404);
  await expect(page.getByText(/could not be found|404/i).first()).toBeVisible();

  await page.goto("/daily?date=2099-01-01");
  await expect(
    page.getByRole("heading", { name: "That daily theme is not available." }),
  ).toBeVisible();

  await page.goto("/daily?date=not-a-date");
  await expect(
    page.getByRole("heading", { name: "That daily theme is not available." }),
  ).toBeVisible();

  await page.goto("/daily?date=2020-01-01");
  await expect(page.getByText("Voting closed")).toBeVisible();
  await expect(
    page.getByText("Submissions and voting are closed for this date."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open today's board" })).toBeVisible();

  await page.goto("/gallery?template=catcher&q=no-such-game-zzzz");
  await expect(page.getByText("No cabinets match those filters.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear filters" }).first()).toBeVisible();

  expect(await issues.getCspViolations()).toEqual([]);
  expect(issues.pageErrors).toEqual([]);
});
