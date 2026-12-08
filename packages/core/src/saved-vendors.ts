import type { PaletteName } from "./theme";
import { VENDOR_CATEGORIES, type VendorCategory } from "./vendors";

/**
 * VST-1: a saved vendor's progress, in order. Free users change it by hand;
 * Premium outreach will set Contacted and Replied automatically later.
 */
export const VENDOR_STATUSES = ["saved", "contacted", "replied", "confirmed"] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];

const LABELS: Record<VendorStatus, string> = {
  saved: "Saved",
  contacted: "Contacted",
  replied: "Replied",
  confirmed: "Confirmed",
};

export function vendorStatusLabel(status: VendorStatus): string {
  return LABELS[status];
}

export function isVendorStatus(value: unknown): value is VendorStatus {
  return typeof value === "string" && (VENDOR_STATUSES as readonly string[]).includes(value);
}

/**
 * Badge fill for each status. Text is always Plum Wine, and every fill keeps
 * it at 4.5:1 or better (tested). Confirmed adds a sage border and a tick in
 * the app, so colour is never the only signal.
 */
export const VENDOR_STATUS_FILL: Record<VendorStatus, PaletteName> = {
  saved: "ivory",
  contacted: "chablis",
  replied: "china",
  confirmed: "white",
};

export type VendorStatusCounts = Record<VendorStatus, number> & { total: number };

export function countVendorStatuses(items: readonly { status: VendorStatus }[]): VendorStatusCounts {
  const counts: VendorStatusCounts = { total: items.length, saved: 0, contacted: 0, replied: 0, confirmed: 0 };
  for (const item of items) counts[item.status] += 1;
  return counts;
}

export type SavedVendorGroup<T> = { category: VendorCategory; label: string; vendors: T[] };

const collator = new Intl.Collator("en", { sensitivity: "base" });

/**
 * "My vendors" grouped by category, in directory order, skipping empty
 * categories. Vendors in a group are sorted by name.
 */
export function groupSavedVendors<T extends { category: VendorCategory; business_name: string }>(
  items: readonly T[],
): SavedVendorGroup<T>[] {
  return VENDOR_CATEGORIES.map(({ value, label }) => ({
    category: value,
    label,
    vendors: items.filter((v) => v.category === value).sort((a, b) => collator.compare(a.business_name, b.business_name)),
  })).filter((group) => group.vendors.length > 0);
}

/** Dashboard line: "2 confirmed · 1 replied · 3 saved" (only non-zero statuses, furthest along first). */
export function vendorStatusSummary(counts: VendorStatusCounts): string {
  const parts = [...VENDOR_STATUSES]
    .reverse()
    .filter((s) => counts[s] > 0)
    .map((s) => `${counts[s]} ${LABELS[s].toLowerCase()}`);
  return parts.join(" · ");
}
