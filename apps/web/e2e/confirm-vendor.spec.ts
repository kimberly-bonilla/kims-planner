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

const announced = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("confirming a vendor highlights its budget line until the price is added (VST-2, BUD-4)", async ({ page }, testInfo) => {
  // Sign up and create an event in Canadian dollars.
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Casey Moreau");
  await page.getByLabel("Email").fill(`e2e-confirm-${testInfo.project.name}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Casey & Rae's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByLabel("Currency").selectOption("cad");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  const eventUrl = page.url();

  // A budget with a Cake line (no price yet) and an empty Flowers category.
  await page.goto(`${eventUrl}/budget`);
  await page.getByRole("button", { name: "Add suggested categories" }).click();
  await page.getByRole("button", { name: "+ Add expense to Cake" }).click();
  const add = page.getByRole("dialog", { name: "Add an expense to Cake" });
  await add.getByLabel("Description").fill("Wedding cake");
  await add.getByLabel("Estimated cost (optional)").fill("900");
  await add.getByRole("button", { name: "Add expense" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByTestId("needs-price-banner")).toHaveCount(0);

  // Save a baker and a florist.
  await page.goto("/app/vendors?category=bakers");
  await page.getByRole("button", { name: "Save Sweet Layers Bakery", exact: true }).click();
  await expect(page.getByRole("link", { name: "My vendors (1)" })).toBeVisible();
  await page.goto("/app/vendors?category=florists");
  await page.getByRole("button", { name: "Save Bloom Theory", exact: true }).click();
  await expect(page.getByRole("link", { name: "My vendors (2)" })).toBeVisible();

  // Confirm the baker: its Cake line is flagged.
  await page.goto(`${eventUrl}/vendors`);
  await page.getByLabel("Status for Sweet Layers Bakery").selectOption("confirmed");
  await expect(announced(page, "Sweet Layers Bakery is confirmed. Add the price you agreed in your Cake budget.")).toBeAttached();
  await expect(page.getByText("Add the price you agreed in your Cake budget.", { exact: true })).toBeVisible();

  // Confirm the florist: Flowers has no line yet, so it offers to add one.
  await page.getByLabel("Status for Bloom Theory").selectOption("confirmed");
  await expect(announced(page, "Bloom Theory is confirmed. Add a Flowers budget line to track the price.")).toBeAttached();
  await page.getByRole("button", { name: "Add a Flowers budget line for Bloom Theory" }).click();
  await expect(announced(page, "Added a Flowers budget line for Bloom Theory.")).toBeAttached();
  await expect(page.getByText("Add the price you agreed in your Flowers budget.", { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  // The budget highlights both lines; prices are never filled in for you.
  await page.getByRole("link", { name: "Go to Budget" }).first().click();
  await expect(page).toHaveURL(`${eventUrl}/budget`);
  const banner = page.getByTestId("needs-price-banner");
  await expect(banner.getByRole("heading", { name: "Add the prices you agreed (2)" })).toBeVisible();
  const cakeRow = page.getByRole("row", { name: /Wedding cake/ });
  await expect(cakeRow).toHaveAttribute("data-needs-price", "true");
  await expect(cakeRow).toContainText("Add the price you agreed with Sweet Layers Bakery");
  await expect(cakeRow).toContainText("Not set");
  const flowersRow = page.getByRole("row", { name: /Bloom Theory/ });
  await expect(flowersRow).toHaveAttribute("data-needs-price", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expectNoA11yViolations(page);

  // Adding the agreed price clears the highlight.
  await banner.getByRole("button", { name: "Add price for Sweet Layers Bakery" }).click();
  const edit = page.getByRole("dialog", { name: "Edit expense" });
  await edit.getByLabel("Actual cost (optional)").fill("1,250");
  await edit.getByRole("button", { name: "Save expense" }).click();
  await expect(edit).toBeHidden();
  await expect(banner.getByRole("heading", { name: "Add the price you agreed" })).toBeVisible();
  await expect(cakeRow).not.toHaveAttribute("data-needs-price");
  await expect(cakeRow).not.toContainText("Add the price you agreed");
  await page.reload();
  await expect(page.getByRole("row", { name: /Wedding cake/ })).not.toHaveAttribute("data-needs-price");
  await expect(page.getByTestId("budget-actual")).toHaveText(/1,250\.00/);

  // My vendors reflects it.
  await page.goto(`${eventUrl}/vendors`);
  await expect(page.getByText("The price is in your Cake budget.")).toBeVisible();

  // Moving the florist back from Confirmed removes its highlight (the line stays).
  await page.getByLabel("Status for Bloom Theory").selectOption("replied");
  await expect(announced(page, "Bloom Theory is now replied.")).toBeAttached();
  await page.goto(`${eventUrl}/budget`);
  await expect(page.getByTestId("needs-price-banner")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Bloom Theory/ })).not.toHaveAttribute("data-needs-price");
});
