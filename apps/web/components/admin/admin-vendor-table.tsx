"use client";

import Link from "next/link";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { vendorCategoryLabel } from "@kims-planner/core";
import { setVendorPublished } from "@/app/(app)/app/admin/vendors/actions";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { AdminVendorListItem } from "@/lib/admin-vendors";
import { cn } from "@/lib/utils";

type StatusFilter = "all" | "published" | "hidden";

/** Lower-case and strip accents, so "montreal" finds "Montréal". */
const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** All vendors for admins: search, status filter, and one-click publish/hide (VND-4). */
export function AdminVendorTable({ vendors }: { vendors: AdminVendorListItem[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // The toggle shows instantly; the server confirms it (and it rolls back on failure).
  const [optimistic, applyPublished] = useOptimistic(vendors, (state, change: { id: string; published: boolean }) =>
    state.map((v) => (v.id === change.id ? { ...v, is_published: change.published } : v)),
  );

  const counts = useMemo(() => {
    const published = optimistic.filter((v) => v.is_published).length;
    return { total: optimistic.length, published, hidden: optimistic.length - published };
  }, [optimistic]);

  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return optimistic.filter(
      (v) =>
        (status === "all" || (status === "published") === v.is_published) &&
        (!q || normalize(`${v.business_name} ${v.city} ${vendorCategoryLabel(v.category)}`).includes(q)),
    );
  }, [optimistic, query, status]);

  const toggle = (vendor: AdminVendorListItem) => {
    const published = !vendor.is_published;
    setError(null);
    startTransition(async () => {
      applyPublished({ id: vendor.id, published });
      const result = await setVendorPublished(vendor.id, published);
      if (result.ok) setAnnouncement(result.message ?? "Saved.");
      else setError(result.message);
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-plum tabular-nums lining-nums" data-testid="admin-vendor-counts">
        {counts.total} {counts.total === 1 ? "vendor" : "vendors"} · {counts.published} published · {counts.hidden} hidden
      </p>

      <div className="grid gap-3 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm sm:grid-cols-[1fr_12rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-vendor-search">Search</Label>
          <Input
            id="admin-vendor-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, city or category"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="admin-vendor-status">Status</Label>
          <Select id="admin-vendor-status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="all">All</option>
            <option value="published">Published</option>
            <option value="hidden">Hidden</option>
          </Select>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {error && <FormMessage tone="error">{error}</FormMessage>}

      {visible.length === 0 ? (
        <p className="rounded-lg border border-rosy/40 bg-white p-6 text-plum shadow-sm">
          {optimistic.length === 0 ? "No vendors yet. Add the first one." : "No vendors match."}
        </p>
      ) : (
        // relative: keeps screen-reader-only text inside the scroll area (Slice 4 bug).
        <div className="relative overflow-x-auto rounded-lg border border-rosy/40 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Vendors</caption>
            <thead className="border-b border-rosy/40 text-xs uppercase tracking-wider text-cloak">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Business
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">
                  Category
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                  City
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((v) => (
                <tr key={v.id} className="border-b border-rosy/20 last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/app/admin/vendors/${v.id}`}
                      className="font-medium text-plum underline-offset-4 hover:underline"
                    >
                      {v.business_name}
                    </Link>
                    {/* Category and city under the name on phones. */}
                    <span className="block text-xs text-cloak md:hidden">
                      {vendorCategoryLabel(v.category, "singular")}
                      <span className="sm:hidden"> · {v.city}</span>
                    </span>
                  </td>
                  <td className="hidden px-4 py-3 text-cloak md:table-cell">{vendorCategoryLabel(v.category, "singular")}</td>
                  <td className="hidden px-4 py-3 text-cloak sm:table-cell">{v.city}</td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium text-plum",
                        v.is_published ? "bg-sage/30" : "bg-chablis",
                      )}
                    >
                      <span aria-hidden="true" className={cn("size-2 rounded-full", v.is_published ? "bg-sage" : "bg-rosy")} />
                      {v.is_published ? "Published" : "Hidden"}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <Button type="button" variant="ghost" size="sm" className="h-11" onClick={() => toggle(v)}>
                      {v.is_published ? "Hide" : "Publish"}
                      <span className="sr-only"> {v.business_name}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
