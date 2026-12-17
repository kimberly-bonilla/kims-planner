import { APP_NAME } from "./brand";

/** Mirrors public.send_limit in the database (protects the sending domain's reputation). */
export const SEND_LIMITS = { vendorEmailsPerDay: 25, inquiriesPerHour: 5 } as const;

/** Photos go as attachments up to this total; above it, as links instead. */
export const ATTACHMENTS_TOTAL_MAX_BYTES = 10 * 1024 * 1024;

export const SEND_STATUSES = ["pending", "sending", "sent", "failed"] as const;
export type SendStatus = (typeof SEND_STATUSES)[number];

export function sendStatusLabel(status: SendStatus): string {
  return { pending: "Not sent yet", sending: "Sending…", sent: "Sent", failed: "Failed" }[status];
}

/** The address vendors reply to; Slice 17 matches the token to the conversation. */
export function replyAddress(token: string, replyDomain: string): string {
  return `reply+${token}@${replyDomain}`;
}

/**
 * A display name safe inside a quoted From header: no quotes, backslashes,
 * angle brackets or line breaks, and not too long.
 */
export function headerSafeName(name: string): string {
  return name
    .replace(/[\r\n"\\<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
}

export type OutboundEmail = { from: string; to: string; replyTo: string; subject: string; textBody: string };

/**
 * One vendor's email: from the user "via Kim's Planner" at the app's domain,
 * Reply-To carrying the vendor's token, the approved text, photo links when
 * they're too big to attach, and a short footer.
 */
export function buildOutboundEmail(input: {
  senderName: string;
  fromAddress: string;
  replyDomain: string;
  replyToken: string;
  vendorEmail: string;
  subject: string;
  body: string;
  photoLinks?: string[];
}): OutboundEmail {
  const name = headerSafeName(input.senderName);
  const from = name ? `"${name} via ${APP_NAME}" <${input.fromAddress}>` : `"${APP_NAME}" <${input.fromAddress}>`;
  const parts = [input.body.trim()];
  if (input.photoLinks && input.photoLinks.length > 0) {
    parts.push(`Inspiration photos (links work for 30 days):\n${input.photoLinks.join("\n")}`);
  }
  parts.push(`—\nSent with ${APP_NAME}${name ? ` on behalf of ${name}` : ""}. Reply to this email to answer ${name ? "them" : "the sender"} directly.`);
  return {
    from,
    to: input.vendorEmail,
    replyTo: replyAddress(input.replyToken, input.replyDomain),
    subject: input.subject.replace(/[\r\n]+/g, " ").trim(),
    textBody: parts.join("\n\n"),
  };
}

/** Friendly messages for sending. */
export function sendMessage(code: string | undefined): string {
  switch (code) {
    case "send_limit_day":
      return `You can email up to ${SEND_LIMITS.vendorEmailsPerDay} vendors a day. Try again tomorrow, or choose fewer vendors.`;
    case "send_limit_hour":
      return `You can send up to ${SEND_LIMITS.inquiriesPerHour} inquiries an hour. Try again a little later.`;
    case "send_not_configured":
      return "Sending emails from the app isn't available yet. Your approved email is saved.";
    case "inquiry_not_approved":
      return "This inquiry has already been sent, or isn't approved yet.";
    case "inquiry_vendor_count":
      return "There's no vendor left to send this inquiry to.";
    case "send_not_retryable":
      return "This email can't be sent again right now.";
    case "inquiry_not_allowed":
      return "This inquiry can't be sent. Premium may have ended, or the event is read-only.";
    default:
      return "Something went wrong while sending. Try again.";
  }
}
