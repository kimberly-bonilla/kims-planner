"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import {
  VENDOR_STATUSES,
  hubHref,
  parseHubFilters,
  vendorCategoryLabel,
  vendorStatusLabel,
  type HubFilters as Filters,
  type VendorCategory,
} from "@kims-planner/core";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

/**
 * Filter conversations by category and vendor status. A plain GET form, so it
 * works without JavaScript. Applies on the button, never on change, so nobody
 * is moved mid-choice (WCAG 3.2.2), like the vendor directory.
 */
export function HubFilters({ eventId, filters, categories }: { eventId: string; filters: Filters; categories: VendorCategory[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Keep a category from an old link selectable even with no conversations.
  const options = filters.category && !categories.includes(filters.category) ? [filters.category, ...categories] : categories;

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = parseHubFilters({ category: String(data.get("category") ?? ""), status: String(data.get("status") ?? "") });
    startTransition(() => router.push(hubHref(eventId, next)));
  }

  return (
    <form
      action={`/app/events/${eventId}/hub`}
      method="get"
      aria-label="Filter conversations"
      onSubmit={onSubmit}
      className="grid grid-cols-2 gap-3 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm"
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor="hub-category">Category</Label>
        <Select id="hub-category" name="category" defaultValue={filters.category ?? ""} key={`c-${filters.category}`}>
          <option value="">All</option>
          {options.map((category) => (
            <option key={category} value={category}>
              {vendorCategoryLabel(category)}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor="hub-status">Vendor status</Label>
        <Select id="hub-status" name="status" defaultValue={filters.status ?? ""} key={`s-${filters.status}`}>
          <option value="">All</option>
          {VENDOR_STATUSES.map((status) => (
            <option key={status} value={status}>
              {vendorStatusLabel(status)}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" variant="outline" disabled={pending} className="col-span-2">
        {pending ? "Filtering…" : "Apply filters"}
      </Button>
    </form>
  );
}
