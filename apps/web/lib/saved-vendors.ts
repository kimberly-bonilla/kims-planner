import "server-only";
import { cache } from "react";
import { countVendorStatuses, type VendorCategory, type VendorStatus, type VendorStatusCounts } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type SavedVendor = {
  id: string;
  status: VendorStatus;
  vendor_id: string;
  business_name: string;
  category: VendorCategory;
  city: string;
};

type SavedVendorRow = {
  id: string;
  status: VendorStatus;
  vendor_id: string;
  // null when the vendor has since been hidden from the directory (RLS).
  vendor: { business_name: string; category: VendorCategory; city: string } | null;
};

/**
 * An event's saved vendors (VND-3), plus how many are no longer listed in
 * the directory (hidden by an admin, so their details can't be shown).
 */
export const getSavedVendors = cache(
  async (eventId: string): Promise<{ vendors: SavedVendor[]; unlistedCount: number }> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("saved_vendors")
      .select("id, status, vendor_id, vendor:vendors(business_name, category, city)")
      .eq("event_id", eventId)
      .returns<SavedVendorRow[]>();
    if (error) throw new Error(`Could not load saved vendors: ${error.message}`);
    const rows = data ?? [];
    const vendors = rows.flatMap(({ vendor, ...saved }) => (vendor ? [{ ...saved, ...vendor }] : []));
    return { vendors, unlistedCount: rows.length - vendors.length };
  },
);

/** vendor id → status, for the hearts in the directory and on profiles. */
export const getSavedVendorStatuses = cache(async (eventId: string): Promise<Record<string, VendorStatus>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_vendors")
    .select("vendor_id, status")
    .eq("event_id", eventId)
    .returns<{ vendor_id: string; status: VendorStatus }[]>();
  if (error) throw new Error(`Could not load saved vendors: ${error.message}`);
  return Object.fromEntries((data ?? []).map((row) => [row.vendor_id, row.status]));
});

/** Status totals for the dashboard card. */
export async function getSavedVendorCounts(eventId: string): Promise<VendorStatusCounts> {
  const statuses = await getSavedVendorStatuses(eventId);
  return countVendorStatuses(Object.values(statuses).map((status) => ({ status })));
}
