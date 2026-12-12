import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

test("pricing page shows monthly and yearly prices in USD and CAD", async ({ page }) => {
  await page.goto("/pricing?currency=usd");
  await expect(page).toHaveTitle(/Pricing/);
  const price = page.getByTestId("premium-price");
  await expect(price).toHaveText("US$9.99");
  await expectNoA11yViolations(page);

  await page.getByRole("link", { name: /Yearly/ }).click();
  await expect(price).toHaveText("US$99");
  await expect(page.getByRole("link", { name: "Yearly (save 17%)" })).toHaveAttribute("aria-current", "true");

  await page.getByRole("navigation", { name: "Currency" }).getByRole("link", { name: "cad" }).click();
  await expect(price).toHaveText("CA$99");
  await page.getByRole("link", { name: "Monthly" }).click();
  await expect(price).toHaveText("CA$9.99");
  await expect(page).toHaveURL(/currency=cad&interval=month/);

  // Without Stripe keys (CI, and the live site until set up) nobody can subscribe yet.
  if (!process.env.STRIPE_SECRET_KEY) {
    await expect(page.getByRole("button", { name: "Premium is coming soon" })).toBeDisabled();
  }
});

test.describe("Premium account", () => {
  /** Creates real accounts and uses the service key, so only runs against the local Supabase stack (CI). */
  test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

  const service = () =>
    createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

  /** What the Stripe webhook records, without Stripe. */
  async function setSubscription(userId: string, status: string) {
    const trialEnd = new Date(Date.now() + 3 * 864e5).toISOString();
    const { error } = await service().rpc("apply_stripe_subscription", {
      target_user_id: userId,
      customer_id: `cus_e2e_${userId.slice(0, 8)}`,
      subscription_id: `sub_e2e_${userId.slice(0, 8)}`,
      new_status: status,
      new_interval: "month",
      new_currency: "cad",
      new_trial_end: trialEnd,
      new_period_end: trialEnd,
      new_cancel_at_period_end: false,
    });
    if (error) throw error;
  }

  async function createEvent(page: Page, name: string) {
    await page.goto("/app/events/new");
    await page.getByLabel("Event name").fill(name);
    await page.getByLabel("Event date").fill("2028-06-15");
    await page.getByRole("button", { name: "Create event" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    return page.url();
  }

  test("free plan, trial with several events and the event switcher, then back to free with read-only events", async ({ page }, testInfo) => {
    const email = `e2e-premium-${testInfo.project.name}-${Date.now()}@example.com`;
    const { data, error } = await service().auth.admin.createUser({
      email,
      password: "correct-horse-battery",
      email_confirm: true,
      user_metadata: { display_name: "Priya Patel" },
    });
    if (error || !data.user) throw error ?? new Error("no user");
    const userId = data.user.id;

    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/app$/);

    const weddingUrl = await createEvent(page, "Priya's wedding");

    // Free plan
    await page.goto("/app/settings/billing");
    await expect(page.getByTestId("current-plan").getByRole("heading", { name: "Free plan" })).toBeVisible();
    await expect(page.getByTestId("upgrade-prompt")).toBeVisible();
    await expectNoA11yViolations(page);

    // The webhook records a trial
    await setSubscription(userId, "trialing");
    await page.reload();
    await expect(page.getByTestId("current-plan").getByRole("heading", { name: "Premium free trial" })).toBeVisible();
    await expect(page.getByText("CA$9.99 / month")).toBeVisible();
    await expect(page.getByText(/Your trial ends on/)).toBeVisible();
    await expectNoA11yViolations(page);

    // Premium users can find "New event" from any page, before a second event exists
    await page.goto(weddingUrl);
    await page.getByRole("link", { name: "New event", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Create another event" })).toBeVisible();

    // Unlimited events and the switcher
    const showerUrl = await createEvent(page, "Priya's shower");
    const switcher = page.getByLabel("Event", { exact: true });
    await expect(switcher).toHaveValue(showerUrl.split("/").pop()!);
    await expectNoA11yViolations(page);

    await switcher.selectOption({ label: "Priya's wedding" });
    await expect(page).toHaveURL(weddingUrl);
    await expect(page.getByRole("heading", { level: 1, name: "Priya's wedding" })).toBeVisible();
    // /app remembers the chosen event
    await page.goto("/app");
    await expect(page).toHaveURL(weddingUrl);

    // Pricing knows they're Premium
    await page.goto("/pricing");
    await expect(page.getByRole("link", { name: /You have Premium/ })).toBeVisible();

    // Cancelled: both events stay, but no new ones
    await setSubscription(userId, "canceled");
    await page.goto("/app/events/new");
    await expect(page.getByTestId("upgrade-prompt")).toBeVisible();
    await expect(page.getByLabel("Event", { exact: true }).locator("option")).toHaveCount(2);

    // Read-only extra events (Slice 13b). Both events are on the same date, so
    // the default is the one created first: the wedding stays editable.
    await page.goto(`${showerUrl}/guests`);
    const banner = page.getByTestId("read-only-banner");
    await expect(banner.getByRole("heading", { name: "This event is read-only" })).toBeVisible();
    await expect(banner.getByRole("link", { name: "Priya's wedding" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add guest" })).toHaveCount(0);
    await expectNoA11yViolations(page);

    await page.goto(`${weddingUrl}/guests`);
    await expect(page.getByTestId("read-only-banner")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add guest" })).toBeVisible();

    // Plan & billing shows which event can be edited
    await page.goto("/app/settings/billing");
    await expect(page.getByLabel("Event to keep editing")).toHaveValue(weddingUrl.split("/").pop()!);
    await expectNoA11yViolations(page);

    // Switch to editing the shower instead; the wedding becomes read-only for 30 days
    await page.goto(`${showerUrl}/guests`);
    await page.getByText("Edit this event instead").click();
    await page.getByRole("button", { name: "Edit Priya's shower" }).click();
    // Back on the same page, now editable
    await expect(page).toHaveURL(`${showerUrl}/guests`);
    await expect(page.getByRole("button", { name: "Add guest" })).toBeVisible();
    await expect(page.getByTestId("read-only-banner")).toHaveCount(0);

    await page.goto(`${weddingUrl}/guests`);
    await expect(page.getByTestId("read-only-banner").getByText(/You can choose a different event to edit on/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add guest" })).toHaveCount(0);
  });
});
