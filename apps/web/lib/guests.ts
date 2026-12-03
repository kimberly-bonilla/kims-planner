import "server-only";
import { cache } from "react";
import { countRsvps, sortGuestsByName, type RsvpCounts, type RsvpStatus } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type Guest = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  rsvp_status: RsvpStatus;
  notes: string | null;
};

/** An event's guests, sorted by name. RLS returns nothing for events the user doesn't own. */
export const getGuests = cache(async (eventId: string): Promise<Guest[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("guests")
    .select("id, name, email, phone, rsvp_status, notes")
    .eq("event_id", eventId)
    .returns<Guest[]>();
  if (error) throw new Error(`Could not load guests: ${error.message}`);
  // Sort in JS so accents and case sort naturally ("Émile" next to "Emma").
  return sortGuestsByName(data ?? []);
});

/** Just the RSVP totals, for the dashboard (only fetches the status column). */
export const getRsvpCounts = cache(async (eventId: string): Promise<RsvpCounts> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("guests")
    .select("rsvp_status")
    .eq("event_id", eventId)
    .returns<{ rsvp_status: RsvpStatus }[]>();
  if (error) throw new Error(`Could not load RSVP counts: ${error.message}`);
  return countRsvps(data ?? []);
});
