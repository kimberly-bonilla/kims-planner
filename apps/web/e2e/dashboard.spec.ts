import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

/** "YYYY-MM-DD" for today + `offset` days, in the *browser's* time zone. */
async function browserDate(page: Page, offset: number): Promise<string> {
  return page.evaluate((n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const pad = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, offset);
}

async function signUpAndCreateEvent(page: Page, label: string, dayOffset: number) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Riley Park");
  await page.getByLabel("Email").fill(`e2e-dash-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Riley's Garden Party");
  await page.getByLabel("Event date").fill(await browserDate(page, dayOffset));
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

async function changeDate(page: Page, eventUrl: string, dayOffset: number) {
  await page.goto(`${eventUrl}/settings`);
  await page.getByLabel("Event date").fill(await browserDate(page, dayOffset));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toHaveText("Your changes are saved.");
  await page.goto(eventUrl);
}

test("dashboard shows the countdown and summary cards (DSH-1)", async ({ page }, testInfo) => {
  const eventUrl = await signUpAndCreateEvent(page, testInfo.project.name, 42);

  await expect(page.getByText("42 days to go")).toBeVisible();
  for (const title of ["Guests & RSVPs", "Budget", "Coming up"]) {
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  }

  // One column on phones, several columns on laptops.
  const boxes = await Promise.all(
    ["Guests & RSVPs", "Budget"].map((name) =>
      page.getByRole("region", { name }).boundingBox(),
    ),
  );
  const [guests, budget] = boxes;
  expect(guests && budget).toBeTruthy();
  if (testInfo.project.name === "mobile") {
    expect(budget!.y).toBeGreaterThan(guests!.y + guests!.height - 1);
  } else {
    expect(Math.abs(budget!.y - guests!.y)).toBeLessThan(2);
  }

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);

  await changeDate(page, eventUrl, 1);
  await expect(page.getByText("1 day to go")).toBeVisible();

  await changeDate(page, eventUrl, 0);
  await expect(page.getByText("Today!")).toBeVisible();

  await changeDate(page, eventUrl, -3);
  await expect(page.getByText("3 days ago")).toBeVisible();
});

// The server only knows UTC; the countdown must use the viewer's own date.
// These two zones are 25 hours apart, so at almost any moment one of them is on
// a different calendar day from UTC.
for (const timezoneId of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
  test.describe(`viewer in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("an event dated the viewer's today shows Today!", async ({ page }, testInfo) => {
      await signUpAndCreateEvent(page, `${testInfo.project.name}-${timezoneId.split("/")[1]}`, 0);
      await expect(page.getByText("Today!")).toBeVisible();
    });
  });
}
