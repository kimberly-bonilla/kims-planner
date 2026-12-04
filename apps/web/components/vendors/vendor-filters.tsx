"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { vendorSearchHref, type VendorSearch } from "@kims-planner/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

/**
 * Text search and city filter (VND-1). A plain GET form, so it works without
 * JavaScript; with JavaScript it navigates client-side to a tidy URL (no empty
 * "?q=&city=" values). Filters apply when the person presses Search, never on
 * change, so a screen-reader or keyboard user isn't moved mid-choice (WCAG 3.2.2).
 */
export function VendorFilters({ search, cities }: { search: VendorSearch; cities: string[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Keep a city from an old link selectable even if it has no vendors now.
  const cityOptions = search.city && !cities.includes(search.city) ? [search.city, ...cities] : cities;

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const href = vendorSearchHref(search, {
      q: String(data.get("q") ?? "").trim().replace(/\s+/g, " "),
      city: String(data.get("city") ?? "") || null,
    });
    startTransition(() => router.push(href));
  }

  return (
    <form
      action="/app/vendors"
      method="get"
      role="search"
      aria-label="Vendors"
      onSubmit={onSubmit}
      className="grid gap-3 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm sm:grid-cols-[1fr_14rem_auto] sm:items-end"
    >
      {search.category && <input type="hidden" name="category" value={search.category} />}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="vendor-q">Search</Label>
        <Input
          id="vendor-q"
          name="q"
          type="search"
          defaultValue={search.q}
          key={search.q}
          maxLength={100}
          placeholder="Name or keyword, e.g. buttercream"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="vendor-city">City</Label>
        <Select id="vendor-city" name="city" defaultValue={search.city ?? ""} key={search.city ?? ""}>
          <option value="">All cities</option>
          {cityOptions.map((city) => (
            <option key={city} value={city}>
              {city}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Searching…" : "Search"}
      </Button>
    </form>
  );
}
