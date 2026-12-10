import "server-only";
import { cache } from "react";
import { addDays, toTimeInput, type AppointmentKind } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type Appointment = {
  id: string;
  title: string;
  kind: AppointmentKind;
  starts_on: string;
  /** "14:30", or null for all day. */
  start_time: string | null;
  time_zone: string;
  notes: string | null;
  saved_vendor_id: string | null;
};

type AppointmentRow = Omit<Appointment, "start_time"> & { start_time: string | null };

const COLUMNS = "id, title, kind, starts_on, start_time, time_zone, notes, saved_vendor_id";

function fromRow(row: AppointmentRow): Appointment {
  // Postgres sends "14:30:00"; the app works with "14:30".
  return { ...row, start_time: row.start_time ? toTimeInput(row.start_time) : null };
}

/** An event's appointments between two dates (inclusive), soonest first. RLS limits them to the owner. */
export const getAppointments = cache(async (eventId: string, from: string, to: string): Promise<Appointment[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appointments")
    .select(COLUMNS)
    .eq("event_id", eventId)
    .gte("starts_on", from)
    .lte("starts_on", to)
    .order("starts_on")
    .order("start_time", { nullsFirst: true })
    .returns<AppointmentRow[]>();
  if (error) throw new Error(`Could not load appointments: ${error.message}`);
  return (data ?? []).map(fromRow);
});

/**
 * The next appointments for the dashboard's Coming up list. The server only
 * knows its own (UTC) date, so this starts a day early; the browser then
 * keeps the ones from the viewer's today onwards.
 */
export const getUpcomingAppointments = cache(async (eventId: string, serverToday: string): Promise<Appointment[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appointments")
    .select(COLUMNS)
    .eq("event_id", eventId)
    .gte("starts_on", addDays(serverToday, -1))
    .order("starts_on")
    .order("start_time", { nullsFirst: true })
    .limit(20)
    .returns<AppointmentRow[]>();
  if (error) throw new Error(`Could not load upcoming appointments: ${error.message}`);
  return (data ?? []).map(fromRow);
});
