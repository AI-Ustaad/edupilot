import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Minimal toolchain smoke spec (local build only, never prod).
// Proves Playwright + axe wiring; extend per critical journey.
test.describe("toolchain smoke", () => {
  test("login page renders and has no critical axe violations", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page).toHaveTitle(/EduPilot/i);
    await expect(page.locator('input[type="email"]')).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const critical = results.violations.filter(
      (v) => v.impact === "critical"
    );
    expect(critical).toEqual([]);
  });
});
