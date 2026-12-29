import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { registerViaUi, uniqueEmail } from "./helpers";

async function expectNoSeriousViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious,
    `${label} axe violations:\n${serious
      .map(
        (violation) =>
          `${violation.id} (${violation.impact}): ${violation.help}\n  ${violation.nodes
            .map((node) => node.target.join(" "))
            .join("\n  ")}`,
      )
      .join("\n")}`,
  ).toEqual([]);
}

test("public pages have no serious axe accessibility violations", async ({ page }) => {
  for (const route of ["/", "/gallery", "/daily", "/login", "/register", "/engine"]) {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    await expectNoSeriousViolations(page, route);
  }
});

test("signed-in pages have no serious axe violations and modal traps focus", async ({
  page,
}) => {
  await registerViaUi(page, {
    name: "Axe Tester",
    email: uniqueEmail("axe"),
    nextPath: "/play",
  });
  await expect(page.getByLabel("Game prompt")).toBeVisible();
  await expectNoSeriousViolations(page, "/play");

  await page.goto("/account");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSeriousViolations(page, "/account");

  await page.goto("/dashboard");
  await expect(page.getByText("Welcome back, Axe.")).toBeVisible();
  await expect(page.getByText("No games yet.")).toBeVisible();
  await expectNoSeriousViolations(page, "/dashboard");

  await page.goto("/daily");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expectNoSeriousViolations(page, "/daily (signed in)");

  // Connections modal: initial focus, wrap both ways, Escape restores focus.
  await page.goto("/play");
  await expect(page.getByText(/No AI connection yet|Manage connections/)).toBeVisible();
  const trigger = page.getByRole("button", { name: "AI connections" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Bring your own AI key" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button", { name: "Close AI connections" })).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Save connection" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Close AI connections" })).toBeFocused();
  for (let index = 0; index < 7; index += 1) {
    await page.keyboard.press("Tab");
    expect(
      await dialog.evaluate((element) => element.contains(document.activeElement)),
    ).toBe(true);
  }

  await expectNoSeriousViolations(page, "connections modal");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
