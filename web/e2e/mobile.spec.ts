import { expect, test } from "@playwright/test";

import { monitorBrowserIssues } from "./helpers";

test("mobile 375px layout has no overflow and touch controls work", async ({ page }) => {
  const issues = await monitorBrowserIssues(page);
  expect(
    await page.evaluate(() => "ontouchstart" in window || navigator.maxTouchPoints > 0),
  ).toBe(true);

  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /TYPE IT\./i }),
  ).toBeVisible();
  const landingOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(landingOverflow).toBe(0);
  const headerFits = await page.evaluate(() => {
    const header = document.querySelector("header");
    if (!header) return false;
    return header.scrollWidth <= document.documentElement.clientWidth + 1;
  });
  expect(headerFits).toBe(true);

  // Touch the live demo playfield and the hold buttons without errors.
  const demo = page.getByRole("group", { name: /Live demo game/i });
  await demo.scrollIntoViewIfNeeded();
  const demoBox = await demo.boundingBox();
  expect(demoBox).toBeTruthy();
  await page.touchscreen.tap(
    (demoBox?.x ?? 0) + (demoBox?.width ?? 0) * 0.75,
    (demoBox?.y ?? 0) + (demoBox?.height ?? 0) * 0.8,
  );
  await page.getByRole("button", { name: "Hold to move basket left" }).tap();

  // Touch controls on the engine bench GamePlayer.
  await page.goto("/engine");
  await page.getByRole("button", { name: "Play now" }).tap();
  await expect(page.getByRole("button", { name: "Pause game" })).toBeVisible();
  const canvas = page.getByLabel(/game canvas/i);
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).toBeTruthy();
  await page.touchscreen.tap(
    (canvasBox?.x ?? 0) + (canvasBox?.width ?? 0) * 0.8,
    (canvasBox?.y ?? 0) + (canvasBox?.height ?? 0) * 0.8,
  );
  await page.getByRole("button", { name: "Pause game" }).tap();
  await expect(page.getByText("Take a breath.")).toBeVisible();
  await page.getByRole("button", { name: "Resume", exact: true }).tap();
  await expect(page.getByText("Take a breath.")).toBeHidden();
  const engineOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(engineOverflow).toBe(0);

  for (const route of ["/gallery", "/daily"]) {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, route).toBe(0);
    const headerFitsRoute = await page.evaluate(
      () => (document.querySelector("header")?.scrollWidth ?? 0) <= window.innerWidth + 1,
    );
    expect(headerFitsRoute, route).toBe(true);
  }

  expect(await issues.getCspViolations()).toEqual([]);
  expect(issues.pageErrors).toEqual([]);
  expect(issues.consoleErrors).toEqual([]);
});
