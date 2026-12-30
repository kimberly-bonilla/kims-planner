import "server-only";
import type { OutboundEmail } from "@kims-planner/core";

export type EmailSettings = {
  apiKey: string;
  fromAddress: string;
  replyDomain: string;
  apiUrl: string;
};

/**
 * Resend settings from the environment, or null until they're all set (see
 * docs/email-setup.md). Sending also needs the service-role key, which
 * records each result. While null, approved inquiries wait with a
 * "coming soon" note. Server only: the key never reaches the browser.
 */
export function emailSettings(): EmailSettings | null {
  const env = process.env;
  const apiKey = env.RESEND_API_KEY;
  const fromAddress = env.EMAIL_FROM_ADDRESS;
  const replyDomain = env.EMAIL_REPLY_DOMAIN;
  if (!apiKey || !fromAddress || !replyDomain || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  // Tests point this at a local stand-in; production uses Resend.
  const apiUrl = (env.RESEND_API_URL || "https://api.resend.com").replace(/\/+$/, "");
  return { apiKey, fromAddress, replyDomain, apiUrl };
}

export type EmailAttachment = { name: string; contentBase64: string; contentType: string };

export type SendResult = { ok: true; messageId: string } | { ok: false; error: string };

/** An email to send: Reply-To is optional (notifications to users have none). */
type EmailToSend = Omit<OutboundEmail, "replyTo"> & { replyTo?: string; headers?: Record<string, string> };

/**
 * Send one email through Resend's API. Never throws. With an idempotency
 * key, Resend sends that email once even if asked again within 24 hours.
 */
export async function sendEmail(
  settings: EmailSettings,
  email: EmailToSend,
  attachments: EmailAttachment[],
  category: "inquiry" | "notification" | "reply" = "inquiry",
  idempotencyKey?: string,
): Promise<SendResult> {
  try {
    const res = await fetch(`${settings.apiUrl}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
        subject: email.subject,
        text: email.textBody,
        ...(email.headers && Object.keys(email.headers).length > 0 ? { headers: email.headers } : {}),
        tags: [{ name: "category", value: category }],
        attachments: attachments.map((a) => ({ filename: a.name, content: a.contentBase64, content_type: a.contentType })),
      }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as { id?: string; name?: string; message?: string } | null;
    if (res.ok && data?.id) return { ok: true, messageId: data.id };
    return { ok: false, error: `Resend ${res.status}${data?.name ? ` (${data.name}: ${data.message ?? ""})` : ""}`.slice(0, 300) };
  } catch (e) {
    return { ok: false, error: `Resend request failed: ${(e as Error).name}` };
  }
}

export type ReceivingSettings = { apiKey: string; webhookSecret: string; replyDomain: string; apiUrl: string };

/**
 * Settings for receiving vendor replies, or null until they're all set (see
 * docs/email-setup.md). Reading received emails needs a Full access key, kept
 * separate from the sending key.
 */
export function receivingSettings(): ReceivingSettings | null {
  const env = process.env;
  const apiKey = env.RESEND_RECEIVING_API_KEY;
  const webhookSecret = env.RESEND_WEBHOOK_SECRET;
  const replyDomain = env.EMAIL_REPLY_DOMAIN;
  if (!apiKey || !webhookSecret || !replyDomain || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const apiUrl = (env.RESEND_API_URL || "https://api.resend.com").replace(/\/+$/, "");
  return { apiKey, webhookSecret, replyDomain, apiUrl };
}

export type ReceivedAttachment = { id: string; filename: string; contentType: string; size: number; disposition: string | null };

export type ReceivedEmail = {
  id: string;
  from: string;
  to: string[];
  subject: string;
  text: string | null;
  html: string | null;
  messageId: string | null;
  createdAt: string | null;
  attachments: ReceivedAttachment[];
};

type RawAttachment = { id: string; filename?: string; content_type?: string; size?: number; content_disposition?: string | null; download_url?: string };

const asAttachment = (a: RawAttachment): ReceivedAttachment => ({
  id: a.id,
  filename: a.filename || "attachment",
  contentType: a.content_type || "application/octet-stream",
  size: typeof a.size === "number" ? a.size : 0,
  disposition: a.content_disposition ?? null,
});

async function receivingGet<T>(settings: ReceivingSettings, path: string): Promise<T> {
  const res = await fetch(`${settings.apiUrl}${path}`, {
    headers: { Authorization: `Bearer ${settings.apiKey}` },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { name?: string } | null;
    throw new Error(`Resend ${res.status}${data?.name ? ` (${data.name})` : ""} for ${path.split("/").slice(0, 3).join("/")}`);
  }
  return (await res.json()) as T;
}

/** A received email's content (the webhook only carries who and when). Throws on failure. */
export async function getReceivedEmail(settings: ReceivingSettings, id: string): Promise<ReceivedEmail> {
  const data = await receivingGet<{
    id: string;
    from?: string;
    to?: string[];
    subject?: string;
    text?: string | null;
    html?: string | null;
    message_id?: string | null;
    created_at?: string | null;
    headers?: Record<string, string> | null;
    attachments?: RawAttachment[];
  }>(settings, `/emails/receiving/${encodeURIComponent(id)}`);
  return {
    id: data.id,
    // headers.from keeps the sender's display name; data.from is the bare address.
    from: data.headers?.from || data.from || "",
    to: data.to ?? [],
    subject: data.subject ?? "",
    text: data.text ?? null,
    html: data.html ?? null,
    messageId: data.message_id ?? null,
    createdAt: data.created_at ?? null,
    attachments: (data.attachments ?? []).map(asAttachment),
  };
}

/** Download links for a received email's attachments (each works for about an hour). */
export async function listReceivedAttachments(
  settings: ReceivingSettings,
  emailId: string,
): Promise<(ReceivedAttachment & { downloadUrl: string })[]> {
  const data = await receivingGet<{ data?: RawAttachment[] }>(settings, `/emails/receiving/${encodeURIComponent(emailId)}/attachments?limit=100`);
  return (data.data ?? []).flatMap((a) => (a.download_url ? [{ ...asAttachment(a), downloadUrl: a.download_url }] : []));
}
