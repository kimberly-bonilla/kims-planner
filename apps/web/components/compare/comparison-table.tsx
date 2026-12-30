import Link from "next/link";
import { COMPARISON_FIELDS, type ComparisonGroup } from "@kims-planner/core";
import { LocalDate } from "@/components/messages/local-time";
import { ConfirmVendorButton } from "@/components/vendors/confirm-vendor-button";
import { StatusBadge } from "@/components/vendors/vendor-status";
import type { SavedVendor } from "@/lib/saved-vendors";
import { ComparisonCell } from "./comparison-cell";

/**
 * One column per vendor on wide screens, with the same row lining up across
 * all of them (subgrid), and one card per vendor on phones. The same markup
 * for both, so every field exists once and reads vendor by vendor.
 */
export function ComparisonTable({
  eventId,
  group,
  savedVendors,
  editable,
}: {
  eventId: string;
  group: ComparisonGroup;
  savedVendors: SavedVendor[];
  editable: boolean;
}) {
  const saved = new Map(savedVendors.map((v) => [v.id, v]));
  return (
    // Many vendors scroll sideways here, not the whole page.
    <div className="relative md:overflow-x-auto md:pb-2">
      <ul
        aria-label={`${group.label} to compare`}
        className="flex flex-col gap-4 md:grid md:auto-cols-[minmax(16rem,1fr)] md:grid-flow-col md:grid-rows-[repeat(7,auto)] md:gap-x-4 md:gap-y-0"
      >
        {group.vendors.map((v) => (
          <li
            key={v.savedVendorId}
            data-testid={`compare-${v.savedVendorId}`}
            className="flex min-w-0 flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-4 shadow-sm md:row-span-7 md:grid md:grid-rows-subgrid"
          >
            <div className="flex flex-col items-start gap-2">
              <h2 className="max-w-full break-words font-serif text-2xl text-plum">{v.name}</h2>
              <StatusBadge status={v.status} />
            </div>
            {COMPARISON_FIELDS.map((f) => (
              <ComparisonCell key={f.key} eventId={eventId} savedVendorId={v.savedVendorId} vendorName={v.name} field={f.key} value={v.notes[f.key]} editable={editable} />
            ))}
            <div className="flex flex-col gap-1 text-sm text-plum">
              <p className="font-medium">Messages</p>
              {v.history ? (
                <>
                  <p>
                    {v.history.messageCount} {v.history.messageCount === 1 ? "message" : "messages"}
                    {v.history.lastReplyAt ? (
                      <>
                        {" "}
                        · Last reply <LocalDate iso={v.history.lastReplyAt} />
                      </>
                    ) : (
                      " · No reply yet"
                    )}
                  </p>
                  <Link href={`/app/events/${eventId}/hub/${v.history.conversationId}`} className="inline-flex min-h-11 items-center self-start underline underline-offset-4">
                    Open conversation<span className="sr-only"> with {v.name}</span>
                  </Link>
                </>
              ) : (
                <p>None in the app</p>
              )}
            </div>
            {/* Missing only for a vendor that left the directory, whose details can't be saved. */}
            {saved.has(v.savedVendorId) && <ConfirmVendorButton eventId={eventId} vendor={saved.get(v.savedVendorId)!} priceNote={v.notes.price} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
