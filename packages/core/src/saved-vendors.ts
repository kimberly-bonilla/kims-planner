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

/**
 * Founder decision 5: the fixed vendor → budget category mapping. Confirming
 * a vendor looks for this category (case-insensitive) in the event's budget,
 * and creates it if the user asks.
 */
export const VENDOR_BUDGET_CATEGORY: Record<VendorCategory, string> = {
  bakers: "Cake",
  photographers: "Photography",
  florists: "Flowers",
  makeup_artists: "Beauty",
  hairstylists: "Beauty",
  djs: "Entertainment",
  caterers: "Catering",
  venues: "Venue",
  decorators: "Decor",
  transportation: "Transportation",
};

export function budgetCategoryForVendor(category: VendorCategory): string {
  return VENDOR_BUDGET_CATEGORY[category];
}

/** What confirm_saved_vendor() did with the budget. */
export const CONFIRM_OUTCOMES = ["flagged", "priced", "needs_line", "created"] as const;
export type ConfirmOutcome = (typeof CONFIRM_OUTCOMES)[number];

export function isConfirmOutcome(value: unknown): value is ConfirmOutcome {
  return typeof value === "string" && (CONFIRM_OUTCOMES as readonly string[]).includes(value);
}

/** Announcement after confirming, e.g. "Sweet Layers Bakery is confirmed. Add the price you agreed in your Cake budget." */
export function confirmMessage(vendorName: string, budgetCategory: string, outcome: ConfirmOutcome): string {
  switch (outcome) {
    case "flagged":
    case "created":
      return `${vendorName} is confirmed. Add the price you agreed in your ${budgetCategory} budget.`;
    case "priced":
      return `${vendorName} is confirmed. Its price is already in your budget.`;
    case "needs_line":
      return `${vendorName} is confirmed. Add a ${budgetCategory} budget line to track the price.`;
  }
}
