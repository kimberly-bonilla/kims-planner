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

/** Send one email through Resend's API. Never throws. */
export async function sendEmail(settings: EmailSettings, email: OutboundEmail, attachments: EmailAttachment[]): Promise<SendResult> {
  try {
    const res = await fetch(`${settings.apiUrl}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        reply_to: email.replyTo,
        subject: email.subject,
        text: email.textBody,
        tags: [{ name: "category", value: "inquiry" }],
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
