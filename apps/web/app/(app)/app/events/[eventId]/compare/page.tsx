import type { Metadata } from "next";
import { pickComparisonGroup } from "@kims-planner/core";
import { ComparePageView } from "@/components/compare/compare-page-view";
import { getComparison } from "@/lib/comparison";
import { getEventAccess } from "@/lib/event-access";
import { getEventOr404 } from "@/lib/events";
import { getSavedVendors } from "@/lib/saved-vendors";

export const metadata: Metadata = { title: "Compare vendors" };

type Props = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Vendors who replied, side by side in one category (CMP-1). */
export default async function ComparePage({ params, searchParams }: Props) {
  const event = await getEventOr404((await params).eventId);
  const [{ category }, access, groups, { vendors }] = await Promise.all([
    searchParams,
    getEventAccess(event.id),
    getComparison(event.id),
    getSavedVendors(event.id),
  ]);

  return (
    <ComparePageView
      eventId={event.id}
      groups={groups}
      group={pickComparisonGroup(groups, category)}
      premium={access.premium}
      savedCount={vendors.length}
    />
  );
}
