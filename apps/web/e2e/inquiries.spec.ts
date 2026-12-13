import { deflateSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";

/**
 * Creates real accounts, uploads to local storage and uses the sample vendors
 * from supabase/seed.sql, so only runs against the local Supabase stack (CI).
 */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

const service = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

/** A small solid-colour PNG, like a colour swatch. */
function png(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [r, g, b]).flat())]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]);
}

async function signIn(page: Page, label: string): Promise<string> {
  const email = `e2e-inquiry-${label}-${Date.now()}@example.com`;
  const { data, error } = await service().auth.admin.createUser({
    email,
    password: "correct-horse-battery",
    email_confirm: true,
    user_metadata: { display_name: "Jordan Reyes" },
  });
  if (error || !data.user) throw error ?? new Error("no user");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/app$/);
  return data.user.id;
}

async function startTrial(userId: string) {
  const end = new Date(Date.now() + 3 * 864e5).toISOString();
  const { error } = await service().rpc("apply_stripe_subscription", {
    target_user_id: userId,
    customer_id: `cus_e2e_${userId.slice(0, 8)}`,
    subscription_id: `sub_e2e_${userId.slice(0, 8)}`,
    new_status: "trialing",
    new_interval: "month",
    new_currency: "cad",
    new_trial_end: end,
    new_period_end: end,
    new_cancel_at_period_end: false,
  });
  if (error) throw error;
}

async function createEventWithVendors(page: Page): Promise<string> {
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Jordan & Ash's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByLabel("City").fill("Toronto");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  const eventUrl = page.url();
  await page.goto("/app/vendors?category=bakers");
  for (const name of ["Sweet Layers Bakery", "Sugar & Lace Cakes"]) {
    await page.getByRole("button", { name: `Save ${name}`, exact: true }).click();
    await expect(page.getByRole("button", { name: `Save ${name}`, exact: true })).toHaveAttribute("aria-pressed", "true");
  }
  await page.goto("/app/vendors?category=florists");
  const florist = page.getByRole("button", { name: "Save Peony & Thistle Florals", exact: true });
  await florist.click();
  // Wait for the save itself before checking the count.
  await expect(florist).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("link", { name: "My vendors (3)" })).toBeVisible();
  return eventUrl;
}

test("Premium: build an inquiry to several bakers with photos (OUT-1…OUT-3)", async ({ page }, testInfo) => {
  const userId = await signIn(page, testInfo.project.name);
  const eventUrl = await createEventWithVendors(page);
  await startTrial(userId);

  // Premium users are pointed from a vendor's profile to inquiries.
  await page.goto("/app/vendors?category=bakers");
  await page.getByRole("link", { name: "Sweet Layers Bakery" }).click();
  await expect(page.getByTestId("email-hint").getByRole("link", { name: "start an inquiry" })).toHaveAttribute(
    "href",
    `${new URL(eventUrl).pathname}/inquiries/new?category=bakers`,
  );

  // My vendors → Contact vendors → choose the bakers
  await page.goto(`${eventUrl}/vendors`);
  await page.getByRole("link", { name: "Contact vendors" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New inquiry" })).toBeVisible();
  const bakers = page.getByTestId("contact-bakers");
  const florists = page.getByTestId("contact-florists");
  await expect(florists.getByRole("button", { name: "Choose florists to contact" })).toBeDisabled();
  await bakers.getByLabel(/Sweet Layers Bakery/).check();
  await bakers.getByLabel(/Sugar & Lace Cakes/).check();
  await expectNoA11yViolations(page);
  await bakers.getByRole("button", { name: "Write to 2 bakers" }).click();

  // The builder, prefilled from the event
  await expect(page.getByRole("heading", { level: 1, name: "Inquiry to bakers" })).toBeVisible();
  const inquiryUrl = page.url();
  await expect(page.getByRole("heading", { name: "Going to 2 vendors" })).toBeVisible();
  await expect(page.getByLabel("Type of event")).toHaveValue("Wedding");
  await expect(page.getByLabel("Date")).toHaveValue("2028-06-15");
  await expect(page.getByLabel("City")).toHaveValue("Toronto");
  await expect(page.getByRole("textbox", { name: "Question 1", exact: true })).toHaveValue("Are you available on our date?");
  await expect(page.getByRole("textbox", { name: "Question 2", exact: true })).toHaveValue("What would a cake for our guest count cost?");
  await expectNoA11yViolations(page);

  // Edit: autosaves
  await page.getByLabel("Notes for the vendors").fill("Three tiers, sage green and ivory.");
  await page.getByRole("button", { name: "Remove question 4" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("textbox", { name: "Question 4", exact: true }).fill("Can you make it gluten-free?");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", { timeout: 10_000 });

  // Photos: a palette and a photo, shown as thumbnails
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add a colour palette" }).click();
  await (await chooser).setFiles({ name: "palette.png", mimeType: "image/png", buffer: png(60, 40, [167, 163, 118]) });
  await expect(page.getByRole("img", { name: "Colour palette 1" })).toBeVisible({ timeout: 15_000 });
  const photoChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add photos" }).click();
  await (await photoChooser).setFiles({ name: "cake.png", mimeType: "image/png", buffer: png(80, 120, [244, 222, 218]) });
  await expect(page.getByRole("img", { name: "Inspiration photo 2" })).toBeVisible({ timeout: 15_000 });
  // The thumbnail really loaded from private storage.
  expect(await page.getByRole("img", { name: "Inspiration photo 2" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(80);

  // Leaving and coming back restores the draft
  await page.goto(`${eventUrl}/inquiries`);
  const row = page.getByRole("link", { name: /Bakers: 2 vendors/ });
  await expect(row).toContainText("Sugar & Lace Cakes, Sweet Layers Bakery");
  await expect(row).toContainText("2 photos");
  await expect(row).toContainText("Draft");
  await expectNoA11yViolations(page);
  await row.click();
  await expect(page).toHaveURL(inquiryUrl);
  await expect(page.getByLabel("Notes for the vendors")).toHaveValue("Three tiers, sage green and ivory.");
  await expect(page.getByRole("textbox", { name: "Question 4", exact: true })).toHaveValue("Can you make it gluten-free?");
  await expect(page.getByRole("textbox", { name: "Question 5", exact: true })).toHaveCount(0);

  // Remove a photo, then delete the draft
  await page.getByRole("button", { name: "Remove colour palette 1" }).click();
  await expect(page.getByRole("img", { name: /Colour palette/ })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Inspiration photo 1" })).toBeVisible();
  await page.getByRole("button", { name: "Delete draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(`${eventUrl}/inquiries`);
  await expect(page.getByText("No inquiries yet.")).toBeVisible();
});

test("free plan: contacting vendors shows what Premium adds", async ({ page }, testInfo) => {
  await signIn(page, `free-${testInfo.project.name}`);
  const eventUrl = await createEventWithVendors(page);

  await page.goto(`${eventUrl}/vendors`);
  await page.getByRole("link", { name: /Contact vendors/ }).click();
  await expect(page.getByTestId("upgrade-prompt")).toBeVisible();
  await expect(page.getByTestId("contact-bakers")).toHaveCount(0);
  await expectNoA11yViolations(page);

  await page.goto(`${eventUrl}/inquiries`);
  await expect(page.getByTestId("upgrade-prompt")).toBeVisible();
  await expect(page.getByRole("link", { name: "New inquiry" })).toHaveCount(0);

  // A vendor's email link opens the user's own email app with a message ready to send.
  await page.goto("/app/vendors?category=bakers");
  await page.getByRole("link", { name: "Sweet Layers Bakery" }).click();
  const href = await page.getByRole("link", { name: "hello@sweetlayers.example.com" }).getAttribute("href");
  const mail = new URL(href!);
  expect(mail.protocol + mail.pathname).toBe("mailto:hello@sweetlayers.example.com");
  expect(mail.searchParams.get("subject")).toBe("Inquiry about our wedding on June 15, 2028");
  expect(mail.searchParams.get("body")).toContain("Hi Sweet Layers Bakery,");
  expect(mail.searchParams.get("body")).toContain("in Toronto");
  expect(mail.searchParams.get("body")).toMatch(/Thank you,\nJordan Reyes$/);
  await expect(page.getByTestId("email-hint").getByRole("link", { name: "See Premium" })).toHaveAttribute("href", "/pricing");
  await expectNoA11yViolations(page);
});
