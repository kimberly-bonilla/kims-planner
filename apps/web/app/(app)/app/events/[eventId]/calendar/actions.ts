"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { appointmentSchema, appointmentToRow, firstFieldErrors } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import type { FormState, SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

export type AppointmentFormValues = {
  title: string;
  kind: string;
  date: string;
  time: string;
  timeZone: string;
  notes: string;
  savedVendorId: string;
};
export type AppointmentFormState = FormState<AppointmentFormValues>;

const uuid = z.uuid();
const GENERIC = "Something went wrong saving this appointment. Please try again.";

function readForm(formData: FormData): AppointmentFormValues {
  const get = (k: keyof AppointmentFormValues) => String(formData.get(k) ?? "");
  return {
    title: get("title"),
    kind: get("kind"),
    date: get("date"),
    time: get("time"),
    timeZone: get("timeZone"),
    notes: get("notes"),
    savedVendorId: get("savedVendorId"),
  };
}

/** Refresh the calendar and the dashboard's Coming up list. */
function refresh(eventId: string) {
  revalidatePath(`/app/events/${eventId}`, "layout");
}

export async function createAppointment(
  eventId: string,
  _prev: AppointmentFormState,
  formData: FormData,
): Promise<AppointmentFormState> {
  await requireUser();
  const values = readForm(formData);
  if (!uuid.safeParse(eventId).success) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = appointmentSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // RLS (is_event_owner) rejects another user's event; the foreign key rejects
  // a vendor saved to a different event.
  const { error } = await supabase.from("appointments").insert({ event_id: eventId, ...appointmentToRow(parsed.data) });
  if (error) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `“${parsed.data.title}” was added to your calendar.` };
}

export async function updateAppointment(
  eventId: string,
  appointmentId: string,
  _prev: AppointmentFormState,
  formData: FormData,
): Promise<AppointmentFormState> {
  await requireUser();
  const values = readForm(formData);
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(appointmentId).success) {
    return { status: "error", message: GENERIC, values };
  }
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = appointmentSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appointments")
    .update(appointmentToRow(parsed.data))
    .eq("id", appointmentId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `“${parsed.data.title}” was updated.` };
}

export async function deleteAppointment(eventId: string, appointmentId: string): Promise<SimpleResult> {
  await requireUser();
  const failed = { ok: false as const, message: "That appointment couldn't be deleted. Please try again." };
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(appointmentId).success) return failed;
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appointments")
    .delete()
    .eq("id", appointmentId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return failed;

  refresh(eventId);
  return { ok: true };
}
