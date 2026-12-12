"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  EVENT_LIMIT_MESSAGE,
  canCreateEvent,
  eventLimitFor,
  eventSchema,
  eventToRow,
  firstFieldErrors,
  isSafeAppLink,
  type FieldErrors,
} from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { getIsPremium } from "@/lib/billing/premium";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import { createClient } from "@/lib/supabase/server";
import { addStarterTasks } from "@/lib/tasks";

export type EventFormValues = {
  name: string;
  type: string;
  customType: string;
  eventDate: string;
  city: string;
  venue: string;
  currency: string;
};

export type EventFormState = {
  status: "idle" | "error" | "saved";
  message?: string;
  fieldErrors?: FieldErrors<EventFormValues>;
  values?: EventFormValues;
};

function readForm(formData: FormData): EventFormValues {
  const get = (k: keyof EventFormValues) => String(formData.get(k) ?? "");
  return {
    name: get("name"),
    type: get("type"),
    customType: get("customType"),
    eventDate: get("eventDate"),
    city: get("city"),
    venue: get("venue"),
    currency: get("currency"),
  };
}

const GENERIC_ERROR = "Something went wrong saving your event. Please try again.";

export async function createEvent(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const user = await requireUser();
  const values = readForm(formData);

  const parsed = eventSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();

  // Friendly early check. The database trigger enforces the same limit for real.
  const { count } = await supabase.from("events").select("id", { count: "exact", head: true });
  if (!canCreateEvent(count ?? 0, eventLimitFor(await getIsPremium()))) return { status: "error", message: EVENT_LIMIT_MESSAGE, values };

  const { data, error } = await supabase.from("events").insert(eventToRow(parsed.data)).select("id").single();

  if (error) {
    const limitHit = error.message.includes("event_limit_reached");
    return { status: "error", message: limitHit ? EVENT_LIMIT_MESSAGE : GENERIC_ERROR, values };
  }

  // Every new event starts with the starter checklist (CHK-1). If this fails,
  // the checklist page adds it on first visit instead.
  await addStarterTasks(data.id, parsed.data.eventDate);

  // The new event becomes the one the app opens.
  await supabase.from("profiles").update({ active_event_id: data.id }).eq("id", user.id);

  revalidatePath("/app", "layout");
  redirect(`/app/events/${data.id}`);
}

export async function updateEvent(
  eventId: string,
  _prev: EventFormState,
  formData: FormData,
): Promise<EventFormState> {
  await requireUser();
  const values = readForm(formData);

  if (!z.uuid().safeParse(eventId).success) return { status: "error", message: GENERIC_ERROR, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = eventSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // RLS limits this to the owner's own event; no row back means not theirs or gone.
  const { data, error } = await supabase
    .from("events")
    .update(eventToRow(parsed.data))
    .eq("id", eventId)
    .select("id")
    .maybeSingle();

  if (error || !data) return { status: "error", message: GENERIC_ERROR, values };

  revalidatePath("/app", "layout");
  const saved = parsed.data;
  return {
    status: "saved",
    message: "Your changes are saved.",
    values: {
      name: saved.name,
      type: saved.type,
      customType: saved.customType ?? "",
      eventDate: saved.eventDate,
      city: saved.city ?? "",
      venue: saved.venue ?? "",
      currency: saved.currency,
    },
  };
}

/** Event switcher: open another of the user's events and remember it. */
export async function setActiveEvent(formData: FormData) {
  const user = await requireUser();
  const eventId = String(formData.get("eventId") ?? "");
  if (!z.uuid().safeParse(eventId).success) redirect("/app");

  const supabase = await createClient();
  // A database trigger refuses an event that isn't this user's.
  const { error } = await supabase.from("profiles").update({ active_event_id: eventId }).eq("id", user.id);
  if (error) redirect("/app");

  revalidatePath("/app", "layout");
  redirect(`/app/events/${eventId}`);
}

/**
 * Keep editing this event without Premium (Slice 13b); the user's other
 * events become read-only. The database allows a different choice once every
 * 30 days and refuses someone else's event. Returns to an in-app page.
 */
export async function chooseKeptEvent(formData: FormData) {
  await requireUser();
  const eventId = String(formData.get("eventId") ?? "");
  const back = String(formData.get("returnTo") ?? "");
  const returnTo = isSafeAppLink(back) ? back : "/app";
  if (!z.uuid().safeParse(eventId).success) redirect(returnTo);

  const supabase = await createClient();
  await supabase.rpc("choose_kept_event", { target_event_id: eventId });

  revalidatePath("/app", "layout");
  redirect(returnTo);
}
