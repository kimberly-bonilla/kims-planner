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

async function signUp(page: Page, label: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Jordan Reyes");
  await page.getByLabel("Email").fill(`e2e-saved-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function createEvent(page: Page) {
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Jordan & Ash's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

const heart = (page: Page, name: string) => page.getByRole("button", { name: `Save ${name}`, exact: true });
const announced = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("save vendors and track their status (VND-3, VST-1)", async ({ page }, testInfo) => {
  await signUp(page, testInfo.project.name);
  const eventUrl = await createEvent(page);

  // The dashboard invites you to the directory.
  const vendorsCard = page.getByRole("region", { name: "Vendors" });
  await expect(vendorsCard.getByRole("link", { name: "Find vendors" })).toBeVisible();

  // Save two bakers with the heart on their cards.
  await page.goto("/app/vendors?category=bakers");
  await expect(page.getByRole("link", { name: "My vendors (0)" })).toBeVisible();
  await expect(heart(page, "Sweet Layers Bakery")).toHaveAttribute("aria-pressed", "false");
  await heart(page, "Sweet Layers Bakery").click();
  await expect(heart(page, "Sweet Layers Bakery")).toHaveAttribute("aria-pressed", "true");
  await expect(announced(page, "Sweet Layers Bakery was saved to My vendors.")).toBeAttached();
  await heart(page, "Sugar & Lace Cakes").click();
  await expect(page.getByRole("link", { name: "My vendors (2)" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Save a florist from its profile.
  await page.goto("/app/vendors?category=florists");
  await page.getByRole("link", { name: "Bloom Theory" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Bloom Theory" })).toBeVisible();
  await page.getByRole("button", { name: "Save to My vendors" }).click();
  await expect(page.getByRole("button", { name: "Remove from My vendors" })).toBeVisible();
  await expect(page.getByText("Status:")).toBeVisible();
  await expectNoA11yViolations(page);

  // My vendors: grouped by category, all Saved.
  await page.getByRole("link", { name: "Change it in My vendors" }).click();
  await expect(page).toHaveURL(`${eventUrl}/vendors`);
  await expect(page.getByRole("heading", { level: 1, name: "My vendors" })).toBeVisible();
  await expect(page.getByRole("link", { name: "My vendors (3)" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 2, name: "Bakers (2)" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Florists (1)" })).toBeVisible();
  await expect(page.getByTestId("saved-vendor-summary")).toHaveText("3 vendors · 3 saved");
  // "Vendors" stays highlighted in the main navigation.
  await expect(page.locator('a[aria-current="page"]').filter({ hasText: /^Vendors$/ }).first()).toBeAttached();

  // Change statuses; they survive a reload.
  await page.getByLabel("Status for Sweet Layers Bakery").selectOption("contacted");
  await expect(announced(page, "Sweet Layers Bakery is now contacted.")).toBeAttached();
  await page.getByLabel("Status for Bloom Theory").selectOption("confirmed");
  // Confirming goes through the budget check (Slice 9); this event has no budget yet.
  await expect(announced(page, "Bloom Theory is confirmed. Add a Flowers budget line to track the price.")).toBeAttached();
  await expect(page.getByRole("button", { name: "Add a Flowers budget line for Bloom Theory" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Status for Sweet Layers Bakery")).toHaveValue("contacted");
  await expect(page.getByLabel("Status for Bloom Theory")).toHaveValue("confirmed");
  await expect(page.getByTestId("saved-vendor-summary")).toHaveText("3 vendors · 1 confirmed · 1 contacted · 1 saved");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expectNoA11yViolations(page);

  // Remove one (with confirmation).
  await page.getByRole("button", { name: "Remove Sugar & Lace Cakes" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove Sugar & Lace Cakes from My vendors?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Bakers (1)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sugar & Lace Cakes" })).toHaveCount(0);

  // In the directory, un-hearting a vendor past Saved asks first.
  await page.goto("/app/vendors?category=bakers");
  await expect(heart(page, "Sugar & Lace Cakes")).toHaveAttribute("aria-pressed", "false");
  await heart(page, "Sweet Layers Bakery").click();
  const ask = page.getByRole("dialog", { name: "Remove Sweet Layers Bakery from My vendors?" });
  await expect(ask).toContainText("Its status (Contacted) will be lost.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(heart(page, "Sweet Layers Bakery")).toHaveAttribute("aria-pressed", "true");

  // A vendor still at Saved is removed straight away.
  await heart(page, "Windy City Wedding Cakes").click();
  await expect(page.getByRole("link", { name: "My vendors (3)" })).toBeVisible();
  await heart(page, "Windy City Wedding Cakes").click();
  await expect(page.getByRole("link", { name: "My vendors (2)" })).toBeVisible();
  await page.reload();
  await expect(heart(page, "Windy City Wedding Cakes")).toHaveAttribute("aria-pressed", "false");

  // The dashboard card sums it up.
  await page.goto(eventUrl);
  await expect(vendorsCard).toContainText("2 vendors");
  await expect(vendorsCard).toContainText("1 confirmed · 1 contacted");
  await vendorsCard.getByRole("link", { name: "Open My vendors" }).click();
  await expect(page).toHaveURL(`${eventUrl}/vendors`);
});

test("without an event there's nothing to save to yet", async ({ page }, testInfo) => {
  await signUp(page, `noevent-${testInfo.project.name}`);
  await page.goto("/app/vendors?category=bakers");
  await expect(page.getByRole("link", { name: "Create your event" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save / })).toHaveCount(0);
  await page.getByRole("link", { name: "Sweet Layers Bakery" }).click();
  await expect(page.getByRole("button", { name: "Save to My vendors" })).toHaveCount(0);
});

test("My vendors needs your own event", async ({ page }, testInfo) => {
  await signUp(page, `other-${testInfo.project.name}`);
  expect((await page.goto("/app/events/00000000-0000-4000-8000-000000000000/vendors"))?.status()).toBe(404);
  await page.context().clearCookies();
  await page.goto("/app/events/00000000-0000-4000-8000-000000000000/vendors");
  await expect(page).toHaveURL(/\/login\?next=/);
});
