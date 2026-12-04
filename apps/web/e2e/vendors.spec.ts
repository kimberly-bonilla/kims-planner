import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Creates real accounts and uses the sample vendors from supabase/seed.sql,
 * so only runs against the local Supabase stack (CI).
 */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

async function signUp(page: Page, label: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Robin Vale");
  await page.getByLabel("Email").fill(`e2e-vendors-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

const status = (page: Page) => page.getByRole("status").filter({ hasText: /vendor/ });

test("browse, filter, search and open vendor profiles (VND-1, VND-2)", async ({ page }, testInfo) => {
  await signUp(page, testInfo.project.name);

  // The directory is in the main navigation, even before an event exists.
  await page.getByRole("link", { name: "Vendors", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/vendors$/);
  await expect(page.getByRole("heading", { level: 1, name: "Vendor directory" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "All vendors" })).toBeVisible();
  await expect(status(page)).toHaveText("30 vendors");
  await expect(page.getByRole("article")).toHaveCount(24);
  await expectNoA11yViolations(page);
  await expectNoSidewaysScroll(page);

  // Pages
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/\/app\/vendors\?page=2$/);
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(6);

  // Category filter (chips are links, so the URL changes and page 1 is shown)
  await page.getByRole("link", { name: "Bakers", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/vendors\?category=bakers$/);
  await expect(page.getByRole("heading", { level: 2, name: "Bakers" })).toBeVisible();
  await expect(status(page)).toHaveText("3 vendors");
  await expect(page.getByRole("link", { name: "Bakers", exact: true })).toHaveAttribute("aria-current", "page");
  // The unpublished sample bakery never appears.
  await expect(page.getByText("Hidden Draft Bakery")).toHaveCount(0);

  // City filter, applied with the Search button
  await page.getByLabel("City").selectOption("Toronto");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/app\/vendors\?category=bakers&city=Toronto$/);
  await expect(page.getByRole("heading", { level: 2, name: "Bakers in Toronto" })).toBeVisible();
  await expect(status(page)).toHaveText("1 vendor");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Sweet Layers Bakery" })).toBeVisible();

  // Back button returns to the previous filters
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/vendors\?category=bakers$/);
  await expect(status(page)).toHaveText("3 vendors");

  // Text search across names and descriptions, every word
  await page.getByRole("link", { name: "All", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/vendors$/);
  await page.getByLabel("Search", { exact: true }).fill("  gluten   free ");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/app\/vendors\?q=gluten%20free$/);
  await expect(status(page)).toHaveText("1 vendor matching “gluten free”");

  // Profile (VND-2)
  await page.getByRole("link", { name: "Sweet Layers Bakery" }).click();
  await expect(page).toHaveURL(/\/app\/vendors\/[0-9a-f-]{36}\?from=/);
  await expect(page.getByRole("heading", { level: 1, name: "Sweet Layers Bakery" })).toBeVisible();
  await expect(page.getByText("Baker · Toronto")).toBeVisible();
  await expect(page.getByText(/gluten-free tastings/)).toBeVisible();
  await expect(page.getByRole("link", { name: "hello@sweetlayers.example.com" })).toHaveAttribute(
    "href",
    "mailto:hello@sweetlayers.example.com",
  );
  await expect(page.getByRole("link", { name: "(416) 555-0101" })).toHaveAttribute("href", "tel:4165550101");
  const website = page.getByRole("link", { name: "sweetlayers.example.com (opens in a new tab)" });
  await expect(website).toHaveAttribute("href", "https://sweetlayers.example.com");
  await expect(website).toHaveAttribute("target", "_blank");
  await expect(website).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page).toHaveTitle(/Sweet Layers Bakery/);
  await expectNoA11yViolations(page);
  await expectNoSidewaysScroll(page);

  // "Back to vendors" returns to the same search
  await page.getByRole("link", { name: "Back to vendors" }).click();
  await expect(page).toHaveURL(/\/app\/vendors\?q=gluten%20free$/);
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("gluten free");

  // No results, then clear filters
  await page.getByLabel("Search", { exact: true }).fill("no such vendor anywhere");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("No vendors match your search.")).toBeVisible();
  await expect(status(page)).toHaveText("0 vendors matching “no such vendor anywhere”");
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/app\/vendors$/);
  await expect(status(page)).toHaveText("30 vendors");
});

test("unknown or malformed vendor links are a 404, and odd URLs fall back safely", async ({ page }, testInfo) => {
  await signUp(page, `404-${testInfo.project.name}`);

  expect((await page.goto("/app/vendors/00000000-0000-4000-8000-000000000000"))?.status()).toBe(404);
  expect((await page.goto("/app/vendors/not-a-uuid"))?.status()).toBe(404);

  // An unknown category and a bad page number are ignored rather than erroring.
  const res = await page.goto("/app/vendors?category=plumbers&page=abc");
  expect(res?.status()).toBe(200);
  await expect(status(page)).toHaveText("30 vendors");

  // A crafted "from" can't send "Back to vendors" anywhere but the directory.
  await page.goto("/app/vendors?q=Sweet%20Layers");
  await page.getByRole("link", { name: "Sweet Layers Bakery" }).click();
  // Wait for the client-side navigation to finish before reading the address.
  await expect(page).toHaveURL(/\/app\/vendors\/[0-9a-f-]{36}\?from=/);
  const profileUrl = new URL(page.url());
  profileUrl.searchParams.set("from", "https://evil.example.com");
  await page.goto(profileUrl.toString());
  await expect(page.getByRole("link", { name: "Back to vendors" })).toHaveAttribute("href", "/app/vendors");
});

test("signed-out visitors are sent to log in", async ({ page }) => {
  await page.goto("/app/vendors");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fvendors$/);
});
