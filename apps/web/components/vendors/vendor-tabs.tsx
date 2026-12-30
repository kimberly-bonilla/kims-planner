import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Switch between the directory, the event's saved vendors and its
 * inquiries (Slice 14), messages (Slice 16) and comparison (Slice 19). All
 * live under the one "Vendors" item in the navigation (the phone tab bar has
 * room for five), so this is how people move between them.
 */
export function VendorTabs({
  current,
  eventId,
  savedCount,
}: {
  current: "directory" | "saved" | "inquiries" | "hub" | "compare";
  /** null until the user has created an event (nothing to save to yet). */
  eventId: string | null;
  savedCount: number;
}) {
  const tabs = [
    { key: "directory", label: "Find vendors", href: "/app/vendors" },
    ...(eventId
      ? [
          { key: "saved", label: `My vendors (${savedCount})`, href: `/app/events/${eventId}/vendors` },
          { key: "inquiries", label: "Inquiries", href: `/app/events/${eventId}/inquiries` },
          { key: "hub", label: "Messages", href: `/app/events/${eventId}/hub` },
          { key: "compare", label: "Compare", href: `/app/events/${eventId}/compare` },
        ]
      : []),
  ];
  // Two or three to a row until all five fit in one. The last fills its row.
  return (
    <nav
      aria-label="Vendors"
      className={cn(
        "gap-1 border border-rosy/40 bg-white p-1 shadow-sm",
        tabs.length > 1 ? "grid grid-cols-2 rounded-3xl sm:grid-cols-3 lg:flex lg:self-start lg:rounded-full" : "flex rounded-full sm:self-start",
      )}
    >
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-full px-3 text-sm sm:px-5 font-medium text-plum tabular-nums lining-nums hover:bg-chablis sm:flex-none",
            tab.key === "compare" && "col-span-2",
            tab.key === current && "bg-chablis",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
