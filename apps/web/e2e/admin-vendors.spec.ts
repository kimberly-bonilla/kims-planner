import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts and uses the service key, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

const password = "correct-horse-battery";

/** A confirmed account, made an admin (or not) the way the founder would in SQL. */
async function createAccount(label: string, isAdmin: boolean) {
  const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const email = `e2e-admin-${label}-${Date.now()}@example.com`;
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: isAdmin ? "Kim Admin" : "Riley Guest" },
  });
  if (error || !data.user) throw error ?? new Error("no user");
  if (isAdmin) {
    const update = await service.from("profiles").update({ is_admin: true }).eq("id", data.user.id);
    if (update.error) throw update.error;
  }
  return email;
}

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function openUserMenu(page: Page) {
  await page.locator("summary").click();
}

test("regular users can't see or open the admin area", async ({ page }, testInfo) => {
  await logIn(page, await createAccount(`user-${testInfo.project.name}`, false));
  await openUserMenu(page);
  await expect(page.getByRole("link", { name: "Vendor admin" })).toHaveCount(0);
  expect((await page.goto("/app/admin/vendors"))?.status()).toBe(404);
  expect((await page.goto("/app/admin/vendors/new"))?.status()).toBe(404);
});

test("admins add, edit, hide, publish and delete vendors (VND-4)", async ({ page }, testInfo) => {
  const tag = `${testInfo.project.name}${Date.now()}`;
  const name = `Bloom Studio ${tag}`;
  await logIn(page, await createAccount(`admin-${testInfo.project.name}`, true));

  // Reached from the user menu (phones and laptops).
  // Laptops also have it in the side menu; the user menu works on every screen size.
  await openUserMenu(page);
  await page.locator("details").getByRole("link", { name: "Vendor admin" }).click();
  await expect(page).toHaveURL(/\/app\/admin\/vendors$/);
  await expect(page.getByRole("heading", { level: 1, name: "Vendor admin" })).toBeVisible();
  // The account menu closes after choosing a link (it used to stay open and cover the page).
  await expect(page.locator("details")).not.toHaveAttribute("open");
  await expect(page.getByTestId("admin-vendor-counts")).toContainText("hidden");
  await expectNoA11yViolations(page);

  // Add: validation first
  await page.getByRole("link", { name: "Add vendor" }).click();
  await expect(page).toHaveURL(/\/app\/admin\/vendors\/new$/);
  await page.getByRole("button", { name: "Add vendor" }).click();
  await expect(page.getByText("Enter the business name.")).toBeVisible();
  await expect(page.getByText("Choose a category.")).toBeVisible();
  await expect(page.getByText("Enter the city.")).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByLabel("Business name").fill(name);
  await page.getByLabel("Category").selectOption("florists");
  await page.getByLabel("City").fill("Halifax");
  await page.getByLabel("Contact email (optional)").fill("Hello@Bloom.example.com");
  await page.getByLabel("Website (optional)").fill("bloom.example.com");
  await page.getByLabel("Description (optional)").fill(`Seasonal bouquets ${tag}.`);
  await expect(page.getByLabel("Published")).toBeChecked();
  await page.getByRole("button", { name: "Add vendor" }).click();
  await expect(page).toHaveURL(/\/app\/admin\/vendors\/[0-9a-f-]{36}\?created=1$/);
  await expect(page.getByText("Vendor added. It's now in the directory.")).toBeVisible();
  const editUrl = page.url().replace("?created=1", "");

  // It's in the directory straight away
  await page.goto(`/app/vendors?q=${encodeURIComponent(tag)}`);
  await expect(page.getByRole("status").filter({ hasText: /vendor/ })).toHaveText(`1 vendor matching “${tag}”`);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("link", { name: "hello@bloom.example.com" })).toBeVisible();
  await expect(page.getByRole("link", { name: /bloom\.example\.com \(opens in a new tab\)/ })).toHaveAttribute(
    "href",
    "https://bloom.example.com",
  );

  // Edit and hide
  await page.getByRole("link", { name: "Edit vendor" }).click();
  await page.getByLabel("City").fill("Moncton");
  await page.getByLabel("Published").uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved. This vendor is hidden from the directory.")).toBeVisible();
  await expect(page.getByText("Hidden from the directory.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("City")).toHaveValue("Moncton");
  await expect(page.getByLabel("Published")).not.toBeChecked();

  // Hidden vendors leave the directory; admins can still open the profile, with a note
  await page.goto(`/app/vendors?q=${encodeURIComponent(tag)}`);
  await expect(page.getByText("No vendors match your search.")).toBeVisible();
  await page.goto(editUrl.replace("/app/admin/vendors/", "/app/vendors/"));
  await expect(page.getByText("This profile is hidden from the directory. Only admins can see this page.")).toBeVisible();

  // Publish again from the list
  await page.goto("/app/admin/vendors");
  await page.getByLabel("Search").fill(tag);
  await page.getByLabel("Status").selectOption("hidden");
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toContainText("Hidden");
  await row.getByRole("button", { name: `Publish ${name}` }).click();
  await expect(page.getByRole("status").filter({ hasText: "is now in the directory" })).toHaveText(
    `${name} is now in the directory.`,
  );
  await page.reload();
  await page.getByLabel("Search").fill(tag);
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("Published");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expectNoA11yViolations(page);

  // Delete (with confirmation)
  await page.getByRole("link", { name }).click();
  await page.getByRole("button", { name: "Delete vendor" }).click();
  const dialog = page.getByRole("dialog", { name: `Delete ${name}?` });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Delete vendor" }).click();
  await expect(page).toHaveURL(/\/app\/admin\/vendors\?deleted=1$/);
  await expect(page.getByText("The vendor was deleted.")).toBeVisible();
  await page.getByLabel("Search").fill(tag);
  await expect(page.getByText("No vendors match.")).toBeVisible();
  expect((await page.goto(editUrl))?.status()).toBe(404);
});

test("signed-out visitors are sent to log in", async ({ page }) => {
  await page.goto("/app/admin/vendors");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fadmin%2Fvendors$/);
});
