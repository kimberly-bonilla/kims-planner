import AxeBuilder from "@axe-core/playwright";
import { STARTER_TASKS } from "@kims-planner/core";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

const TOTAL = STARTER_TASKS.length;

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

/** "YYYY-MM-DD" for today + `offset` days, in the browser's time zone. */
async function browserDate(page: Page, offset: number): Promise<string> {
  return page.evaluate((n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const pad = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, offset);
}

async function signUpWithBirthday(page: Page, label: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Jordan Bell");
  await page.getByLabel("Email").fill(`e2e-checklist-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Jordan's 30th");
  await page.getByLabel("Event type").selectOption("birthday_party");
  // Two months away: the "12 months before" tasks are already overdue.
  await page.getByLabel("Event date").fill(await browserDate(page, 60));
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

const tasks = (page: Page) => page.getByRole("list", { name: "Tasks" }).getByRole("listitem");
const row = (page: Page, title: string) => tasks(page).filter({ has: page.getByText(title, { exact: true }) });
const progress = (page: Page) => page.getByTestId("checklist-progress");

test("a new event starts with the editable starter checklist (CHK-1 to CHK-3)", async ({ page }, testInfo) => {
  const eventUrl = await signUpWithBirthday(page, testInfo.project.name);

  // Dashboard card shows progress straight away (DSH: checklist).
  const card = page.getByRole("region", { name: "Checklist" });
  await expect(card.getByText(`0 of ${TOTAL}`)).toBeVisible();

  // Reachable from the main navigation on laptops and phones.
  await page.getByRole("link", { name: "Checklist", exact: true }).click();
  await expect(page).toHaveURL(`${eventUrl}/checklist`);
  await expect(page.getByRole("heading", { level: 1, name: "Checklist" })).toBeVisible();

  // CHK-1: the wedding checklist, even for a birthday party, with due dates.
  await expect(tasks(page)).toHaveCount(TOTAL);
  await expect(progress(page)).toHaveText(`0 of ${TOTAL} tasks done`);
  await expect(row(page, "Book the venue")).toHaveAttribute("data-overdue", "true");
  await expect(row(page, "Book the venue").getByText("Overdue")).toBeVisible();
  await expect(row(page, "Pack for the big day")).not.toHaveAttribute("data-overdue", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expectNoA11yViolations(page);

  // CHK-3: rename "wedding dress" for a birthday and clear its due date.
  await page.getByRole("button", { name: "Edit Shop for the wedding dress" }).click();
  const editing = page.getByRole("list", { name: "Tasks" });
  await editing.getByLabel("Task", { exact: true }).fill("Shop for the birthday girl dress");
  await editing.getByLabel("Due date (optional)").fill("");
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Save task" }).click();
  await expect(row(page, "Shop for the birthday girl dress")).toBeVisible();
  await expect(row(page, "Shop for the birthday girl dress").getByText(/^Due /)).toHaveCount(0);
  await expect(page.getByText("Shop for the wedding dress", { exact: true })).toHaveCount(0);
  // Undated tasks go to the end of the list.
  await expect(tasks(page).last()).toContainText("Shop for the birthday girl dress");

  // CHK-2: tick off a task; the bar updates at once and after a reload.
  await page.getByLabel("Book the venue", { exact: true }).check();
  await expect(progress(page)).toHaveText(`1 of ${TOTAL} tasks done`);
  await expect(page.getByText("“Book the venue” checked off.")).toBeAttached();
  await page.reload();
  await expect(page.getByLabel("Book the venue", { exact: true })).toBeChecked();
  await expect(progress(page)).toHaveText(`1 of ${TOTAL} tasks done`);
  await expect(page.getByRole("progressbar", { name: "Checklist progress" })).toHaveAttribute("aria-valuenow", String(Math.floor(100 / TOTAL)));
  // Done tasks are no longer overdue.
  await expect(row(page, "Book the venue")).not.toHaveAttribute("data-overdue", "true");

  // Filters live in the URL.
  await page.getByRole("link", { name: "Done (1)" }).click();
  await expect(page).toHaveURL(`${eventUrl}/checklist?show=done`);
  await expect(tasks(page)).toHaveCount(1);
  await page.getByRole("link", { name: `To do (${TOTAL - 1})` }).click();
  await expect(tasks(page)).toHaveCount(TOTAL - 1);
  await expect(page.getByText("Book the venue", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: `All (${TOTAL})` }).click();
  await expect(page).toHaveURL(`${eventUrl}/checklist`);

  // Add a task: validation, then success.
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText("Enter a task.")).toBeVisible();
  await page.getByLabel("New task").fill("Order balloons");
  await page.getByLabel("Due date (optional)").fill(await browserDate(page, 50));
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(row(page, "Order balloons")).toBeVisible();
  await expect(page.getByLabel("New task")).toHaveValue("");
  await expect(progress(page)).toHaveText(`1 of ${TOTAL + 1} tasks done`);

  // Delete it (asks first).
  await page.getByRole("button", { name: "Edit Order balloons" }).click();
  await page.getByRole("button", { name: "Delete task" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete “Order balloons”?" });
  await dialog.getByRole("button", { name: "Delete task" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Order balloons", { exact: true })).toHaveCount(0);
  await expect(progress(page)).toHaveText(`1 of ${TOTAL} tasks done`);

  // Dashboard reflects the progress.
  await page.goto(eventUrl);
  await expect(page.getByRole("region", { name: "Checklist" }).getByText(`1 of ${TOTAL}`)).toBeVisible();
  await expectNoA11yViolations(page);
});
