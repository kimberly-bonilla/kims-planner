import "server-only";
import { ATTACHMENTS_TOTAL_MAX_BYTES, buildOutboundEmail } from "@kims-planner/core";
import { emailSettings, sendEmail, type EmailAttachment, type EmailSettings } from "@/lib/email/resend";
import { INQUIRY_BUCKET } from "@/lib/inquiries";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ClaimedVendor = { inquiry_vendor_id: string; vendor_name: string | null; vendor_email: string; reply_token: string };

const LINK_SECONDS = 60 * 60 * 24 * 30;
const PARALLEL = 4;

/**
 * The inquiry's photos as attachments, or (if together they're over 10 MB)
 * as links that work for 30 days.
 */
async function loadPhotos(inquiryId: string): Promise<{ attachments: EmailAttachment[]; links: string[] }> {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("inquiry_attachments")
    .select("storage_path, kind, created_at")
    .eq("inquiry_id", inquiryId)
    .order("created_at");
  const files = rows ?? [];
  if (files.length === 0) return { attachments: [], links: [] };

  const downloads = await Promise.all(files.map((f) => supabase.storage.from(INQUIRY_BUCKET).download(f.storage_path)));
  const blobs = downloads.map((d) => d.data);
  const total = blobs.reduce((sum, b) => sum + (b?.size ?? Infinity), 0);
  if (total <= ATTACHMENTS_TOTAL_MAX_BYTES) {
    let photo = 0;
    let palette = 0;
    const attachments = await Promise.all(
      files.map(async (f, i) => {
        const blob = blobs[i]!;
        const n = f.kind === "palette" ? ++palette : ++photo;
        const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
        return {
          name: `${f.kind === "palette" ? "colour-palette" : "inspiration-photo"}-${n}.${ext}`,
          contentBase64: Buffer.from(await blob.arrayBuffer()).toString("base64"),
          contentType: blob.type || "image/jpeg",
        };
      }),
    );
    return { attachments, links: [] };
  }
  const { data: signed } = await supabase.storage.from(INQUIRY_BUCKET).createSignedUrls(
    files.map((f) => f.storage_path),
    LINK_SECONDS,
  );
  return { attachments: [], links: (signed ?? []).flatMap((s) => (s.signedUrl ? [s.signedUrl] : [])) };
}

/**
 * Send each claimed vendor their own email and record the result (service
 * role). Returns how many went. Each vendor is recorded even if another fails.
 */
export async function sendToClaimed(
  settings: EmailSettings,
  claimed: ClaimedVendor[],
  inquiry: { id: string; subject: string; body: string; senderName: string },
): Promise<{ sent: number; failed: number }> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Sending needs SUPABASE_SERVICE_ROLE_KEY");
  const photos = await loadPhotos(inquiry.id);
  let sent = 0;
  let failed = 0;

  const sendOne = async (vendor: ClaimedVendor) => {
    const email = buildOutboundEmail({
      senderName: inquiry.senderName,
      fromAddress: settings.fromAddress,
      replyDomain: settings.replyDomain,
      replyToken: vendor.reply_token,
      vendorEmail: vendor.vendor_email,
      subject: inquiry.subject,
      body: inquiry.body,
      photoLinks: photos.links,
    });
    const result = await sendEmail(settings, email, photos.attachments);
    if (!result.ok) console.error("Inquiry send failed:", result.error);
    const { error } = await admin.rpc("record_vendor_send", {
      target_inquiry_vendor_id: vendor.inquiry_vendor_id,
      succeeded: result.ok,
      provider_id: result.ok ? result.messageId : null,
      failure: result.ok ? null : "The email couldn't be delivered to the sending service.",
      from_address: email.from,
      to_address: email.to,
      message_subject: email.subject,
      message_body: email.textBody,
    });
    if (error) console.error("Recording an inquiry send failed:", error.message);
    if (result.ok) sent++;
    else failed++;
  };

  for (let i = 0; i < claimed.length; i += PARALLEL) {
    await Promise.all(claimed.slice(i, i + PARALLEL).map(sendOne));
  }
  return { sent, failed };
}

export { emailSettings };
