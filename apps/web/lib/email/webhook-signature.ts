import { createHmac, timingSafeEqual } from "node:crypto";

/** Deliveries older (or newer) than this are refused, so a captured request can't be replayed later. */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

function key(secret: string): Buffer {
  return Buffer.from(secret.trim().replace(/^whsec_/, ""), "base64");
}

/** The signature header value for a body (Resend signs webhooks the Svix way). Used by tests. */
export function signWebhook(secret: string, id: string, timestamp: string, body: string): string {
  return `v1,${createHmac("sha256", key(secret)).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

/**
 * Is this webhook genuinely from Resend? Checks the svix-signature header
 * against an HMAC-SHA256 of "{svix-id}.{svix-timestamp}.{raw body}" with the
 * endpoint's signing secret, and that the timestamp is recent.
 */
export function verifyWebhookSignature(input: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now?: number;
}): boolean {
  const { id, timestamp, signature } = input;
  if (!id || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const secretKey = key(input.secret);
  if (secretKey.length === 0) return false;
  const expected = createHmac("sha256", secretKey).update(`${id}.${timestamp}.${input.body}`).digest();
  // The header can hold several space-separated signatures (e.g. while a secret is rotated).
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
