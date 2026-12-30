import { deflateSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { signWebhook } from "../lib/email/webhook-signature";
import { expectNoA11yViolations } from "./a11y";

/**
 * Creates real accounts, uploads to local storage and uses the sample vendors
 * from supabase/seed.sql, so only runs against the local Supabase stack (CI).
 */
test.skip(process.env.E2E_SUPABASE !== "local", "Needs the local Supabase stack (E2E_SUPABASE=local)");

const WEBHOOK_SECRET = "whsec_dGVzdC13ZWJob29rLXNlY3JldA==";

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
  // The heart fills at once (optimistic); the announcement only appears once
  // the server has saved, so wait for it before moving on.
  const save = async (name: string) => {
    await page.getByRole("button", { name: `Save ${name}`, exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: `${name} was saved to My vendors.` })).toBeAttached();
  };
  await page.goto("/app/vendors?category=bakers");
  await save("Sweet Layers Bakery");
  await save("Sugar & Lace Cakes");
  await page.goto("/app/vendors?category=florists");
  await save("Peony & Thistle Florals");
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

test("Premium: AI writes the email, the user edits and approves it (OUT-4, OUT-5)", async ({ page }, testInfo) => {
  const userId = await signIn(page, `email-${testInfo.project.name}`);
  const eventUrl = await createEventWithVendors(page);
  await startTrial(userId);

  await page.goto(`${eventUrl}/inquiries/new?category=bakers`);
  const bakers = page.getByTestId("contact-bakers");
  await bakers.getByLabel(/Sweet Layers Bakery/).check();
  await bakers.getByLabel(/Sugar & Lace Cakes/).check();
  await bakers.getByRole("button", { name: "Write to 2 bakers" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Inquiry to bakers" })).toBeVisible();
  const inquiryUrl = page.url();
  const inquiryId = inquiryUrl.split("/").pop()!;
  const steps = page.getByRole("list", { name: "Inquiry steps" });
  await expect(steps.locator('[aria-current="step"]')).toContainText("Details");

  // An AI error keeps the user's details and offers "Try again".
  await page.getByLabel("Notes for the vendors").fill("MOCK_FAIL");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", { timeout: 10_000 });
  await page.getByRole("button", { name: "Write my email" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "couldn't write the email" });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Notes for the vendors")).toHaveValue("MOCK_FAIL");

  await page.getByLabel("Notes for the vendors").fill("Three tiers, sage green and ivory.");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved", { timeout: 10_000 });
  await alert.getByRole("button", { name: "Try again" }).click();

  // The draft mentions the event and asks the user's questions.
  const subject = page.getByLabel("Subject");
  const message = page.getByLabel("Message");
  await expect(subject).toHaveValue("Inquiry about our wedding on Thursday, June 15, 2028", { timeout: 15_000 });
  await expect(message).toHaveValue(/1\. Are you available on our date\?/);
  await expect(message).toHaveValue(/Thank you,\nJordan Reyes$/);
  await expect(steps.locator('[aria-current="step"]')).toContainText("Draft");
  await expectNoA11yViolations(page);
  // The OpenAI key stays on the server.
  expect(await page.content()).not.toContain("test-openai-key");

  // Edits save themselves and survive a reload.
  await message.fill(`${await message.inputValue()}\n\nP.S. We love lemon.`);
  await subject.fill("Cake for our wedding, June 15, 2028");
  await expect(page.getByTestId("email-save-status")).toHaveText("All changes saved", { timeout: 10_000 });
  await page.reload();
  await expect(page.getByLabel("Subject")).toHaveValue("Cake for our wedding, June 15, 2028");
  await expect(page.getByLabel("Message")).toHaveValue(/P\.S\. We love lemon\.$/);

  // "Write a new version" asks first; keeping this one changes nothing.
  await page.getByRole("button", { name: "Write a new version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Keep this one" }).click();
  await expect(page.getByLabel("Message")).toHaveValue(/P\.S\. We love lemon\.$/);

  // Approve: lists the vendors, then stores the user's text, not the AI's.
  await page.getByRole("button", { name: "Approve email" }).click();
  const dialog = page.getByRole("dialog", { name: "Approve this email?" });
  await expect(dialog.getByRole("list", { name: "Vendors" })).toContainText("Sugar & Lace Cakes");
  await expect(dialog.getByRole("list", { name: "Vendors" })).toContainText("Sweet Layers Bakery");
  await expectNoA11yViolations(page);
  await dialog.getByRole("button", { name: "Approve email" }).click();
  await expect(page.getByRole("heading", { name: "Your approved email" })).toBeVisible();
  await expect(page.getByTestId("inquiry-status")).toContainText("Approved. Nothing has been sent yet.");
  await expect(page.getByText("P.S. We love lemon.")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveCount(0);
  await expect(steps.locator('[aria-current="step"]')).toContainText("Review");
  const { data: row } = await service()
    .from("inquiries")
    .select("status, approved_email_subject, approved_email_body")
    .eq("id", inquiryId)
    .single();
  expect(row?.status).toBe("approved");
  expect(row?.approved_email_subject).toBe("Cake for our wedding, June 15, 2028");
  expect(row?.approved_email_body).toMatch(/P\.S\. We love lemon\.$/);
  const { count: sent } = await service().from("inquiry_vendors").select("id", { count: "exact", head: true }).eq("inquiry_id", inquiryId).neq("send_status", "pending");
  expect(sent).toBe(0);
  await expectNoA11yViolations(page);

  await page.goto(`${eventUrl}/inquiries`);
  await expect(page.getByRole("link", { name: /Bakers: 2 vendors/ })).toContainText("Approved");

  // The daily limit: a clear message, and the user can still write it themselves.
  const today = new Date().toISOString().slice(0, 10);
  const { error } = await service().from("ai_usage").upsert({ user_id: userId, day: today, kind: "inquiry_draft", count: 20 });
  if (error) throw error;
  await page.goto(`${eventUrl}/inquiries/new?category=florists`);
  await page.getByTestId("contact-florists").getByLabel(/Peony & Thistle Florals/).check();
  await page.getByRole("button", { name: "Write to 1 florist" }).click();
  await page.getByRole("button", { name: "Write my email" }).click();
  await expect(page.getByTestId("ai-limit")).toContainText("20 emails with AI today");
  await page.getByRole("button", { name: "I’ll write it myself" }).click();
  await expect(page.getByLabel("Subject")).toHaveValue("");
});

test("Premium: send the approved inquiry to each vendor, retry a failure (OUT-6)", async ({ page }, testInfo) => {
  // One long story: send, reply, answer from the hub, delete.
  test.setTimeout(120_000);
  const userId = await signIn(page, `send-${testInfo.project.name}`);
  const eventUrl = await createEventWithVendors(page);
  await startTrial(userId);
  const subject = `Cake inquiry ${testInfo.project.name} ${Date.now()}`;
  const mock = "http://localhost:3998";

  await page.goto(`${eventUrl}/inquiries/new?category=bakers`);
  const bakers = page.getByTestId("contact-bakers");
  await bakers.getByLabel(/Sweet Layers Bakery/).check();
  await bakers.getByLabel(/Sugar & Lace Cakes/).check();
  await bakers.getByRole("button", { name: "Write to 2 bakers" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Inquiry to bakers" })).toBeVisible();
  const inquiryId = page.url().split("/").pop()!;

  // One palette goes along as an attachment.
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add a colour palette" }).click();
  await (await chooser).setFiles({ name: "palette.png", mimeType: "image/png", buffer: png(60, 40, [167, 163, 118]) });
  await expect(page.getByRole("img", { name: "Colour palette 1" })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "I’ll write it myself" }).click();
  await page.getByLabel("Subject").fill(subject);
  await page.getByLabel("Message").fill("Hello,\n\nWe'd love a three-tier cake.\n\nThank you,\nJordan Reyes");
  await page.getByRole("button", { name: "Approve email" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve email" }).click();
  await expect(page.getByTestId("inquiry-status")).toContainText("Approved. Nothing has been sent yet.");

  // Sugar & Lace's first send fails.
  await fetch(`${mock}/fail-once`, { method: "POST", body: JSON.stringify({ to: "orders@sugarandlace.example.com", subject }) });
  await page.getByRole("button", { name: "Send to 2 vendors" }).click();
  const confirm = page.getByRole("dialog", { name: "Send to 2 vendors?" });
  await expect(confirm.getByRole("list", { name: "Vendors" })).toContainText("Sugar & Lace Cakes");
  await expectNoA11yViolations(page);
  await confirm.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByTestId("send-result")).toContainText("Sent to 1 of 2 vendors.", { timeout: 30_000 });
  const list = page.getByRole("list", { name: "Sending to" });
  await expect(list.getByRole("listitem").filter({ hasText: "Sweet Layers Bakery" })).toContainText("Sent");
  await expect(list.getByRole("listitem").filter({ hasText: "Sugar & Lace Cakes" })).toContainText("Failed");
  await expect(page.getByTestId("inquiry-status")).toContainText("Sent.");
  await expect(page.getByRole("button", { name: /^Send to/ })).toHaveCount(0);
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Retry Sugar & Lace Cakes" }).click();
  await expect(page.getByTestId("send-result")).toContainText("Sent to 1 vendor.", { timeout: 30_000 });
  await expect(list.getByRole("listitem").filter({ hasText: "Sugar & Lace Cakes" })).toContainText("Sent");

  // Two separate emails, each with its own reply address; nothing sent twice.
  const sent = (await (await fetch(`${mock}/sent?subject=${encodeURIComponent(subject)}`)).json()) as {
    from: string;
    to: string[];
    reply_to: string;
    text: string;
    attachments: { filename: string; bytes: number }[];
  }[];
  expect(sent.map((e) => e.to.join()).sort()).toEqual(["hello@sweetlayers.example.com", "orders@sugarandlace.example.com"]);
  expect(new Set(sent.map((e) => e.reply_to)).size).toBe(2);
  const { data: tokens } = await service().from("inquiry_vendors").select("reply_token").eq("inquiry_id", inquiryId);
  expect(sent.map((e) => e.reply_to).sort()).toEqual(tokens!.map((t) => `reply+${t.reply_token}@reply.kimsplanner.test`).sort());
  for (const email of sent) {
    expect(email.from).toBe(`"Jordan Reyes via Kim's Planner" <outreach@kimsplanner.test>`);
    expect(email.text).toContain("We'd love a three-tier cake.");
    expect(email.text).toContain("Sent with Kim's Planner on behalf of Jordan Reyes.");
    expect(email.attachments).toHaveLength(1);
    expect(email.attachments[0]!.filename).toBe("colour-palette-1.jpg");
  }

  // Both vendors are now Contacted.
  const { data: statuses } = await service().from("inquiry_vendors").select("saved_vendor:saved_vendors(status)").eq("inquiry_id", inquiryId);
  expect(statuses!.map((s) => (s.saved_vendor as unknown as { status: string }).status)).toEqual(["contacted", "contacted"]);

  // The sent email is in Messages.
  await page.goto(`${eventUrl}/hub`);
  const conversations = page.getByRole("list", { name: "Conversations" });
  await expect(conversations.getByRole("link")).toHaveCount(2);
  await expect(conversations).not.toContainText("unread");
  await conversations.getByRole("link", { name: /Sweet Layers Bakery/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Sweet Layers Bakery" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Messages with Sweet Layers Bakery" })).toContainText("We'd love a three-tier cake.");
  await expectNoA11yViolations(page);

  // ---- Slice 17: Sweet Layers replies from their own email app. ----
  const { data: sweet } = await service().from("inquiry_vendors").select("reply_token").eq("inquiry_id", inquiryId).eq("vendor_email", "hello@sweetlayers.example.com").single();
  const replyTo = `reply+${sweet!.reply_token}@reply.kimsplanner.test`;
  const emailId = `em-${testInfo.project.name}-${Date.now()}`;
  await fetch(`${mock}/inbound`, {
    method: "POST",
    body: JSON.stringify({
      id: emailId,
      from: "Maria at Sweet Layers <hello@sweetlayers.example.com>",
      to: [replyTo],
      subject: `Re: ${subject}`,
      text: `Hi Jordan,\n\nYes, June 15 works. Our menu is attached.\n\nMaria\n\nOn Tue, Dec 16, 2026 at 3:42 PM Jordan Reyes via Kim's Planner <\noutreach@kimsplanner.test> wrote:\n> We'd love a three-tier cake.`,
      message_id: "<reply-1@sweetlayers.example.com>",
      attachments: [{ id: "att-1", filename: "Menu 2027.pdf", content_type: "application/pdf", content_base64: Buffer.from("%PDF-1.4 menu").toString("base64") }],
    }),
  });
  const deliver = (body: string, signature?: string) => {
    const ts = String(Math.floor(Date.now() / 1000));
    return page.request.post("/api/webhooks/resend", {
      data: body,
      headers: { "content-type": "application/json", "svix-id": `msg-${emailId}`, "svix-timestamp": ts, "svix-signature": signature ?? signWebhook(WEBHOOK_SECRET, `msg-${emailId}`, ts, body) },
    });
  };
  const received = (id: string, to: string[]) => JSON.stringify({ type: "email.received", created_at: new Date().toISOString(), data: { email_id: id, from: "hello@sweetlayers.example.com", to, subject: `Re: ${subject}` } });

  expect((await deliver(received(emailId, [replyTo]), "v1,forged")).status()).toBe(401);
  expect((await deliver(received(emailId, [replyTo]))).status()).toBe(200);
  // Resend may deliver the same event twice: still one reply.
  expect((await deliver(received(emailId, [replyTo]))).status()).toBe(200);
  // An address that isn't a vendor's is kept aside, not lost.
  const strayId = `${emailId}-stray`;
  const strayTo = `reply+${"0".repeat(32)}@reply.kimsplanner.test`;
  await fetch(`${mock}/inbound`, { method: "POST", body: JSON.stringify({ id: strayId, from: "someone@example.com", to: [strayTo], subject: "Hello", text: "Hi" }) });
  expect((await deliver(received(strayId, [strayTo]))).status()).toBe(200);
  const { data: stray } = await service().from("inbound_failures").select("reason").eq("provider_email_id", strayId);
  expect(stray).toEqual([{ reason: "unknown_reply_token" }]);

  const { data: inbound } = await service().from("messages").select("id, body_text").eq("provider_message_id", emailId);
  expect(inbound).toHaveLength(1);
  expect(inbound![0]!.body_text).toBe("Hi Jordan,\n\nYes, June 15 works. Our menu is attached.\n\nMaria");
  // The file and the email to the user are handled just after the webhook answers.
  await expect.poll(async () => (await service().from("message_attachments").select("filename").eq("message_id", inbound![0]!.id)).data, { timeout: 15_000 }).toEqual([{ filename: "Menu 2027.pdf" }]);
  const { data: owner } = await service().auth.admin.getUserById(userId);
  await expect
    .poll(async () => ((await (await fetch(`${mock}/sent?subject=${encodeURIComponent("replied to your inquiry")}&to=${encodeURIComponent(owner.user!.email!)}`)).json()) as { text: string }[]).map((e) => e.text.includes("Yes, June 15 works.")), { timeout: 15_000 })
    .toEqual([true]);

  // Sweet Layers is Replied; Sugar & Lace is still Contacted.
  const { data: replied } = await service().from("inquiry_vendors").select("vendor_email, saved_vendor:saved_vendors(status)").eq("inquiry_id", inquiryId).order("vendor_email");
  expect(replied!.map((r) => (r.saved_vendor as unknown as { status: string }).status)).toEqual(["replied", "contacted"]);
  const { data: notes } = await service().from("notifications").select("title, channels_sent").eq("user_id", userId).eq("type", "vendor_reply");
  expect(notes).toEqual([{ title: "Sweet Layers Bakery replied to your inquiry", channels_sent: ["email"] }]);

  // ---- Slice 18: the reply is unread, first in the list, and can be filtered. ----
  await page.goto(`${eventUrl}/hub`);
  await expect(conversations.getByRole("link").first()).toContainText("Sweet Layers Bakery");
  await expect(conversations.getByRole("link").first()).toContainText("1 unread");
  await expect(conversations.getByRole("link").first()).toContainText("Replied");
  await expectNoA11yViolations(page);
  await page.getByLabel("Vendor status").selectOption("replied");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/\/hub\?status=replied$/);
  await expect(page.getByTestId("conversation-count")).toContainText("Showing 1 of 2.");
  await expect(conversations.getByRole("link")).toHaveCount(1);
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(conversations.getByRole("link")).toHaveCount(2);

  // The notification opens the vendor's own conversation.
  await page.goto("/app/notifications");
  // The notification itself (its Mark read and Delete buttons mention it too).
  await page.getByRole("list", { name: "Notifications" }).getByRole("button", { name: /^Unread: Sweet Layers Bakery replied to your inquiry/ }).click();
  await expect(page).toHaveURL(/\/hub\/[0-9a-f-]{36}$/);

  // The reply is there, without the quoted email, with the file.
  const thread = page.getByRole("list", { name: "Messages with Sweet Layers Bakery" });
  // The thread's own messages (the reply's file list is nested inside it).
  const threadMessages = thread.locator(":scope > li");
  await expect(threadMessages).toHaveCount(2);
  await expect(threadMessages.nth(1)).toContainText("Maria at Sweet Layers");
  await expect(thread).toContainText("Yes, June 15 works. Our menu is attached.");
  await expect(thread).not.toContainText("wrote:");
  const file = thread.getByRole("link", { name: /Menu 2027\.pdf/ });
  await expect(file).toBeVisible();
  expect((await page.request.get((await file.getAttribute("href"))!)).ok()).toBe(true);
  await expectNoA11yViolations(page);

  // ---- Slice 18b: answer from the hub, with AI help and a photo. The first send fails. ----
  const box = page.getByRole("textbox", { name: "Reply to Sweet Layers Bakery" });
  await box.fill("Could we come for a tasting?");
  await page.getByRole("button", { name: "Help me write this" }).click();
  await expect(box).toHaveValue(/^Hello,\n\nThank you for your message\. Could we come for a tasting\?/, { timeout: 15_000 });
  await box.fill("Hi Maria,\n\nCould we come for a tasting?\n\nJordan");
  await page.getByLabel("Choose photos for your reply").setInputFiles({ name: "cake.png", mimeType: "image/png", buffer: png(60, 40, [244, 222, 218]) });
  await expect(page.getByRole("list", { name: "Photos to send" }).getByRole("img", { name: "Photo 1" })).toBeVisible();
  await expectNoA11yViolations(page);
  await fetch(`${mock}/fail-once`, { method: "POST", body: JSON.stringify({ to: "hello@sweetlayers.example.com", subject }) });
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("It's saved in the conversation: choose Retry")).toBeVisible({ timeout: 30_000 });
  await expect(threadMessages).toHaveCount(3);
  await expect(threadMessages.nth(2)).toContainText("Not sent");
  await expect(box).toHaveValue("");
  await expectNoA11yViolations(page);
  await threadMessages.nth(2).getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("delivery")).toHaveCount(0, { timeout: 30_000 });
  await expect(threadMessages.nth(2)).toContainText("photo-1.jpg");

  // One email, in the vendor's thread, with the same reply address and the photo.
  const toSweet = (await (await fetch(`${mock}/sent?subject=${encodeURIComponent(subject)}&to=${encodeURIComponent("hello@sweetlayers.example.com")}`)).json()) as {
    subject: string;
    reply_to: string;
    text: string;
    headers?: Record<string, string>;
    idempotency_key: string | null;
    attachments: { filename: string }[];
  }[];
  expect(toSweet).toHaveLength(2);
  const hubReply = toSweet[1]!;
  expect(hubReply.subject).toBe(`Re: ${subject}`);
  expect(hubReply.reply_to).toBe(replyTo);
  expect(hubReply.text).toContain("Could we come for a tasting?");
  expect(hubReply.headers).toEqual({ "In-Reply-To": "<reply-1@sweetlayers.example.com>", References: "<reply-1@sweetlayers.example.com>" });
  expect(hubReply.idempotency_key).toMatch(/^hub-reply\//);
  expect(hubReply.attachments.map((f) => f.filename)).toEqual(["photo-1.jpg"]);

  // The vendor's answer lands in the same conversation.
  const secondId = `${emailId}-2`;
  await fetch(`${mock}/inbound`, {
    method: "POST",
    body: JSON.stringify({ id: secondId, from: "Maria <hello@sweetlayers.example.com>", to: [replyTo], subject: `Re: ${subject}`, text: "Saturday at 2 works!", message_id: "<reply-2@sweetlayers.example.com>" }),
  });
  expect((await deliver(received(secondId, [replyTo]))).status()).toBe(200);
  await page.reload();
  await expect(threadMessages).toHaveCount(4);
  await expect(threadMessages.nth(3)).toContainText("Saturday at 2 works!");

  // Opening it cleared the unread mark.
  const { data: vendorRow } = await service().from("inquiry_vendors").select("id").eq("inquiry_id", inquiryId).eq("vendor_email", "hello@sweetlayers.example.com").single();
  await expect.poll(async () => (await service().from("inquiry_vendors").select("last_read_at").eq("id", vendorRow!.id).single()).data!.last_read_at, { timeout: 15_000 }).not.toBeNull();
  await expect(async () => {
    await page.goto(`${eventUrl}/hub`);
    await expect(conversations.getByRole("link")).toHaveCount(2);
    await expect(conversations).not.toContainText("unread", { timeout: 1000 });
  }).toPass({ timeout: 20_000 });

  // ---- Slice 19: notes typed in the conversation show when comparing, and back. ----
  await page.goto(`${eventUrl}/hub/${vendorRow!.id}`);
  await page.getByText("Comparison notes").click();
  const price = page.getByLabel("Price for Sweet Layers Bakery");
  const availability = page.getByLabel("Availability for Sweet Layers Bakery");
  // Nothing is taken from the vendor's emails.
  await expect(availability).toHaveValue("");
  await price.fill("$450 with delivery");
  await price.blur();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toHaveCount(1, { timeout: 15_000 });
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "Compare bakers" }).click();
  await expect(page).toHaveURL(/\/compare\?category=bakers$/);
  const compared = page.getByRole("list", { name: "Bakers to compare" });
  await expect(compared.locator(":scope > li")).toHaveCount(1);
  await expect(compared).toContainText(/4 messages\s*· Last reply/);
  await expect(page.getByTestId("waiting")).toContainText("1 vendor you contacted hasn't replied yet.");
  await expect(price).toHaveValue("$450 with delivery");
  await availability.fill("Free on June 15");
  await availability.blur();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toHaveCount(1, { timeout: 15_000 });
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "Open conversation with Sweet Layers Bakery" }).click();
  await page.getByText("Comparison notes").click();
  await expect(availability).toHaveValue("Free on June 15");
  await page.goto(`${eventUrl}/hub`);

  // ---- Slice 18c: delete the other conversation. The inquiry stays. ----
  await conversations.getByRole("link", { name: /Sugar & Lace Cakes/ }).click();
  await page.getByRole("button", { name: "Delete conversation" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Delete this conversation?" });
  await expect(deleteDialog).toContainText("Your messages with Sugar & Lace Cakes");
  await expectNoA11yViolations(page);
  await deleteDialog.getByRole("button", { name: "Delete conversation" }).click();
  await expect(page).toHaveURL(/\/hub$/);
  await expect(conversations.getByRole("link")).toHaveCount(1);
  await expect(conversations).toContainText("Sweet Layers Bakery");

  // Without Premium the history can still be read, but not answered.
  await service().from("subscriptions").update({ status: "canceled", current_period_end: new Date(Date.now() - 864e5).toISOString() }).eq("user_id", userId);
  await page.goto(`${eventUrl}/hub/${vendorRow!.id}`);
  await expect(page.getByTestId("upgrade-prompt")).toBeVisible();
  await expect(threadMessages).toHaveCount(4);
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete conversation" })).toHaveCount(0);
  await expectNoA11yViolations(page);
  await page.goto(`${eventUrl}/compare`);
  await expect(page.getByTestId("upgrade-prompt")).toBeVisible();
  await expect(compared).toContainText("$450 with delivery");
  await expect(price).toHaveCount(0);
  await expectNoA11yViolations(page);
  const { data: kept } = await service().from("messages").select("id").eq("inquiry_vendor_id", vendorRow!.id);
  expect(kept).toHaveLength(4);

  // With Premium again: deleting the sent inquiry removes its conversations and files.
  await service().from("subscriptions").update({ status: "active", current_period_end: new Date(Date.now() + 30 * 864e5).toISOString() }).eq("user_id", userId);
  await page.goto(`${eventUrl}/inquiries/${inquiryId}`);
  await page.getByRole("button", { name: "Delete inquiry" }).click();
  await page.getByRole("dialog", { name: "Delete this inquiry?" }).getByRole("button", { name: "Delete inquiry" }).click();
  await expect(page).toHaveURL(/\/inquiries$/);
  await expect(page.getByText("No inquiries yet.")).toBeVisible();
  await page.goto(`${eventUrl}/hub`);
  await expect(page.getByText("No messages yet.")).toBeVisible();
  const { data: leftFiles } = await service().storage.from("message-attachments").list(`${userId}/${inbound![0]!.id}`);
  expect(leftFiles).toEqual([]);
});

test("Flow B: one inquiry, five vendors, their replies, compare and confirm (CNF-1…CNF-4)", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const userId = await signIn(page, `flow-b-${testInfo.project.name}`);
  await page.goto("/app/events/new");
  await page.getByLabel("Event name").fill("Jordan & Ash's Wedding");
  await page.getByLabel("Event date").fill("2028-06-15");
  await page.getByRole("button", { name: "Create event" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  const eventUrl = page.url();
  const eventId = eventUrl.split("/").pop()!;
  await startTrial(userId);
  // A Cake budget line without a price yet.
  await page.goto(`${eventUrl}/budget`);
  await page.getByRole("button", { name: "Add suggested categories" }).click();
  await page.getByRole("button", { name: "+ Add expense to Cake" }).click();
  const add = page.getByRole("dialog", { name: "Add an expense to Cake" });
  await add.getByLabel("Description").fill("Wedding cake");
  await add.getByRole("button", { name: "Add expense" }).click();
  await expect(add).toBeHidden();

  const bakers = ["Harbour Cake Studio", "Lakeside Patisserie", "Sugar & Lace Cakes", "Sweet Layers Bakery", "Windy City Wedding Cakes"];
  await page.goto("/app/vendors?category=bakers");
  for (const name of bakers) {
    await page.getByRole("button", { name: `Save ${name}`, exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: `${name} was saved to My vendors.` })).toBeAttached();
  }

  // One inquiry to all five.
  const subject = `Five bakers ${testInfo.project.name} ${Date.now()}`;
  await page.goto(`${eventUrl}/inquiries/new?category=bakers`);
  for (const name of bakers) await page.getByTestId("contact-bakers").getByLabel(new RegExp(name)).check();
  await page.getByRole("button", { name: "Write to 5 bakers" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Inquiry to bakers" })).toBeVisible();
  const inquiryId = page.url().split("/").pop()!;
  await page.getByRole("button", { name: "I’ll write it myself" }).click();
  await page.getByLabel("Subject").fill(subject);
  await page.getByLabel("Message").fill("Hello,\n\nWe'd love a three-tier cake.\n\nJordan");
  await page.getByRole("button", { name: "Approve email" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve email" }).click();
  await page.getByRole("button", { name: "Send to 5 vendors" }).click();
  await page.getByRole("dialog", { name: "Send to 5 vendors?" }).getByRole("button", { name: "Send now" }).click();
  await expect(page.getByTestId("send-result")).toContainText("Sent to 5 vendors.", { timeout: 30_000 });

  // Every vendor replies.
  const { data: contacted } = await service().from("inquiry_vendors").select("id, reply_token, vendor_email, vendor_name").eq("inquiry_id", inquiryId);
  expect(contacted).toHaveLength(5);
  for (const v of contacted!) {
    const id = `em-b-${v.reply_token}`;
    const to = [`reply+${v.reply_token}@reply.kimsplanner.test`];
    await fetch("http://localhost:3998/inbound", {
      method: "POST",
      body: JSON.stringify({ id, from: v.vendor_email, to, subject: `Re: ${subject}`, text: `Yes, we're free. ${v.vendor_name}`, message_id: `<${id}@example.com>` }),
    });
    const body = JSON.stringify({ type: "email.received", created_at: new Date().toISOString(), data: { email_id: id, from: v.vendor_email, to, subject: `Re: ${subject}` } });
    const ts = String(Math.floor(Date.now() / 1000));
    const response = await page.request.post("/api/webhooks/resend", {
      data: body,
      headers: { "content-type": "application/json", "svix-id": `msg-${id}`, "svix-timestamp": ts, "svix-signature": signWebhook(WEBHOOK_SECRET, `msg-${id}`, ts, body) },
    });
    expect(response.status()).toBe(200);
  }

  // Compare all five, write a price, and confirm the winner there.
  await page.goto(`${eventUrl}/compare`);
  const columns = page.getByRole("list", { name: "Bakers to compare" }).locator(":scope > li");
  await expect(columns).toHaveCount(5);
  await page.getByLabel("Price for Sweet Layers Bakery").fill("$450 with delivery");
  await page.getByLabel("Price for Sweet Layers Bakery").blur();
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toHaveCount(1, { timeout: 15_000 });
  const winner = columns.filter({ has: page.getByRole("heading", { name: "Sweet Layers Bakery" }) });
  await winner.getByRole("button", { name: "Confirm Vendor Sweet Layers Bakery" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm Sweet Layers Bakery?" });
  await expect(dialog).toContainText("Your price note: $450 with delivery");
  await expectNoA11yViolations(page);
  await dialog.getByRole("button", { name: "Confirm Vendor" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(winner.getByText("Add the price you agreed in your Cake budget.", { exact: true })).toBeVisible();
  await expect(winner.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(winner.getByRole("button", { name: /Confirm Vendor/ })).toHaveCount(0);
  await expectNoA11yViolations(page);

  // The conversation is all still there.
  await winner.getByRole("link", { name: /Open conversation/ }).click();
  const messages = page.getByRole("list", { name: "Messages with Sweet Layers Bakery" }).locator(":scope > li");
  await expect(messages).toHaveCount(2);
  await expect(messages.nth(1)).toContainText("Yes, we're free.");

  // The budget asks for the price. The note is never filled in.
  await page.getByRole("link", { name: "Go to Budget" }).click();
  const cakeRow = page.getByRole("row", { name: /Wedding cake/ });
  await expect(cakeRow).toHaveAttribute("data-needs-price", "true");
  await expect(cakeRow).toContainText("Add the price you agreed with Sweet Layers Bakery");
  await expect(cakeRow).toContainText("Not set");

  // Confirming from the conversation works too. There's no spare line, so it offers one.
  const harbour = contacted!.find((v) => v.vendor_name === "Harbour Cake Studio")!;
  await page.goto(`${eventUrl}/hub/${harbour.id}`);
  await page.getByRole("button", { name: "Confirm Vendor Harbour Cake Studio" }).click();
  await page.getByRole("dialog", { name: "Confirm Harbour Cake Studio?" }).getByRole("button", { name: "Confirm Vendor" }).click();
  await page.getByRole("button", { name: "Add a Cake budget line for Harbour Cake Studio" }).click({ timeout: 15_000 });
  await expect(page.getByText("Add the price you agreed in your Cake budget.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("list", { name: "Messages with Harbour Cake Studio" }).locator(":scope > li")).toHaveCount(2);
  await expectNoA11yViolations(page);

  // Their details are saved, and shown on the dashboard and in the event's details.
  const { data: confirmed } = await service().from("saved_vendors").select("confirmed_snapshot").eq("event_id", eventId).eq("status", "confirmed");
  expect(confirmed!.map((c) => (c.confirmed_snapshot as { contact_email: string }).contact_email).sort()).toEqual(["hello@sweetlayers.example.com", "studio@harbourcakes.example.com"]);
  for (const path of ["", "/settings"]) {
    await page.goto(`${eventUrl}${path}`);
    const card = page.getByRole("region", { name: "Your vendors" });
    await expect(card.getByRole("listitem")).toHaveCount(2);
    await expect(card.getByRole("link", { name: "(416) 555-0101" })).toHaveAttribute("href", "tel:4165550101");
    await expect(card.getByRole("link", { name: "Add the price you agreed with Sweet Layers Bakery" })).toBeVisible();
    await expectNoA11yViolations(page);
  }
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
  await page.goto(`${eventUrl}/compare`);
  await expect(page.getByTestId("upgrade-prompt")).toContainText("Compare vendors side by side");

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
