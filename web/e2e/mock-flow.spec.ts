import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

import {
  addConnectionViaUi,
  escapeRegExp,
  generateViaUi,
  monitorBrowserIssues,
  publishViaUi,
  registerViaUi,
  testProviderKey,
  uniqueEmail,
  uniqueToken,
} from "./helpers";

test("full two-player arcade loop works with the mock provider", async ({ page }) => {
  const issues = await monitorBrowserIssues(page);
  const token = uniqueToken("flow");

  // Player A: register -> add masked connection -> generate a Catcher game.
  await registerViaUi(page, {
    name: "Asha E2E",
    email: uniqueEmail("asha"),
    nextPath: "/play",
  });
  await expect(page.getByLabel("Game prompt")).toBeVisible();
  const ashaKey = testProviderKey("asha-1234");
  await addConnectionViaUi(page, {
    label: "Asha E2E key",
    apiKey: ashaKey,
    test: true,
  });

  const promptA = `Catcher ${token} samosas`;
  const { title: titleA, slug: slugA } = await generateViaUi(page, {
    prompt: promptA,
    template: "Catcher",
  });

  // Keyboard controls in the generated game.
  await page.getByRole("button", { name: "Play now" }).click();
  await expect(page.getByRole("button", { name: "Pause game" })).toBeVisible();
  const timeBadge = page.locator("span", { hasText: /^TIME / }).first();
  const timeBefore = await timeBadge.innerText();
  await expect
    .poll(() => timeBadge.innerText(), { timeout: 5_000 })
    .not.toBe(timeBefore);
  await page.keyboard.press("p");
  await expect(page.getByText("Take a breath.")).toBeVisible();
  await page.keyboard.press("p");
  await expect(page.getByText("Take a breath.")).toBeHidden();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");

  // Dashboard: publish + set a limit that triggers the 50% alert, then ack it.
  await publishViaUi(page, titleA);
  await page.locator("#limit-daily-generations").fill("2");
  await page.locator("#limit-alert-percent").fill("50");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/near limit/i).first()).toBeVisible({ timeout: 15_000 });
  const alertRow = page.getByRole("listitem", { name: "Alert Daily generations" });
  await expect(alertRow).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Acknowledge Daily generations alert" }).click();
  await expect(alertRow).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText("No unacknowledged alerts.")).toBeVisible();

  // Public share page: headers, like, play count, and share card PNG download.
  const shareResponse = await page.goto(`/g/${slugA}`);
  expect(shareResponse?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  await expect(page.getByRole("heading", { level: 1, name: titleA })).toBeVisible();
  await page.getByRole("button", { name: "Like", exact: true }).click();
  await expect(page.getByRole("button", { name: "Liked", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const playResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes(`/api/arcade/share/games/${slugA}/play`) &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Play now" }).click();
  const playResponse = await playResponsePromise;
  expect(playResponse.ok()).toBe(true);
  expect((await playResponse.json()).plays).toBe(1);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download share card" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/-oneliner-arcade-card\.png$/);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  const png = await readFile(downloadPath as string);
  expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(png.byteLength).toBeGreaterThan(10_000);

  // Daily board: A submits, cannot vote for their own game.
  await page.goto("/daily");
  const selectA = page.locator("#daily-game-select");
  await expect(selectA).toBeVisible({ timeout: 15_000 });
  const optionA = await selectA
    .locator("option", { hasText: titleA })
    .getAttribute("value");
  expect(optionA).toBeTruthy();
  await selectA.selectOption(optionA as string);
  await page.getByRole("button", { name: "Submit to daily drop" }).click();
  await expect(
    page.getByText(
      new RegExp(`Submitted "${escapeRegExp(titleA)}" to today's theme`),
    ),
  ).toBeVisible({ timeout: 15_000 });
  const ownEntry = page.getByRole("listitem", { name: `Daily entry ${titleA}` });
  await expect(ownEntry).toBeVisible();
  await ownEntry.getByRole("button", { name: `Vote for ${titleA}` }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "You cannot vote for your own game." }),
  ).toBeVisible();

  // Player B signs up, publishes a Runner game and enters the daily board.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/");
  await registerViaUi(page, {
    name: "Ravi E2E",
    email: uniqueEmail("ravi"),
    nextPath: "/play",
  });
  await expect(page.getByLabel("Game prompt")).toBeVisible();
  const raviKey = testProviderKey("ravi-5678");
  await addConnectionViaUi(page, {
    label: "Ravi E2E key",
    apiKey: raviKey,
  });
  const promptB = `Runner ${token} rickshaw`;
  const { title: titleB, slug: slugB } = await generateViaUi(page, {
    prompt: promptB,
    template: "Runner",
  });
  await publishViaUi(page, titleB);

  await page.goto("/daily");
  const selectB = page.locator("#daily-game-select");
  await expect(selectB).toBeVisible({ timeout: 15_000 });
  const optionB = await selectB
    .locator("option", { hasText: titleB })
    .getAttribute("value");
  expect(optionB).toBeTruthy();
  await selectB.selectOption(optionB as string);
  await page.getByRole("button", { name: "Submit to daily drop" }).click();
  await expect(
    page.getByText(
      new RegExp(`Submitted "${escapeRegExp(titleB)}" to today's theme`),
    ),
  ).toBeVisible({ timeout: 15_000 });

  // B votes A's entry: on -> off -> on with live counts.
  const entryA = page.getByRole("listitem", { name: `Daily entry ${titleA}` });
  await expect(entryA).toBeVisible();
  const voteCountA = entryA.locator("span.font-display.text-2xl");
  await expect(voteCountA).toHaveText("0");
  await entryA.getByRole("button", { name: `Vote for ${titleA}` }).click();
  const votedButton = entryA.getByRole("button", { name: `Voted for ${titleA}` });
  await expect(votedButton).toHaveAttribute("aria-pressed", "true");
  await expect(voteCountA).toHaveText("1");
  await votedButton.click();
  await expect(entryA.getByRole("button", { name: `Vote for ${titleA}` })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(voteCountA).toHaveText("0");
  await entryA.getByRole("button", { name: `Vote for ${titleA}` }).click();
  await expect(voteCountA).toHaveText("1");

  // Gallery: cards, leaderboard, template filter, sort, search and empty state.
  await page.goto("/gallery");
  const grid = page.locator("main ul.grid > li");
  await expect(grid.filter({ hasText: titleA })).toHaveCount(1, { timeout: 15_000 });
  await expect(grid.filter({ hasText: titleB })).toHaveCount(1);
  await expect(page.locator("aside li").first()).toContainText(titleA);

  await page.getByRole("link", { name: "Catcher", exact: true }).click();
  await expect.poll(() => new URL(page.url()).search).toBe("?template=catcher");
  await expect(grid.filter({ hasText: titleA })).toHaveCount(1);
  await expect(grid.filter({ hasText: titleB })).toHaveCount(0);

  await page.getByRole("link", { name: "All", exact: true }).click();
  await expect.poll(() => new URL(page.url()).search).toBe("");
  await expect(grid.filter({ hasText: titleA })).toHaveCount(1);

  await page.getByRole("link", { name: "Top liked", exact: true }).click();
  await expect.poll(() => new URL(page.url()).search).toBe("?sort=top");
  await page.locator("#gallery-search").fill(token);
  await page.locator('form[action="/gallery"] button[type="submit"]').click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(token);
  await expect(grid).toHaveCount(2);
  await expect(grid.first()).toContainText(titleA);

  await page.locator("#gallery-search").fill(`Catcher ${token}`);
  await page.locator('form[action="/gallery"] button[type="submit"]').click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(
    `Catcher ${token}`,
  );
  await expect(grid).toHaveCount(1);
  await expect(grid.first()).toContainText(titleA);

  await page.locator("#gallery-search").fill(`zzz-${token}`);
  await page.locator('form[action="/gallery"] button[type="submit"]').click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(`zzz-${token}`);
  await expect(grid).toHaveCount(0);
  await expect(page.getByText("No cabinets match those filters.")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).first().click();
  await expect.poll(() => new URL(page.url()).search).toBe("");
  await expect(grid.filter({ hasText: titleA })).toHaveCount(1);
  await expect(grid.filter({ hasText: titleB })).toHaveCount(1);

  // CSP stayed clean across the whole browser loop (including blob PNG download).
  expect(await issues.getCspViolations()).toEqual([]);
  expect(issues.pageErrors).toEqual([]);
  expect(
    issues.consoleErrors.filter((text) => !text.includes("Failed to load resource")),
  ).toEqual([]);
  expect(slugB).toBeTruthy();
});
