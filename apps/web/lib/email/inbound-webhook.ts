import { extractReplyText, findReplyToken, htmlToText, parseEmailAddress } from "@kims-planner/core";
import type { ReceivedEmail } from "@/lib/email/resend";
import { verifyWebhookSignature } from "@/lib/email/webhook-signature";

/** What record_vendor_reply returns when the token matched a vendor. */
export type RecordedReply = {
  messageId: string;
  inserted: boolean;
  ownerId: string;
  eventId: string;
  /** The vendor's conversation in the hub (inquiry_vendors.id). */
  conversationId: string;
  eventName: string;
  vendorName: string;
  notificationId: string | null;
};

export type ReplyToRecord = {
  token: string;
  providerId: string;
  senderEmail: string;
  senderName: string | null;
  recipient: string;
  subject: string;
  replyText: string;
  fullText: string;
  rfcMessageId: string | null;
  receivedAt: string | null;
};

/** What the webhook needs from Resend and the database (fakes in tests). */
export type InboundDeps = {
  webhookSecret: string;
  replyDomain: string;
  fetchEmail: (id: string) => Promise<ReceivedEmail>;
  /** Null when the token matches no vendor. */
  recordReply: (reply: ReplyToRecord) => Promise<RecordedReply | null>;
  recordFailure: (reason: string, emailId: string | null, details: Record<string, unknown>) => Promise<void>;
  /** Work done after answering Resend (attachments and the email to the user). */
  afterResponse: (task: () => Promise<void>) => void;
  saveAttachments: (reply: RecordedReply, email: ReceivedEmail) => Promise<void>;
  notifyByEmail: (reply: RecordedReply, replyText: string) => Promise<void>;
  now?: () => number;
};

type ReceivedEvent = {
  type?: string;
  data?: { email_id?: string; from?: string; to?: string[]; cc?: string[]; received_for?: string[]; subject?: string; created_at?: string };
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Handle one Resend webhook delivery. Answers 401 if it isn't signed by
 * Resend, 500 if the reply couldn't be stored yet (Resend retries), and 200
 * otherwise, including for emails we can't place, which are kept in
 * inbound_failures instead of being retried forever.
 */
export async function handleInboundWebhook(
  body: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  deps: InboundDeps,
): Promise<Response> {
  if (!verifyWebhookSignature({ secret: deps.webhookSecret, ...headers, body, now: deps.now?.() })) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: ReceivedEvent;
  try {
    event = JSON.parse(body) as ReceivedEvent;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (event.type !== "email.received") return Response.json({ ignored: true });

  const data = event.data ?? {};
  const emailId = typeof data.email_id === "string" ? data.email_id : null;
  if (!emailId) return Response.json({ error: "Missing email_id" }, { status: 400 });
  // Only who and when: never the message itself.
  const details = { from: data.from ?? null, to: strings(data.to), subject: data.subject ?? null, created_at: data.created_at ?? null };

  const recipients = [...strings(data.to), ...strings(data.received_for), ...strings(data.cc)];
  const token = findReplyToken(recipients, deps.replyDomain);
  if (!token) {
    await deps.recordFailure("no_reply_address", emailId, details);
    return Response.json({ ok: true, matched: false });
  }

  try {
    const email = await deps.fetchEmail(emailId);
    const fullText = email.text?.trim() ? email.text : email.html ? htmlToText(email.html) : "";
    const replyText = extractReplyText(fullText);
    const sender = parseEmailAddress(email.from || data.from || "");
    const recipient = recipients.find((r) => findReplyToken([r], deps.replyDomain)) ?? "";
    const reply = await deps.recordReply({
      token,
      providerId: emailId,
      senderEmail: sender.email,
      senderName: sender.name,
      recipient: parseEmailAddress(recipient).email,
      subject: email.subject || data.subject || "",
      replyText,
      fullText,
      rfcMessageId: email.messageId,
      receivedAt: email.createdAt ?? data.created_at ?? null,
    });
    if (!reply) {
      await deps.recordFailure("unknown_reply_token", emailId, details);
      return Response.json({ ok: true, matched: false });
    }
    if (reply.inserted) {
      deps.afterResponse(async () => {
        await deps.saveAttachments(reply, email).catch((e: unknown) => console.error("Saving reply attachments failed:", (e as Error).message));
        await deps.notifyByEmail(reply, replyText).catch((e: unknown) => console.error("Reply notification email failed:", (e as Error).message));
      });
    }
    return Response.json({ ok: true, matched: true });
  } catch (e) {
    // Not stored: answer with an error so Resend tries again later.
    console.error("Inbound email failed:", (e as Error).message);
    return Response.json({ error: "Try again" }, { status: 500 });
  }
}
