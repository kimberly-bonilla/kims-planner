import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Switch between the directory, the event's saved vendors and its
 * inquiries (Slice 14). All live
 * under the one "Vendors" item in the navigation (the phone tab bar has room
 * for five), so this is how people move between them.
 */
export function VendorTabs({
  current,
  eventId,
  savedCount,
}: {
  current: "directory" | "saved" | "inquiries";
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
        ]
      : []),
  ];
  return (
    <nav aria-label="Vendors" className="flex gap-1 rounded-full border border-rosy/40 bg-white p-1 shadow-sm sm:self-start">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "flex h-11 flex-1 items-center justify-center rounded-full px-3 text-sm sm:px-5 font-medium text-plum tabular-nums lining-nums hover:bg-chablis sm:flex-none",
            tab.key === current && "bg-chablis",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
