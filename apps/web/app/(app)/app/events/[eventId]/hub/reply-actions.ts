"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { REPLY_MAX_PHOTOS, buildReplyPrompt, hubReplyMessage, hubReplySchema, replyPhotoPath, replyPhotosProblem } from "@kims-planner/core";
import { AiDraftError, generateHubReply, openAiSettings } from "@/lib/ai/openai";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { emailSettings } from "@/lib/email/resend";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import { loadReplyPhotos, sendClaimedReply, type ClaimedReply } from "@/lib/hub-reply-send";
import { getConversationThread } from "@/lib/messages";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { MESSAGE_BUCKET } from "@/lib/vendor-replies";

const uuid = z.uuid();
const areIds = (...ids: string[]) => ids.every((id) => uuid.safeParse(id).success);

/** Premium, and an event the user can edit: the same rule as the database. */
async function replyProblem(eventId: string): Promise<string | null> {
  if (!(await getIsPremium())) return "Replying from the app is a Premium feature.";
  if (await isEventReadOnly(eventId)) return READ_ONLY_EVENT_MESSAGE;
  return null;
}

type Failure = { ok: false; message: string };

/**
 * Step 1 when a reply has photos: one-time upload links, at paths the server
 * chooses. The browser uploads straight to private storage, then sends.
 */
export async function prepareReplyPhotos(
  eventId: string,
  conversationId: string,
  replyId: string,
  sizes: number[],
): Promise<{ ok: true; urls: string[] } | Failure> {
  const user = await requireUser();
  const failed = { ok: false, message: "The photos couldn't be added. Please try again." } as const;
  if (!areIds(eventId, conversationId, replyId) || !Array.isArray(sizes)) return failed;
  const problem = (await replyProblem(eventId)) ?? replyPhotosProblem(sizes);
  if (problem) return { ok: false, message: problem };
  if (!(await getConversationThread(eventId, conversationId))) return failed;

  const admin = createAdminClient();
  if (!admin) return failed;
  // A reply that's already saved keeps the photos it was sent with.
  const supabase = await createClient();
  const { data: existing, error } = await supabase.from("messages").select("id").eq("id", replyId).maybeSingle();
  if (error || existing) return failed;
  const tickets = await Promise.all(
    // Upsert: trying again after a lost connection replaces the same photo.
    sizes.map((_, i) => admin.storage.from(MESSAGE_BUCKET).createSignedUploadUrl(replyPhotoPath(user.id, replyId, i + 1), { upsert: true })),
  );
  const urls = tickets.flatMap((t) => (t.data ? [t.data.signedUrl] : []));
  return urls.length === sizes.length ? { ok: true, urls } : failed;
}

export type ReplyResult =
  | { ok: true }
  /** saved: it's in the conversation, with Retry. newReply: this id was used for different text. */
  | { ok: false; message: string; saved?: boolean; newReply?: boolean };

/**
 * Send a reply from the hub. replyId is chosen once per reply by the browser
 * and becomes the message's id, so a double click sends one email.
 */
export async function sendHubReply(eventId: string, conversationId: string, replyId: string, body: string, photoCount: number): Promise<ReplyResult> {
  const user = await requireUser();
  if (!areIds(eventId, conversationId, replyId) || !Number.isInteger(photoCount) || photoCount < 0 || photoCount > REPLY_MAX_PHOTOS) {
    return { ok: false, message: hubReplyMessage(undefined) };
  }
  const parsed = hubReplySchema.safeParse(body);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? hubReplyMessage(undefined) };
  const problem = await replyProblem(eventId);
  if (problem) return { ok: false, message: problem };
  const settings = emailSettings();
  if (!settings) return { ok: false, message: hubReplyMessage("send_not_configured") };

  const paths = Array.from({ length: photoCount }, (_, i) => replyPhotoPath(user.id, replyId, i + 1));
  const photos = await loadReplyPhotos(paths);
  if (!photos) return { ok: false, message: "The photos couldn't be read. Remove them and add them again." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_hub_reply", {
    target_inquiry_vendor_id: conversationId,
    new_message_id: replyId,
    reply_body: parsed.data,
    photo_sizes: photos.map((p) => Buffer.byteLength(p.contentBase64, "base64")),
  });
  if (error) return { ok: false, message: hubReplyMessage(error.message) };

  const claimed = (data as ClaimedReply[] | null)?.[0];
  if (!claimed) {
    // Already saved by an earlier click. The same text is a success; edited text needs its own reply.
    const { data: saved } = await supabase.from("messages").select("body_text").eq("id", replyId).maybeSingle<{ body_text: string }>();
    revalidatePath(`/app/events/${eventId}/hub`, "layout");
    if (saved?.body_text === parsed.data) return { ok: true };
    return { ok: false, newReply: true, message: "An earlier version of this reply was already sent. Press Send again to send this one too." };
  }

  const sent = await sendClaimedReply(settings, claimed, photos, user.name);
  revalidatePath(`/app/events/${eventId}/hub`, "layout");
  return sent ? { ok: true } : { ok: false, saved: true, message: "Your reply couldn't be sent. It's saved in the conversation: choose Retry to send it again." };
}

/** Try a failed reply again. */
export async function retryHubReply(eventId: string, messageId: string): Promise<{ ok: true } | Failure> {
  const user = await requireUser();
  if (!areIds(eventId, messageId)) return { ok: false, message: hubReplyMessage(undefined) };
  const problem = await replyProblem(eventId);
  if (problem) return { ok: false, message: problem };
  const settings = emailSettings();
  if (!settings) return { ok: false, message: hubReplyMessage("send_not_configured") };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_hub_reply_retry", { target_message_id: messageId });
  const claimed = (data as ClaimedReply[] | null)?.[0];
  if (error || !claimed) return { ok: false, message: hubReplyMessage(error?.message) };

  const photos = await loadReplyPhotos(claimed.photo_paths).catch(() => null);
  const sent = await sendClaimedReply(settings, claimed, photos, user.name);
  revalidatePath(`/app/events/${eventId}/hub`, "layout");
  return sent ? { ok: true } : { ok: false, message: hubReplyMessage(undefined) };
}

/**
 * "Help me write this": AI writes a reply from the conversation and what the
 * user wants to say. It's only put in the box; nothing is sent. Shares the
 * inquiry emails' daily limit, given back if the AI fails.
 */
export async function draftHubReply(eventId: string, conversationId: string, wish: string): Promise<{ ok: true; body: string } | Failure> {
  const user = await requireUser();
  if (!areIds(eventId, conversationId) || typeof wish !== "string") return { ok: false, message: hubReplyMessage("ai_failed") };
  const problem = await replyProblem(eventId);
  if (problem) return { ok: false, message: problem };
  const settings = openAiSettings();
  const thread = settings ? await getConversationThread(eventId, conversationId) : null;
  if (!settings || !thread) return { ok: false, message: hubReplyMessage("ai_failed") };

  const supabase = await createClient();
  const { data: allowed, error } = await supabase.rpc("use_ai_quota", { usage_kind: "inquiry_draft" });
  if (error) return { ok: false, message: hubReplyMessage("ai_failed") };
  if (allowed !== true) return { ok: false, message: hubReplyMessage("ai_limit") };

  const prompt = buildReplyPrompt({ vendorName: thread.vendorName, category: thread.category, senderName: user.name, wish, messages: thread.messages });
  try {
    return { ok: true, body: await generateHubReply(settings, prompt) };
  } catch (e) {
    if (!(e instanceof AiDraftError)) throw e;
    console.error("Hub reply draft failed:", e.message);
    await createAdminClient()?.rpc("refund_ai_quota", { target_user_id: user.id, usage_kind: "inquiry_draft" });
    return { ok: false, message: hubReplyMessage("ai_failed") };
  }
}
