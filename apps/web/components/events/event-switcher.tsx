"use client";

import { usePathname } from "next/navigation";
import { useRef } from "react";
import { currentEventId } from "@/components/app-shell/nav-items";
import { setActiveEvent } from "@/app/(app)/app/events/actions";

/** Picks which event the app shows (Premium users with more than one event). */
export function EventSwitcher({
  events,
  fallbackEventId,
}: {
  events: { id: string; name: string }[];
  fallbackEventId: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const pathname = usePathname();
  // The event whose page is open, else the one picked last time.
  const current = currentEventId(pathname, { eventIds: events.map((e) => e.id), fallbackEventId }) ?? fallbackEventId;
  return (
    <form ref={formRef} action={setActiveEvent} className="flex flex-wrap items-center gap-2">
      <label htmlFor="event-switcher" className="text-sm font-medium text-plum">
        Event
      </label>
      <select
        id="event-switcher"
        name="eventId"
        key={current}
        defaultValue={current}
        onChange={() => formRef.current?.requestSubmit()}
        className="h-11 max-w-full rounded-md border border-rosy/60 bg-white px-3 text-sm text-plum focus-visible:outline-2 focus-visible:outline-plum"
      >
        {events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      {/* Without JavaScript the change needs a button. */}
      <noscript>
        <button type="submit" className="h-11 rounded-md border border-plum px-3 text-sm text-plum">
          Open
        </button>
      </noscript>
    </form>
  );
}
