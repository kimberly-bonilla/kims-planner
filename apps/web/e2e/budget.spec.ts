import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

async function signUpWithEvent(page: Page, label: string, currency: "cad" | "usd") {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Jamie Fox");
  await page.getByLabel("Email").fill(`e2e-budget-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Jamie & Ari's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByLabel("Currency").selectOption(currency);
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

async function addExpense(page: Page, category: string, description: string, estimated: string, actual = "") {
  await page.getByRole("button", { name: `+ Add expense to ${category}` }).click();
  const dialog = page.getByRole("dialog", { name: `Add an expense to ${category}` });
  await dialog.getByLabel("Description").fill(description);
  await dialog.getByLabel("Estimated cost (optional)").fill(estimated);
  if (actual) await dialog.getByLabel("Actual cost (optional)").fill(actual);
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog).toBeHidden();
}

test("budget: categories, expenses, totals and dashboard (BUD-1 to BUD-4, DSH-3)", async ({ page }, testInfo) => {
  const eventUrl = await signUpWithEvent(page, testInfo.project.name, "cad");

  // Dashboard invites you to set up the budget
  await page.getByRole("link", { name: "Set up your budget" }).click();
  await expect(page).toHaveURL(`${eventUrl}/budget`);
  await expect(page.getByText("in Canadian dollars (CA$)")).toBeVisible();
  await expectNoA11yViolations(page);

  // Suggested categories (BUD-1)
  await page.getByRole("button", { name: "Add suggested categories" }).click();
  for (const name of ["Venue", "Catering", "Cake", "Photography", "Flowers", "Entertainment"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }

  // Expenses with estimated and actual cost (BUD-2, BUD-3); 0.10 + 0.20 must be exactly 0.30
  await addExpense(page, "Venue", "Deposit", "5,000", "5,200.50");
  await addExpense(page, "Cake", "Tasting", "0.10", "0.20");
  await addExpense(page, "Cake", "Topper", "0.20");
  await expect(page.getByTestId("subtotal-Cake")).toContainText("Est. CA$0.30");
  await expect(page.getByTestId("subtotal-Cake")).toContainText("Actual CA$0.20");
  await expect(page.getByTestId("budget-estimated")).toHaveText("CA$5,000.30");
  await expect(page.getByTestId("budget-actual")).toHaveText("CA$5,200.70");
  await expect(page.getByText("Over budget")).toBeVisible();
  await expect(page.getByTestId("budget-difference")).toHaveText("CA$200.40");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // Validation
  await page.getByRole("button", { name: "+ Add expense to Flowers" }).click();
  let dialog = page.getByRole("dialog", { name: "Add an expense to Flowers" });
  await dialog.getByLabel("Estimated cost (optional)").fill("-20");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog.getByText("Describe the expense.")).toBeVisible();
  await expect(dialog.getByText("Enter an amount like 1,250.00 (no negative numbers).")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Edit an expense; values persist after reload
  await page.getByRole("button", { name: "Edit Deposit" }).click();
  dialog = page.getByRole("dialog", { name: "Edit expense" });
  await expect(dialog.getByLabel("Estimated cost (optional)")).toHaveValue("5000.00");
  await dialog.getByLabel("Actual cost (optional)").fill("4,800");
  await dialog.getByRole("button", { name: "Save expense" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByTestId("budget-actual")).toHaveText("CA$4,800.20");
  await expect(page.getByText("Under budget")).toBeVisible();

  // Duplicate category names are refused
  await page.getByRole("button", { name: "Add category" }).click();
  dialog = page.getByRole("dialog", { name: "Add a category" });
  await dialog.getByLabel("Category name").fill("venue");
  await dialog.getByRole("button", { name: "Add category" }).click();
  await expect(dialog.getByText("You already have a category called “venue”.")).toBeVisible();
  await dialog.getByLabel("Category name").fill("Decor");
  await dialog.getByRole("button", { name: "Add category" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 2, name: "Decor" })).toBeVisible();

  // Rename a category
  await page.getByRole("button", { name: "Rename Decor" }).click();
  dialog = page.getByRole("dialog", { name: "Rename category" });
  await dialog.getByLabel("Category name").fill("Decorations");
  await dialog.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Decorations" })).toBeVisible();

  // Collapse and expand a category
  const cakeToggle = page.getByRole("button", { name: "Cake", exact: true });
  await expect(cakeToggle).toHaveAttribute("aria-expanded", "true");
  await cakeToggle.click();
  await expect(cakeToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Edit Tasting" })).toBeHidden();
  await cakeToggle.click();

  // Delete an expense (from its edit dialog), then a whole category (with confirmation)
  await page.getByRole("button", { name: "Edit Topper" }).click();
  await page.getByRole("dialog", { name: "Edit expense" }).getByRole("button", { name: "Delete expense" }).click();
  await page.getByRole("dialog", { name: "Delete Topper?" }).getByRole("button", { name: "Delete expense" }).click();
  await expect(page.getByRole("button", { name: "Edit Topper" })).toHaveCount(0);

  await page.getByRole("button", { name: "Delete Cake category" }).click();
  dialog = page.getByRole("dialog", { name: "Delete Cake?" });
  await expect(dialog.getByText("This also deletes its 1 expense.")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete category" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Cake" })).toHaveCount(0);
  await expect(page.getByTestId("budget-estimated")).toHaveText("CA$5,000.00");

  // Dashboard summary (DSH-3)
  await page.goto(eventUrl);
  const card = page.getByRole("region", { name: "Budget" });
  await expect(card.getByText("CA$5,000.00")).toBeVisible();
  await expect(card.getByText("Estimated total · CA$4,800.00 actual")).toBeVisible();
});

test("amounts follow the event's currency and are never converted", async ({ page }, testInfo) => {
  const eventUrl = await signUpWithEvent(page, `usd-${testInfo.project.name}`, "usd");
  await page.goto(`${eventUrl}/budget`);
  await page.getByRole("button", { name: "Add your own category" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a category" });
  await dialog.getByLabel("Category name").fill("Venue");
  await dialog.getByRole("button", { name: "Add category" }).click();
  await addExpense(page, "Venue", "Hall", "1,000");
  await expect(page.getByTestId("budget-estimated")).toHaveText("US$1,000.00");

  // Switching the event to CAD changes the label only.
  await page.goto(`${eventUrl}/settings`);
  await page.getByLabel("Currency").selectOption("cad");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toHaveText("Your changes are saved.");
  await page.goto(`${eventUrl}/budget`);
  await expect(page.getByTestId("budget-estimated")).toHaveText("CA$1,000.00");
});
