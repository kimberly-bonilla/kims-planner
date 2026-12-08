import type { Metadata } from "next";
import { parseVendorSearch, vendorSearchHref } from "@kims-planner/core";
import { VendorProfileView } from "@/components/vendors/vendor-profile";
import { isAdmin } from "@/lib/auth";
import { getMyEvents } from "@/lib/events";
import { getSavedVendorStatuses } from "@/lib/saved-vendors";
import { getVendorOr404 } from "@/lib/vendors";

type Props = {
  params: Promise<{ vendorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const vendor = await getVendorOr404((await params).vendorId);
  return { title: vendor.business_name };
}

/** Vendor profile (VND-2). Another vendor id, or an unpublished one, is a 404. */
export default async function VendorProfilePage({ params, searchParams }: Props) {
  const vendor = await getVendorOr404((await params).vendorId);
  // "Back to vendors" returns to the search the person came from. The value is
  // re-parsed and rebuilt, so it can only ever point at the directory.
  const from = (await searchParams).from;
  const backHref = vendorSearchHref(parseVendorSearch(Object.fromEntries(new URLSearchParams(typeof from === "string" ? from : ""))));

  const [admin, events] = await Promise.all([isAdmin(), getMyEvents()]);
  // Free users have one event; Premium's event switcher (Slice 13) will pick the current one.
  const eventId = events[0]?.id ?? null;
  const status = eventId ? ((await getSavedVendorStatuses(eventId))[vendor.id] ?? null) : null;

  return <VendorProfileView vendor={vendor} backHref={backHref} isAdmin={admin} eventId={eventId} status={status} />;
}
