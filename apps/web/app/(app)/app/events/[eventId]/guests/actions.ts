"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  RSVP_STATUSES,
  firstFieldErrors,
  guestSchema,
  guestToRow,
  type FieldErrors,
  type RsvpStatus,
} from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import { createClient } from "@/lib/supabase/server";

export type GuestFormValues = { name: string; email: string; phone: string; rsvpStatus: string; notes: string };

export type GuestFormState = {
  status: "idle" | "error" | "saved";
  message?: string;
  fieldErrors?: FieldErrors<GuestFormValues>;
  values?: GuestFormValues;
};

export type SimpleResult = { ok: true } | { ok: false; message: string };

const uuid = z.uuid();
const GENERIC = "Something went wrong saving this guest. Please try again.";

function readForm(formData: FormData): GuestFormValues {
  const get = (k: keyof GuestFormValues) => String(formData.get(k) ?? "");
  return { name: get("name"), email: get("email"), phone: get("phone"), rsvpStatus: get("rsvpStatus"), notes: get("notes") };
}

/**
 * Refresh the guest list and the dashboard's RSVP card, and the whole signed-in
 * app when an RSVP changed: the database adds a notification (Slice 12), so
 * the bell in the top bar needs its new count.
 */
function refresh(eventId: string, rsvpMayHaveChanged = false) {
  revalidatePath(rsvpMayHaveChanged ? "/app" : `/app/events/${eventId}`, "layout");
}

export async function addGuest(eventId: string, _prev: GuestFormState, formData: FormData): Promise<GuestFormState> {
  await requireUser();
  const values = readForm(formData);
  if (!uuid.safeParse(eventId).success) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = guestSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // RLS (is_event_owner) rejects the insert if this isn't the user's event.
  const { error } = await supabase.from("guests").insert({ event_id: eventId, ...guestToRow(parsed.data) });
  if (error) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `${parsed.data.name} was added.` };
}

export async function updateGuest(
  eventId: string,
  guestId: string,
  _prev: GuestFormState,
  formData: FormData,
): Promise<GuestFormState> {
  await requireUser();
  const values = readForm(formData);
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(guestId).success) {
    return { status: "error", message: GENERIC, values };
  }
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = guestSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("guests")
    .update(guestToRow(parsed.data))
    .eq("id", guestId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh(eventId, true);
  return { status: "saved", message: `${parsed.data.name} was updated.` };
}

export async function setRsvpStatus(eventId: string, guestId: string, status: RsvpStatus): Promise<SimpleResult> {
  await requireUser();
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(guestId).success || !RSVP_STATUSES.includes(status)) {
    return { ok: false, message: "That RSVP couldn't be saved. Please try again." };
  }
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("guests")
    .update({ rsvp_status: status })
    .eq("id", guestId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, message: "That RSVP couldn't be saved. Please try again." };

  refresh(eventId, true);
  return { ok: true };
}

export async function deleteGuest(eventId: string, guestId: string): Promise<SimpleResult> {
  await requireUser();
  if (!uuid.safeParse(eventId).success || !uuid.safeParse(guestId).success) {
    return { ok: false, message: "That guest couldn't be deleted. Please try again." };
  }
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("guests")
    .delete()
    .eq("id", guestId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, message: "That guest couldn't be deleted. Please try again." };

  refresh(eventId);
  return { ok: true };
}
