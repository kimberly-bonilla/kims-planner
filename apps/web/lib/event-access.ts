import "server-only";
import { cache } from "react";
import { z } from "zod";
import { canEditEvent, keptEventChangeAvailableOn } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { createClient } from "@/lib/supabase/server";

export { READ_ONLY_EVENT_MESSAGE } from "@kims-planner/core";

/**
 * The event the signed-in user can edit without Premium (Slice 13b): their
 * choice, else their soonest upcoming event, else their first. Once Premium
 * has ended the database fixes an automatic default so it can't move.
 * undefined if it couldn't be loaded.
 */
const getKeptEventId = cache(async (): Promise<string | null | undefined> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_kept_event");
  if (error) return undefined;
  return (data as string | null) ?? null;
});

export type EventAccess = {
  /** Whether the signed-in user can change this event. */
  editable: boolean;
  premium: boolean;
  keptEventId: string | null;
  /** When they can choose a different kept event, or null if they can now. */
  changeAvailableOn: Date | null;
};

/**
 * What the signed-in user may do with one of their events. This decides what
 * to show; the database (public.is_event_editable) enforces the same rule on
 * every write. If the kept event can't be loaded, nothing is shown as
 * read-only: the database still refuses what isn't allowed.
 */
export const getEventAccess = cache(async (eventId: string): Promise<EventAccess> => {
  const [user, premium, kept] = await Promise.all([requireUser(), getIsPremium(), getKeptEventId()]);
  const keptEventId = kept ?? null;
  return {
    editable: kept === undefined || canEditEvent(eventId, { premium, keptEventId }),
    premium,
    keptEventId,
    changeAvailableOn: keptEventChangeAvailableOn(user.keptEventChosenAt, new Date()),
  };
});

/**
 * For server actions: true when the event is read-only for the signed-in
 * user, so the action can say why instead of a generic error. Asks the
 * database (the same check as the write policies). An invalid id or a failed
 * check returns false and leaves the action's own checks and RLS to decide.
 */
export async function isEventReadOnly(eventId: string): Promise<boolean> {
  if (!z.uuid().safeParse(eventId).success) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_event_editable", { target_event_id: eventId });
  if (error) return false;
  if (data === true) return false;
  // Not editable: read-only only if it's the user's own event (otherwise it's
  // someone else's or missing, and the action's normal error applies).
  const { data: own } = await supabase.from("events").select("id").eq("id", eventId).maybeSingle();
  return own !== null;
}
