import "server-only";
import { cache } from "react";
import { buildComparison, type ComparisonGroup, type ComparisonNotes } from "@kims-planner/core";
import { getConversationSummaries } from "@/lib/messages";
import { getSavedVendors } from "@/lib/saved-vendors";
import { createClient } from "@/lib/supabase/server";

type NotesRow = ComparisonNotes & { saved_vendor_id: string };

/** The event's vendors to compare, by category (CMP-1). */
export const getComparison = cache(async (eventId: string): Promise<ComparisonGroup[]> => {
  const supabase = await createClient();
  const [{ vendors }, conversations, { data, error }] = await Promise.all([
    getSavedVendors(eventId),
    getConversationSummaries(eventId),
    supabase
      .from("comparison_notes")
      .select("saved_vendor_id, price, availability, services, notes, saved_vendor:saved_vendors!inner(event_id)")
      .eq("saved_vendor.event_id", eventId)
      .returns<NotesRow[]>(),
  ]);
  if (error) throw new Error(`Could not load comparison notes: ${error.message}`);
  const notes = Object.fromEntries(
    (data ?? []).map(({ saved_vendor_id, price, availability, services, notes }) => [saved_vendor_id, { price, availability, services, notes }]),
  );
  return buildComparison({ vendors, conversations, notes });
});
