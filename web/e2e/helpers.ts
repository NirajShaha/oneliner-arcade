import { expect, type Page } from "@playwright/test";

export const TEST_PASSWORD = "E2eTestPass123!";

export function uniqueToken(prefix = "e2e"): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function uniqueEmail(prefix = "player"): string {
  return `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** Mirrors MockProvider._title_for / _clip(prompt, 40). */
export function mockTitle(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, " ").trim();
  return cleaned.length <= 40 ? cleaned : cleaned.slice(0, 40).trimEnd();
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Throwaway provider-key string for E2E, never a real key format. */
export function testProviderKey(tag: string): string {
  return `unit-test-${tag}`;
}

export async function registerViaUi(
  page: Page,
  options: { name: string; email: string; nextPath?: string },
): Promise<void> {
  const query = options.nextPath ? `?next=${encodeURIComponent(options.nextPath)}` : "";
  await page.goto(`/register${query}`);
  await page.getByLabel("Name").fill(options.name);
  await page.getByLabel("Email").fill(options.email);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).not.toHaveURL(/\/register/, { timeout: 20_000 });
  if (options.nextPath) {
    const targetPath = new URL(options.nextPath, "http://127.0.0.1:3000").pathname;
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe(
      targetPath,
    );
  }
}

export async function addConnectionViaUi(
  page: Page,
  options: { label: string; apiKey: string; test?: boolean },
): Promise<void> {
  await page.getByRole("button", { name: "AI connections" }).click();
  const dialog = page.getByRole("dialog", { name: "Bring your own AI key" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Connection label").fill(options.label);
  await dialog.getByLabel("API key").fill(options.apiKey);
  await dialog.getByRole("button", { name: "Save connection" }).click();

  const row = dialog.getByRole("listitem", { name: `Connection ${options.label}` });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText(`••••${options.apiKey.slice(-4)}`);
  await expect(dialog).not.toContainText(options.apiKey);

  if (options.test) {
    await row.getByRole("button", { name: `Test ${options.label}` }).click();
    await expect(row.getByText("Works", { exact: true })).toBeVisible({ timeout: 15_000 });
  }

  await page.getByRole("button", { name: "Close AI connections" }).click();
  await expect(dialog).toBeHidden();
}

export async function generateViaUi(
  page: Page,
  options: { prompt: string; template: "Auto" | "Catcher" | "Runner" | "Whack" | "Match" },
): Promise<{ title: string; slug: string }> {
  await page.getByLabel("Game prompt").fill(options.prompt);
  await page
    .getByRole("group", { name: "Template hint" })
    .getByRole("button", { name: options.template, exact: true })
    .click();
  await page.getByRole("button", { name: "Generate game" }).click();
  const slugLine = page.getByText(/Saved slug/i);
  await expect(slugLine).toBeVisible({ timeout: 25_000 });
  const text = (await slugLine.textContent()) ?? "";
  const match = text.match(/([a-z0-9]+(?:-[a-z0-9]+)+)/i);
  expect(match?.[1], `could not read slug from "${text}"`).toBeTruthy();
  const slug = (match?.[1] ?? "").toLowerCase();
  await expect(page.getByRole("button", { name: "Play now" })).toBeVisible();
  return { title: mockTitle(options.prompt), slug };
}

export async function publishViaUi(page: Page, title: string): Promise<void> {
  await page.goto("/dashboard");
  const card = page.getByRole("listitem", { name: `Game ${title}` });
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByRole("button", { name: `Publish ${title}` }).click();
  await expect(card.getByRole("button", { name: `Unpublish ${title}` })).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    card.getByRole("link", { name: `Open share page for ${title}` }),
  ).toBeVisible();
}

export interface BrowserIssueMonitor {
  consoleErrors: string[];
  pageErrors: string[];
  getCspViolations: () => Promise<string[]>;
}

export async function monitorBrowserIssues(page: Page): Promise<BrowserIssueMonitor> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    const violations: string[] = [];
    (window as unknown as { __cspViolations?: string[] }).__cspViolations = violations;
    document.addEventListener("securitypolicyviolation", (event) => {
      violations.push(
        `${event.effectiveDirective} blocked ${event.blockedURI || event.sourceFile || "inline"}`,
      );
    });
  });
  return {
    consoleErrors,
    pageErrors,
    getCspViolations: () =>
      page.evaluate(
        () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
      ),
  };
}
