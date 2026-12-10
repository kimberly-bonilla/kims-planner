import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * WCAG 2.1 AA check with axe (NFR-8), shared by every browser test.
 *
 * Waits for the page's <title> first: Next.js can stream metadata in just
 * after the page appears, and axe's "document-title" rule failed when it ran
 * in that gap (a flaky calendar test after Slice 11).
 */
export async function expectNoA11yViolations(page: Page) {
  await expect(page).toHaveTitle(/\S/);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}
