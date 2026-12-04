import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

async function signUpWithEvent(page: Page, label: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Morgan Lee");
  await page.getByLabel("Email").fill(`e2e-guests-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Morgan & Sky's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

async function addGuest(page: Page, fields: { name: string; email?: string; phone?: string; rsvp?: string; notes?: string }) {
  await page.getByRole("button", { name: "Add guest" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a guest" });
  await dialog.getByLabel("Name").fill(fields.name);
  if (fields.email) await dialog.getByLabel("Email (optional)").fill(fields.email);
  if (fields.phone) await dialog.getByLabel("Phone (optional)").fill(fields.phone);
  if (fields.rsvp) await dialog.getByLabel("RSVP").selectOption(fields.rsvp);
  if (fields.notes) await dialog.getByLabel("Notes (optional)").fill(fields.notes);
  await dialog.getByRole("button", { name: "Add guest" }).click();
  await expect(dialog).toBeHidden();
}

const total = (page: Page, key: string) => page.getByTestId(`total-${key}`);

test("sign up -> create event -> manage guests and RSVPs (GST-1 to GST-4, DSH-2)", async ({ page }, testInfo) => {
  const eventUrl = await signUpWithEvent(page, testInfo.project.name);

  // Dashboard invites you to add guests; the nav has a Guests link.
  await expect(page.getByRole("link", { name: "Add your first guest" })).toBeVisible();
  await page.getByRole("link", { name: "Add your first guest" }).click();
  await expect(page).toHaveURL(`${eventUrl}/guests`);
  await expect(page.getByText("Add your first guest to start tracking RSVPs.")).toBeVisible();

  // Validation inside the dialog
  await page.getByRole("button", { name: "Add guest" }).click();
  let dialog = page.getByRole("dialog", { name: "Add a guest" });
  await dialog.getByLabel("Email (optional)").fill("nope");
  await dialog.getByRole("button", { name: "Add guest" }).click();
  await expect(dialog.getByText("Enter the guest's name.")).toBeVisible();
  await expect(dialog.getByText("Enter a valid email address.")).toBeVisible();
  await expectNoA11yViolations(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // Add three guests; new guests default to Pending (GST-3)
  await addGuest(page, { name: "Amara Okafor", email: "amara@example.com", phone: "416 555 0199", notes: "Vegetarian" });
  await addGuest(page, { name: "Ben Carter", rsvp: "attending" });
  await addGuest(page, { name: "Chloé Nguyen", email: "chloe@example.com" });

  await expect(page.getByLabel("RSVP for Amara Okafor")).toHaveValue("pending");
  await expect(total(page, "invited")).toHaveText("3");
  // No sideways page scrolling with the table showing (phone layout bug found while building this).
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(total(page, "attending")).toHaveText("1");
  await expect(total(page, "pending")).toHaveText("2");
  await expectNoA11yViolations(page);

  // Change an RSVP with the pill: totals update instantly and the change persists
  await page.getByLabel("RSVP for Amara Okafor").selectOption("declined");
  await expect(total(page, "declined")).toHaveText("1");
  await expect(total(page, "pending")).toHaveText("1");
  // The totals change optimistically; wait for the save to finish (announced only on success) before reloading.
  await expect(page.getByText("Amara Okafor is now declined.")).toBeAttached();
  await page.reload();
  await expect(page.getByLabel("RSVP for Amara Okafor")).toHaveValue("declined");
  await expect(total(page, "declined")).toHaveText("1");

  // Search (accent-insensitive)
  await page.getByLabel("Search guests").fill("chloe");
  await expect(page.getByRole("row", { name: /Chloé Nguyen/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Ben Carter/ })).toHaveCount(0);
  await page.getByLabel("Search guests").fill("zzz");
  await expect(page.getByText("No guests match")).toBeVisible();
  await page.getByLabel("Search guests").fill("");

  // Edit a guest
  await page.getByRole("button", { name: "Edit Ben Carter" }).click();
  dialog = page.getByRole("dialog", { name: "Edit guest" });
  await expect(dialog.getByLabel("Name")).toHaveValue("Ben Carter");
  await dialog.getByLabel("Name").fill("Benjamin Carter");
  await dialog.getByLabel("Notes (optional)").fill("Bringing a plus-one");
  await dialog.getByRole("button", { name: "Save guest" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Benjamin Carter/ })).toBeVisible();

  // Delete a guest: Edit -> "Delete guest" -> confirm
  await page.getByRole("button", { name: "Edit Chloé Nguyen" }).click();
  await page.getByRole("dialog", { name: "Edit guest" }).getByRole("button", { name: "Delete guest" }).click();
  dialog = page.getByRole("dialog", { name: "Delete Chloé Nguyen?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Delete guest" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("row", { name: /Chloé Nguyen/ })).toHaveCount(0);
  await expect(total(page, "invited")).toHaveText("2");

  // Dashboard summary (DSH-2)
  await page.goto(eventUrl);
  const card = page.getByRole("region", { name: "Guests & RSVPs" });
  await expect(card.getByText("2 guests")).toBeVisible();
  await expect(card.getByText("1 attending · 1 declined · 0 pending")).toBeVisible();
});

test("300 guests load quickly (NFR-2)", async ({ page }, testInfo) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  test.skip(!url || !serviceKey, "Needs local Supabase service key to seed guests");

  const eventUrl = await signUpWithEvent(page, `perf-${testInfo.project.name}`);
  const eventId = eventUrl.split("/").pop()!;

  // Seed directly (as admin) so the test measures the page, not 300 form fills.
  const admin = createClient(url!, serviceKey!, { auth: { persistSession: false } });
  const statuses = ["attending", "declined", "pending"] as const;
  const rows = Array.from({ length: 300 }, (_, i) => ({
    event_id: eventId,
    name: `Guest ${String(i + 1).padStart(3, "0")}`,
    email: `guest${i + 1}@example.com`,
    rsvp_status: statuses[i % 3],
  }));
  const { error } = await admin.from("guests").insert(rows);
  expect(error).toBeNull();

  const started = Date.now();
  await page.goto(`${eventUrl}/guests`);
  await expect(page.getByRole("row", { name: /Guest 300/ })).toBeVisible();
  const elapsed = Date.now() - started;

  await expect(total(page, "invited")).toHaveText("300");
  await expect(page.getByRole("row")).toHaveCount(301); // header + 300
  expect(elapsed).toBeLessThan(5000);

  // Changing one RSVP in a long list still works
  await page.getByLabel("RSVP for Guest 150").selectOption("attending");
  await expect(total(page, "attending")).toHaveText("101");
});
