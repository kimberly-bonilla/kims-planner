import "server-only";
import { cache } from "react";
import { buildStarterTasks, countTasks, sortTasks, type TaskCounts } from "@kims-planner/core";
import { getEventOr404, type EventRow } from "@/lib/events";
import { createClient } from "@/lib/supabase/server";

export type Task = {
  id: string;
  title: string;
  due_date: string | null;
  done: boolean;
  source: "starter" | "custom";
  sort_order: number;
  created_at: string;
};

/**
 * Adds the starter checklist to an event (CHK-1) if it hasn't had it yet.
 * New events get it in createEvent; events from before Slice 10 get it here,
 * the first time their checklist or dashboard loads. The database function
 * only ever adds it once, even if two pages load at the same moment.
 */
export async function addStarterTasks(eventId: string, eventDate: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("seed_starter_tasks", {
    target_event_id: eventId,
    starter_tasks: buildStarterTasks(eventDate),
  });
  // Not fatal: the next page load tries again.
  if (error) console.error(`Could not add the starter checklist: ${error.message}`);
}

/** Once per request, however many components ask. */
const ensureStarterTasks = cache(async (event: Pick<EventRow, "id" | "event_date" | "checklist_seeded_at">) => {
  if (event.checklist_seeded_at === null) await addStarterTasks(event.id, event.event_date);
});

/** An event's tasks in checklist order. RLS returns nothing for events the user doesn't own. */
export const getTasks = cache(async (eventId: string): Promise<Task[]> => {
  await ensureStarterTasks(await getEventOr404(eventId));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, due_date, done, source, sort_order, created_at")
    .eq("event_id", eventId)
    .returns<Task[]>();
  if (error) throw new Error(`Could not load tasks: ${error.message}`);
  return sortTasks(data ?? []);
});

/** Just the progress numbers, for the dashboard (only fetches the done column). */
export const getTaskCounts = cache(async (eventId: string): Promise<TaskCounts> => {
  await ensureStarterTasks(await getEventOr404(eventId));
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select("done")
    .eq("event_id", eventId)
    .returns<{ done: boolean }[]>();
  if (error) throw new Error(`Could not load checklist progress: ${error.message}`);
  return countTasks(data ?? []);
});
