import "server-only";
import { INBOUND_ATTACHMENTS, buildReplyNotificationEmail, safeFilename } from "@kims-planner/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InboundDeps, RecordedReply } from "@/lib/email/inbound-webhook";
import {
  emailSettings,
  getReceivedEmail,
  listReceivedAttachments,
  sendEmail,
  type ReceivedEmail,
  type ReceivingSettings,
} from "@/lib/email/resend";
import { publicSiteUrl } from "@/lib/site-url";

export const MESSAGE_BUCKET = "message-attachments";

type ReplyRow = {
  message_id: string;
  inserted: boolean;
  inquiry_vendor_id: string;
  owner_id: string;
  event_id: string;
  event_name: string;
  vendor_name: string;
  notification_id: string | null;
};

/** Store the vendor's files (up to 10, each up to 10 MB) in the private bucket. */
async function saveAttachments(admin: SupabaseClient, settings: ReceivingSettings, reply: RecordedReply, email: ReceivedEmail) {
  // Inline images (logos and signatures) aren't files the vendor meant to send.
  const wanted = email.attachments.filter((a) => a.disposition !== "inline");
  if (wanted.length === 0) return;
  const links = await listReceivedAttachments(settings, email.id);
  const files = links.filter((a) => a.disposition !== "inline" && a.size <= INBOUND_ATTACHMENTS.maxBytes).slice(0, INBOUND_ATTACHMENTS.maxFiles);
  if (links.length > files.length) console.warn(`Reply ${email.id}: kept ${files.length} of ${links.length} attachments (limits)`);

  for (const [i, file] of files.entries()) {
    const res = await fetch(file.downloadUrl, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    if (!res.ok) throw new Error(`Downloading an attachment failed (${res.status})`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > INBOUND_ATTACHMENTS.maxBytes) continue;
    const filename = safeFilename(file.filename);
    const path = `${reply.ownerId}/${reply.messageId}/${i + 1}-${filename}`;
    const { error: uploadError } = await admin.storage.from(MESSAGE_BUCKET).upload(path, bytes, { contentType: file.contentType, upsert: true });
    if (uploadError) throw new Error(`Storing an attachment failed: ${uploadError.message}`);
    const { error } = await admin
      .from("message_attachments")
      .upsert(
        { message_id: reply.messageId, storage_path: path, filename, content_type: file.contentType, size_bytes: bytes.length },
        { onConflict: "storage_path", ignoreDuplicates: true },
      );
    if (error) throw new Error(`Recording an attachment failed: ${error.message}`);
  }
}

/** Email the user that a vendor replied, and note it on the notification. */
async function notifyByEmail(admin: SupabaseClient, reply: RecordedReply, replyText: string) {
  const settings = emailSettings();
  if (!settings) return;
  const { data, error } = await admin.auth.admin.getUserById(reply.ownerId);
  const to = data?.user?.email;
  if (error || !to) throw new Error(`No email address for the user${error ? `: ${error.message}` : ""}`);
  const email = buildReplyNotificationEmail({
    vendorName: reply.vendorName,
    eventName: reply.eventName,
    replyText,
    link: `${publicSiteUrl()}/app/events/${reply.eventId}/hub/${reply.conversationId}`,
  });
  const result = await sendEmail(settings, { from: `"Kim's Planner" <${settings.fromAddress}>`, to, subject: email.subject, textBody: email.text }, [], "notification");
  if (!result.ok) throw new Error(result.error);
  if (reply.notificationId) {
    const { error: markError } = await admin.rpc("mark_notification_sent", { target_notification_id: reply.notificationId, channel: "email" });
    if (markError) throw new Error(`The email went out, but recording it failed: ${markError.message}`);
  }
}

/** The webhook's real dependencies: Resend and the database as the service role. */
export function inboundDeps(admin: SupabaseClient, settings: ReceivingSettings, afterResponse: InboundDeps["afterResponse"]): InboundDeps {
  return {
    webhookSecret: settings.webhookSecret,
    replyDomain: settings.replyDomain,
    fetchEmail: (id) => getReceivedEmail(settings, id),
    recordReply: async (r) => {
      const { data, error } = await admin.rpc("record_vendor_reply", {
        token: r.token,
        provider_id: r.providerId,
        sender_email: r.senderEmail,
        sender_name: r.senderName,
        recipient_email: r.recipient,
        message_subject: r.subject,
        reply_text: r.replyText,
        full_text: r.fullText,
        message_html: null,
        rfc_message_id: r.rfcMessageId,
        received_at: r.receivedAt,
      });
      if (error) throw new Error(`record_vendor_reply: ${error.message}`);
      const row = (data as ReplyRow[] | null)?.[0];
      if (!row) return null;
      return {
        messageId: row.message_id,
        inserted: row.inserted,
        conversationId: row.inquiry_vendor_id,
        ownerId: row.owner_id,
        eventId: row.event_id,
        eventName: row.event_name,
        vendorName: row.vendor_name,
        notificationId: row.notification_id,
      };
    },
    recordFailure: async (reason, emailId, details) => {
      console.warn(`Inbound email not matched (${reason}):`, emailId);
      const { error } = await admin.from("inbound_failures").insert({ reason, provider_email_id: emailId, payload: details });
      if (error) console.error("Recording an inbound failure failed:", error.message);
    },
    afterResponse,
    saveAttachments: (reply, email) => saveAttachments(admin, settings, reply, email),
    notifyByEmail: (reply, text) => notifyByEmail(admin, reply, text),
  };
}
