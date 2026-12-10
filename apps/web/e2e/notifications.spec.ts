import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Creates real accounts, so only runs against the local Supabase stack (CI). */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
}

async function signUpWithEvent(page: Page, label: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Avery Stone");
  await page.getByLabel("Email").fill(`e2e-notifications-${label}-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Avery & Sam's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  return page.url();
}

async function addGuest(page: Page, name: string) {
  await page.getByRole("button", { name: "Add guest" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a guest" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Add guest" }).click();
  await expect(dialog).toBeHidden();
}

async function setRsvp(page: Page, name: string, status: string) {
  await page.getByLabel(`RSVP for ${name}`).selectOption(status);
  await expect(page.getByText(`${name} is now ${status}.`)).toBeAttached();
}

const bell = (page: Page) => page.getByTestId("notification-bell");

test("notifications: RSVP changes, the bell, opening and marking read (NTF-1)", async ({ page }, testInfo) => {
  const eventUrl = await signUpWithEvent(page, testInfo.project.name);

  // No notifications yet.
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  const box = await bell(page).boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await bell(page).click();
  await expect(page).toHaveURL(/\/app\/notifications$/);
  await expect(page.getByText("You’re all caught up")).toBeVisible();

  // Adding guests doesn't notify; changing an RSVP does, and the bell updates without a reload.
  await page.goto(`${eventUrl}/guests`);
  await addGuest(page, "Amara Okafor");
  await addGuest(page, "Ben Carter");
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await setRsvp(page, "Amara Okafor", "declined");
  await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
  await expect(bell(page)).toContainText("1");

  // Open the list: newest first, unread, with the event name.
  await bell(page).click();
  const list = page.getByRole("list", { name: "Notifications" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("button", { name: /Unread: Amara Okafor declined/ })).toContainText("Avery & Sam's Wedding");
  await expect(list).toContainText("RSVP update · Just now");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // Opening it goes to the guest list and marks it read.
  // The notification itself, not its "Mark read: Amara Okafor declined" button.
  await list.getByRole("button", { name: /^Unread: Amara Okafor declined/ }).click();
  await expect(page).toHaveURL(`${eventUrl}/guests`);
  await expect(bell(page)).toHaveAccessibleName("Notifications");

  // Two more changes; mark one read, then all.
  await setRsvp(page, "Ben Carter", "attending");
  await setRsvp(page, "Amara Okafor", "attending");
  await expect(bell(page)).toHaveAccessibleName("Notifications, 2 unread");
  await bell(page).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").first()).toContainText("Amara Okafor is attending");
  await expect(page.getByTestId("unread-summary")).toHaveText("2 unread");
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Mark read: Ben Carter is attending" }).click();
  await expect(page.getByTestId("unread-summary")).toHaveText("1 unread");
  await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");

  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByTestId("unread-summary")).toHaveText("No unread notifications");
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await page.reload();
  await expect(page.getByTestId("unread-summary")).toHaveText("No unread notifications");
  await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);

  // Delete one: gone at once and after a reload.
  await page.getByRole("button", { name: "Delete: Ben Carter is attending" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText("Notification deleted.")).toBeAttached();
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(2);

  // "Delete read" asks first and keeps unread ones.
  await page.goto(`${eventUrl}/guests`);
  await setRsvp(page, "Ben Carter", "declined");
  await bell(page).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Delete read" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete read notifications?" });
  await expect(confirm).toContainText("This deletes 2 notifications you've already read.");
  await expectNoA11yViolations(page);
  await confirm.getByRole("button", { name: "Delete read" }).click();
  await expect(confirm).toBeHidden();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("button", { name: /^Unread: Ben Carter declined/ })).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");

  // Deleting the last one leaves the empty state; the bell clears too.
  await page.getByRole("button", { name: "Delete: Ben Carter declined" }).click();
  await expect(page.getByText("You’re all caught up")).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName("Notifications");
});
