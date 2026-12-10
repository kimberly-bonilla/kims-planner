import AxeBuilder from "@axe-core/playwright";
import { addDays, formatDayLong, formatMonthTitle } from "@kims-planner/core";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

/** "YYYY-MM-DD" for today in the browser's time zone. */
async function browserToday(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

async function signUpWithEvent(page: Page, label: string, eventDate: (today: string) => string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Avery Stone");
  await page.getByLabel("Email").fill(`e2e-calendar-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Avery & Sam's Wedding");
  await page.getByLabel("Event date").fill(eventDate(await browserToday(page)));
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

const comingUp = (page: Page) => page.getByRole("region", { name: "Coming up" });
const dayCell = (page: Page, date: string) => page.locator(`td a[data-date="${date}"]`);

test("calendar: appointments and task deadlines in month and week views (CAL-1 to CAL-3, DSH-4)", async ({ page }, testInfo) => {
  // The event is 90 days away, so "Pack for the big day" (3 days before) is due in 87 days.
  const eventUrl = await signUpWithEvent(page, testInfo.project.name, (today) => addDays(today, 90));
  const today = await browserToday(page);
  const tasting = addDays(today, 10);
  const packDay = addDays(today, 87);

  // Dashboard: upcoming starter tasks show, no appointments yet (DSH-4).
  await expect(comingUp(page).getByRole("list", { name: "Upcoming tasks" }).getByRole("listitem")).not.toHaveCount(0);
  await expect(comingUp(page).getByText("No appointments yet.")).toBeVisible();

  // Calendar from the main navigation; opens on this month with today marked.
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(page).toHaveURL(`${eventUrl}/calendar`);
  await expect(page.getByRole("heading", { level: 2, name: formatMonthTitle(today) })).toBeVisible();
  await expect(dayCell(page, today)).toHaveAccessibleName(/today/);
  await expectNoA11yViolations(page);

  // Add an appointment (CAL-3).
  await page.getByRole("button", { name: "Add appointment" }).click();
  let dialog = page.getByRole("dialog", { name: "Add an appointment" });
  await dialog.getByRole("button", { name: "Add appointment" }).click();
  await expect(dialog.getByText("Enter a title.")).toBeVisible();
  await dialog.getByLabel("Title").fill("Cake tasting");
  await dialog.getByLabel("Type").selectOption("vendor_consultation");
  await dialog.getByLabel("Date").fill(tasting);
  await dialog.getByLabel("Time (optional)").fill("14:30");
  await dialog.getByLabel("Notes (optional)").fill("Bring the mood board");
  await expectNoA11yViolations(page);
  await dialog.getByRole("button", { name: "Add appointment" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("“Cake tasting” was added to your calendar.")).toBeAttached();

  // Month view: the day shows it, and selecting the day lists it (CAL-1).
  await page.goto(`${eventUrl}/calendar?view=month&date=${tasting}`);
  await expect(page.getByRole("heading", { level: 2, name: formatMonthTitle(tasting) })).toBeVisible();
  await expect(dayCell(page, tasting)).toHaveAccessibleName(/1 item/);
  await expect(page.getByRole("heading", { level: 3, name: formatDayLong(tasting) })).toBeVisible();
  await expect(page.getByRole("button", { name: /2:30 PM\s*Cake tasting\s*Vendor consultation/ })).toBeVisible();
  // Cells are big enough to tap on phones.
  const box = await dayCell(page, tasting).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // A checklist deadline appears as a read-only link to the checklist (CAL-2).
  await page.goto(`${eventUrl}/calendar?view=month&date=${packDay}`);
  const packLink = page.getByRole("link", { name: /Pack for the big day/ });
  await expect(packLink).toHaveAttribute("href", /\/checklist$/);

  // Clicking a day selects it and updates the URL.
  const dayBefore = addDays(packDay, -1);
  await dayCell(page, dayBefore).click();
  await expect(page).toHaveURL(`${eventUrl}/calendar?view=month&date=${dayBefore}`);
  await expect(page.getByRole("heading", { level: 3, name: formatDayLong(dayBefore) })).toBeVisible();

  // Week view (CAL-1): seven days, the appointment on its day; arrows update the URL.
  await page.goto(`${eventUrl}/calendar?view=month&date=${tasting}`);
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await expect(page).toHaveURL(`${eventUrl}/calendar?view=week&date=${tasting}`);
  await expect(page.locator("li[data-date]")).toHaveCount(7);
  await expect(page.locator(`li[data-date="${tasting}"]`)).toContainText("Cake tasting");
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(`${eventUrl}/calendar?view=week&date=${addDays(tasting, 7)}`);
  await expect(page.getByText("Cake tasting")).toHaveCount(0);
  await page.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(`${eventUrl}/calendar?view=week&date=${tasting}`);

  // Edit it: move it to all day and rename it.
  await page.getByRole("button", { name: /Cake tasting/ }).click();
  dialog = page.getByRole("dialog", { name: "Edit appointment" });
  await expect(dialog.getByLabel("Time (optional)")).toHaveValue("14:30");
  await dialog.getByLabel("Title").fill("Final cake tasting");
  await dialog.getByLabel("Time (optional)").fill("");
  await dialog.getByRole("button", { name: "Save appointment" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /All day\s*Final cake tasting/ })).toBeVisible();

  // Dashboard Coming up lists it (DSH-4).
  await page.goto(eventUrl);
  await expect(comingUp(page).getByRole("link", { name: "Final cake tasting" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Delete it (asks first).
  await page.goto(`${eventUrl}/calendar?view=week&date=${tasting}`);
  await page.getByRole("button", { name: /Final cake tasting/ }).click();
  await page.getByRole("dialog", { name: "Edit appointment" }).getByRole("button", { name: "Delete appointment" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete “Final cake tasting”?" });
  await confirm.getByRole("button", { name: "Delete appointment" }).click();
  await expect(confirm).toBeHidden();
  // (The screen-reader announcement still mentions it, so check the calendar entry itself.)
  await expect(page.getByRole("button", { name: /Final cake tasting/ })).toHaveCount(0);
});
