"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import type { SimpleResult } from "@/lib/form-state";
import { removeMessageFiles } from "@/lib/message-files";
import { createClient } from "@/lib/supabase/server";

const input = z.object({ conversationId: z.uuid(), upTo: z.iso.datetime({ offset: true }) });

/**
 * Marks a conversation, and its reply notifications, read up to the newest
 * message the user was shown. The database checks that it's theirs.
 */
export async function markConversationRead(conversationId: string, upTo: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That couldn't be marked as read. Please try again." } as const;
  const parsed = input.safeParse({ conversationId, upTo });
  if (!parsed.success) return failed;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_conversation_read", {
    target_inquiry_vendor_id: parsed.data.conversationId,
    up_to: parsed.data.upTo,
  });
  if (error) console.error("Marking a conversation read failed:", error.message);
  if (error || data !== true) return failed;

  // The bell is in every page's header, so refresh the whole signed-in app.
  revalidatePath("/app", "layout");
  return { ok: true };
}

/**
 * Deletes one vendor's conversation and its files, then goes back to the
 * list. The vendor can still reply, which starts the conversation again.
 */
export async function deleteConversation(eventId: string, conversationId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false, message: "That conversation couldn't be deleted. Please try again." } as const;
  if (!z.uuid().safeParse(eventId).success || !z.uuid().safeParse(conversationId).success) return failed;

  const supabase = await createClient();
  // The database checks that it's theirs, with Premium, and returns its files.
  const { data, error } = await supabase.rpc("delete_conversation", { target_inquiry_vendor_id: conversationId });
  if (error) return failed;
  await removeMessageFiles(data);

  revalidatePath("/app", "layout");
  redirect(`/app/events/${eventId}/hub`);
}
