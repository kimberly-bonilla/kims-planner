import "server-only";
import { buildHubReplyEmail, replyPhotosProblem } from "@kims-planner/core";
import { sendEmail, type EmailAttachment, type EmailSettings } from "@/lib/email/resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { MESSAGE_BUCKET } from "@/lib/vendor-replies";

/** A saved reply, as start_hub_reply and start_hub_reply_retry return it. */
export type ClaimedReply = {
  message_id: string;
  to_email: string;
  reply_token: string;
  subject: string;
  body: string;
  in_reply_to: string | null;
  thread_ids: string[];
  photo_paths: string[];
};

/**
 * The photos at these paths, read as the signed-in user (storage only shows
 * them their own folder). null if any is missing or isn't really a JPEG.
 */
export async function loadReplyPhotos(paths: string[]): Promise<EmailAttachment[] | null> {
  if (paths.length === 0) return [];
  const supabase = await createClient();
  const files = await Promise.all(
    paths.map(async (path) => {
      const { data } = await supabase.storage.from(MESSAGE_BUCKET).download(path);
      return data ? Buffer.from(await data.arrayBuffer()) : null;
    }),
  );
  const photos: Buffer[] = [];
  for (const file of files) {
    if (!file || file[0] !== 0xff || file[1] !== 0xd8 || file[2] !== 0xff) return null;
    photos.push(file);
  }
  if (replyPhotosProblem(photos.map((p) => p.length))) return null;
  return photos.map((p, i) => ({ name: `photo-${i + 1}.jpg`, contentBase64: p.toString("base64"), contentType: "image/jpeg" }));
}

/** Sends a saved reply and records the result. Returns whether it went. */
export async function sendClaimedReply(settings: EmailSettings, reply: ClaimedReply, photos: EmailAttachment[] | null, senderName: string): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Sending needs SUPABASE_SERVICE_ROLE_KEY");
  const email = buildHubReplyEmail({
    senderName,
    fromAddress: settings.fromAddress,
    replyDomain: settings.replyDomain,
    replyToken: reply.reply_token,
    to: reply.to_email,
    subject: reply.subject,
    body: reply.body,
    inReplyTo: reply.in_reply_to,
    threadIds: reply.thread_ids,
  });
  // The key makes a retry safe when the first try went out but its answer was lost.
  const result = photos
    ? await sendEmail(settings, email, photos, "reply", `hub-reply/${reply.message_id}`)
    : ({ ok: false, error: "its photos couldn't be read" } as const);
  if (!result.ok) console.error("Hub reply failed:", result.error);
  const { error } = await admin.rpc("record_hub_reply", {
    target_message_id: reply.message_id,
    succeeded: result.ok,
    provider_id: result.ok ? result.messageId : null,
    from_address: email.from,
  });
  if (error) console.error("Recording a hub reply failed:", error.message);
  return result.ok;
}
