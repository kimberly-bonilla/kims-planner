import { APP_NAME } from "./brand";

/** Files a vendor attaches to a reply: we keep up to this many, each up to this size. */
export const INBOUND_ATTACHMENTS = { maxFiles: 10, maxBytes: 10 * 1024 * 1024 } as const;

/** "Sweet Layers <hello@example.com>" → name and address. A bare address has no name. */
export function parseEmailAddress(value: string): { name: string | null; email: string } {
  const trimmed = value.trim();
  const angle = trimmed.match(/^(.*)<([^<>]+)>\s*$/);
  if (!angle) return { name: null, email: trimmed.toLowerCase() };
  const name = angle[1]!.trim().replace(/^"(.*)"$/, "$1").trim();
  return { name: name || null, email: angle[2]!.trim().toLowerCase() };
}

/**
 * The token in a reply address (reply+{token}@{reply domain}), or null when
 * the address isn't one of ours.
 */
export function parseReplyToken(address: string, replyDomain: string): string | null {
  const { email } = parseEmailAddress(address);
  const at = email.lastIndexOf("@");
  if (at < 0 || email.slice(at + 1) !== replyDomain.trim().toLowerCase()) return null;
  const local = email.slice(0, at).match(/^reply\+([a-z0-9]{16,64})$/);
  return local ? local[1]! : null;
}

/** The first reply token among an email's recipients. */
export function findReplyToken(recipients: readonly string[], replyDomain: string): string | null {
  for (const r of recipients) {
    const token = parseReplyToken(r, replyDomain);
    if (token) return token;
  }
  return null;
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

/** Plain text from an HTML email, for replies sent without a text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (whole: string, code: string) => {
      if (code[0] === "#") {
        const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
      }
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Where the quoted earlier email starts, or -1. */
function quoteStart(lines: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    // Gmail and Apple Mail: "On Tue, Dec 16, 2026 at 3:42 PM Jordan <…> wrote:", sometimes wrapped over 2–3 lines.
    if (/^On\s/i.test(line)) {
      for (let k = i; k < Math.min(i + 3, lines.length); k++) {
        const next = lines[k]!.trim();
        if (k > i && next === "") break;
        if (/wrote:$/i.test(next)) return i;
      }
    }
    // Outlook: "-----Original Message-----", a line of underscores, or a From:/Sent: header block.
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(line)) return i;
    if (/^_{10,}$/.test(line)) return i;
    if (/^\*?From:\*?\s.+/i.test(line)) {
      for (let k = i + 1; k < Math.min(i + 5, lines.length); k++) {
        if (/^\*?(Sent|Date):\*?\s/i.test(lines[k]!.trim())) return i;
      }
    }
  }
  return -1;
}

/**
 * The vendor's new text, without the earlier emails quoted below it. Answers
 * written between quoted lines are kept; only the quoted history at the end
 * is removed. If nothing would be left, the whole text is returned.
 */
export function extractReplyText(text: string): string {
  const all = text.replace(/\r\n?/g, "\n").split("\n");
  let lines = all;
  const cut = quoteStart(lines);
  if (cut >= 0) lines = lines.slice(0, cut);
  // A trailing block of "> quoted" lines (and blanks) is history too.
  let end = lines.length;
  while (end > 0 && (lines[end - 1]!.trim() === "" || lines[end - 1]!.trimStart().startsWith(">"))) end--;
  const reply = lines.slice(0, end).join("\n").trim();
  return reply || all.join("\n").trim();
}

/** A file name that's safe to store and show: no folders or odd characters. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[^\p{L}\p{N}._ -]+/gu, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(-100);
  return cleaned || "attachment";
}

/** The email telling the user a vendor replied. */
export function buildReplyNotificationEmail(input: {
  vendorName: string;
  eventName: string;
  replyText: string;
  link: string;
}): { subject: string; text: string } {
  const vendor = input.vendorName.replace(/[\r\n]+/g, " ").trim() || "A vendor";
  const flat = input.replyText.replace(/\s+/g, " ").trim();
  const snippet = flat.length > 300 ? `${flat.slice(0, 300).trimEnd()}…` : flat;
  const parts = [`${vendor} replied to your inquiry for ${input.eventName}.`];
  if (snippet) parts.push(`“${snippet}”`);
  parts.push(`Read the conversation and reply in ${APP_NAME}:\n${input.link}`);
  parts.push(`—\nYou're getting this because a vendor answered an inquiry you sent with ${APP_NAME}.`);
  return { subject: `${vendor} replied to your inquiry`, text: parts.join("\n\n") };
}
