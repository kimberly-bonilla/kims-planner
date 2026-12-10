"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isSafeAppLink } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import type { SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

const uuid = z.uuid();
const FAILED = "That couldn't be updated. Please try again.";

/** The bell is in every page's header, so refresh the whole signed-in app. */
function refresh() {
  revalidatePath("/app", "layout");
}

export async function markNotificationRead(notificationId: string): Promise<SimpleResult> {
  await requireUser();
  if (!uuid.safeParse(notificationId).success) return { ok: false, message: FAILED };

  const supabase = await createClient();
  // RLS limits this to the user's own notifications; only read_at is writable.
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, message: FAILED };

  refresh();
  return { ok: true };
}

export async function markAllRead(): Promise<SimpleResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) return { ok: false, message: FAILED };

  refresh();
  return { ok: true, message: "All notifications marked as read." };
}

/**
 * Opening a notification: mark it read, then go to its page. A plain form
 * post, so it works before JavaScript loads. The link comes from the database
 * row, never the form, and is followed only if it's a page inside the app.
 */
export async function openNotification(notificationId: string): Promise<void> {
  await requireUser();
  if (!uuid.safeParse(notificationId).success) redirect("/app/notifications");

  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("link").eq("id", notificationId).maybeSingle<{ link: string | null }>();
  // Keep the first time it was read.
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", notificationId).is("read_at", null);

  refresh();
  redirect(isSafeAppLink(data?.link) ? data.link : "/app/notifications");
}

export async function deleteNotification(notificationId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false as const, message: "That notification couldn't be deleted. Please try again." };
  if (!uuid.safeParse(notificationId).success) return failed;

  const supabase = await createClient();
  // RLS limits deletes to the user's own notifications.
  const { data, error } = await supabase.from("notifications").delete().eq("id", notificationId).select("id").maybeSingle();
  if (error || !data) return failed;

  refresh();
  return { ok: true, message: "Notification deleted." };
}

/** Deletes every notification the user has already read. Unread ones are kept. */
export async function deleteReadNotifications(): Promise<SimpleResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("notifications").delete().not("read_at", "is", null);
  if (error) return { ok: false, message: "Your read notifications couldn't be deleted. Please try again." };

  refresh();
  return { ok: true, message: "Read notifications deleted." };
}
