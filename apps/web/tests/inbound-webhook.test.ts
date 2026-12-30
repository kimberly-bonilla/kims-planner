import { describe, expect, it, vi } from "vitest";
import { handleInboundWebhook, type InboundDeps, type RecordedReply } from "@/lib/email/inbound-webhook";
import type { ReceivedEmail } from "@/lib/email/resend";
import { signWebhook, verifyWebhookSignature } from "@/lib/email/webhook-signature";

const SECRET = `whsec_${Buffer.from("test-webhook-secret").toString("base64")}`;
const NOW = 1_797_000_000_000;
const TS = String(Math.floor(NOW / 1000));
const TOKEN = "0f9e8d7c6b5a49382716a5b4c3d2e1f0";

const event = (to = [`reply+${TOKEN}@reply.kimsplanner.test`], type = "email.received") =>
  JSON.stringify({ type, created_at: "2026-12-17T10:00:00Z", data: { email_id: "em_1", from: "hello@sweetlayers.example.com", to, subject: "Re: Cake" } });

const signed = (body: string, secret = SECRET, ts = TS) => ({ id: "msg_1", timestamp: ts, signature: signWebhook(secret, "msg_1", ts, body) });

const email: ReceivedEmail = {
  id: "em_1",
  from: "Maria at Sweet Layers <hello@sweetlayers.example.com>",
  to: [`reply+${TOKEN}@reply.kimsplanner.test`],
  subject: "Re: Cake",
  text: "Yes, June 15 works.\n\nOn Tue, Dec 16, 2026 at 3:42 PM Jordan <outreach@kimsplanner.test> wrote:\n> Hello",
  html: null,
  messageId: "<abc@mail.example.com>",
  createdAt: "2026-12-17T10:00:00Z",
  attachments: [],
};

const recorded: RecordedReply = {
  messageId: "m1",
  inserted: true,
  ownerId: "u1",
  eventId: "e1",
  conversationId: "c1",
  eventName: "Our Wedding",
  vendorName: "Sweet Layers Bakery",
  notificationId: "n1",
};

function deps(overrides: Partial<InboundDeps> = {}) {
  const tasks: (() => Promise<void>)[] = [];
  const d = {
    webhookSecret: SECRET,
    replyDomain: "reply.kimsplanner.test",
    fetchEmail: vi.fn(async () => email),
    recordReply: vi.fn(async () => recorded as RecordedReply | null),
    recordFailure: vi.fn(async () => {}),
    afterResponse: vi.fn((task: () => Promise<void>) => void tasks.push(task)),
    saveAttachments: vi.fn(async () => {}),
    notifyByEmail: vi.fn(async () => {}),
    now: () => NOW,
    ...overrides,
  };
  return { d, runAfter: () => Promise.all(tasks.map((t) => t())) };
}

describe("webhook signatures", () => {
  it("accepts Resend's signature and refuses anything else", () => {
    const body = event();
    const h = signed(body);
    expect(verifyWebhookSignature({ secret: SECRET, ...h, body, now: NOW })).toBe(true);
    expect(verifyWebhookSignature({ secret: SECRET, ...h, signature: `v1,bogus ${h.signature}`, body, now: NOW })).toBe(true);
    expect(verifyWebhookSignature({ secret: SECRET, ...h, body: body + " ", now: NOW })).toBe(false);
    expect(verifyWebhookSignature({ secret: SECRET, ...signed(body, `whsec_${Buffer.from("other").toString("base64")}`), body, now: NOW })).toBe(false);
    expect(verifyWebhookSignature({ secret: SECRET, ...h, body, now: NOW + 6 * 60_000 })).toBe(false);
    expect(verifyWebhookSignature({ secret: SECRET, ...h, signature: h.signature.replace("v1,", "v2,"), body, now: NOW })).toBe(false);
    expect(verifyWebhookSignature({ secret: SECRET, id: null, timestamp: TS, signature: h.signature, body, now: NOW })).toBe(false);
  });
});

describe("handleInboundWebhook", () => {
  it("refuses unsigned requests and ignores other events", async () => {
    const { d } = deps();
    expect((await handleInboundWebhook(event(), { id: "x", timestamp: TS, signature: "v1,nope" }, d)).status).toBe(401);
    const other = event(undefined, "email.sent");
    expect(await (await handleInboundWebhook(other, signed(other), d)).json()).toEqual({ ignored: true });
    expect(d.fetchEmail).not.toHaveBeenCalled();
  });

  it("records the reply without the quoted history, then saves files and emails the user", async () => {
    const { d, runAfter } = deps();
    const body = event();
    const res = await handleInboundWebhook(body, signed(body), d);
    expect(res.status).toBe(200);
    expect(d.recordReply).toHaveBeenCalledWith({
      token: TOKEN,
      providerId: "em_1",
      senderEmail: "hello@sweetlayers.example.com",
      senderName: "Maria at Sweet Layers",
      recipient: `reply+${TOKEN}@reply.kimsplanner.test`,
      subject: "Re: Cake",
      replyText: "Yes, June 15 works.",
      fullText: email.text,
      rfcMessageId: "<abc@mail.example.com>",
      receivedAt: "2026-12-17T10:00:00Z",
    });
    await runAfter();
    expect(d.saveAttachments).toHaveBeenCalledWith(recorded, email);
    expect(d.notifyByEmail).toHaveBeenCalledWith(recorded, "Yes, June 15 works.");
  });

  it("uses the HTML when there's no text part", async () => {
    const { d } = deps({ fetchEmail: vi.fn(async () => ({ ...email, text: null, html: "<p>We&#39;re free!</p><div>On Mon, Jordan wrote:</div><blockquote>Hi</blockquote>" })) });
    const body = event();
    await handleInboundWebhook(body, signed(body), d);
    expect(vi.mocked(d.recordReply).mock.calls[0]![0].replyText).toBe("We're free!");
  });

  it("does nothing more for a delivery it already recorded", async () => {
    const { d, runAfter } = deps({ recordReply: vi.fn(async () => ({ ...recorded, inserted: false, notificationId: null })) });
    const body = event();
    expect((await handleInboundWebhook(body, signed(body), d)).status).toBe(200);
    await runAfter();
    expect(d.afterResponse).not.toHaveBeenCalled();
    expect(d.notifyByEmail).not.toHaveBeenCalled();
  });

  it("keeps emails it can't place, and answers 200 so Resend doesn't retry them", async () => {
    const noAddress = deps();
    const body = event(["someone@kimsplanner.test"]);
    expect((await handleInboundWebhook(body, signed(body), noAddress.d)).status).toBe(200);
    expect(noAddress.d.recordFailure).toHaveBeenCalledWith("no_reply_address", "em_1", expect.objectContaining({ subject: "Re: Cake" }));
    expect(noAddress.d.fetchEmail).not.toHaveBeenCalled();

    const unknown = deps({ recordReply: vi.fn(async () => null) });
    const body2 = event();
    expect((await handleInboundWebhook(body2, signed(body2), unknown.d)).status).toBe(200);
    expect(unknown.d.recordFailure).toHaveBeenCalledWith("unknown_reply_token", "em_1", expect.any(Object));
    // Only who and when are kept, never the message.
    expect(JSON.stringify(vi.mocked(unknown.d.recordFailure).mock.calls[0])).not.toContain("June 15");
  });

  it("answers 500 when the reply couldn't be stored, so Resend tries again", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { d } = deps({ fetchEmail: vi.fn(async () => Promise.reject(new Error("Resend 500"))) });
    const body = event();
    expect((await handleInboundWebhook(body, signed(body), d)).status).toBe(500);
    const db = deps({ recordReply: vi.fn(async () => Promise.reject(new Error("db down"))) });
    expect((await handleInboundWebhook(body, signed(body), db.d)).status).toBe(500);
    quiet.mockRestore();
  });

  it("a failed attachment doesn't stop the email to the user", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { d, runAfter } = deps({ saveAttachments: vi.fn(async () => Promise.reject(new Error("storage down"))) });
    const body = event();
    await handleInboundWebhook(body, signed(body), d);
    await runAfter();
    expect(d.notifyByEmail).toHaveBeenCalled();
    quiet.mockRestore();
  });
});
