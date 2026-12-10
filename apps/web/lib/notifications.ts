import "server-only";
import { cache } from "react";
import type { NotificationType } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type Notification = {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
};

/** How many of the signed-in user's notifications are unread (the bell's badge). */
export const getUnreadCount = cache(async (): Promise<number> => {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  // The bell is in every page's header: never break a page over its count.
  return error ? 0 : (count ?? 0);
});

/** The signed-in user's latest notifications, newest first. RLS limits them to their own. */
export const getNotifications = cache(async (limit = 50): Promise<Notification[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, type, title, body, link, read_at, created_at")
    .order("created_at", { ascending: false })
    .order("id")
    .limit(limit)
    .returns<Notification[]>();
  if (error) throw new Error(`Could not load notifications: ${error.message}`);
  return data ?? [];
});
