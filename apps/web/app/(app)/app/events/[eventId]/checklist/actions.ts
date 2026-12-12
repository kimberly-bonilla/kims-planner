"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { firstFieldErrors, taskSchema, taskToRow } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import type { FormState, SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

export type TaskFormValues = { title: string; dueDate: string };
export type TaskFormState = FormState<TaskFormValues>;

const uuid = z.uuid();
const GENERIC = "Something went wrong saving this task. Please try again.";

function readForm(formData: FormData): TaskFormValues {
  return { title: String(formData.get("title") ?? ""), dueDate: String(formData.get("dueDate") ?? "") };
}

/** Refresh the checklist and the dashboard's checklist card. */
function refresh(eventId: string) {
  revalidatePath(`/app/events/${eventId}`, "layout");
}

export async function addTask(eventId: string, _prev: TaskFormState, formData: FormData): Promise<TaskFormState> {
  await requireUser();
  const values = readForm(formData);
  if (!uuid.safeParse(eventId).success) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = taskSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // RLS (is_event_owner) rejects the insert if this isn't the user's event.
  const { error } = await supabase.from("tasks").insert({ event_id: eventId, ...taskToRow(parsed.data) });
  if (error) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `“${parsed.data.title}” was added.` };
}

export async function updateTask(
  eventId: string,
  taskId: string,
  _prev: TaskFormState,
  formData: FormData,
): Promise<TaskFormState> {
  await requireUser();
  const values = readForm(formData);
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(taskId).success) {
    return { status: "error", message: GENERIC, values };
  }
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = taskSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update(taskToRow(parsed.data))
    .eq("id", taskId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `“${parsed.data.title}” was updated.` };
}

/** Check a task off, or back on (CHK-2). */
export async function toggleTask(eventId: string, taskId: string, done: boolean): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false as const, message: "That task couldn't be updated. Please try again." };
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(taskId).success || typeof done !== "boolean") return failed;
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ done })
    .eq("id", taskId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;

  refresh(eventId);
  return { ok: true };
}

export async function deleteTask(eventId: string, taskId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false as const, message: "That task couldn't be deleted. Please try again." };
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(taskId).success) return failed;
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", taskId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;

  refresh(eventId);
  return { ok: true };
}
