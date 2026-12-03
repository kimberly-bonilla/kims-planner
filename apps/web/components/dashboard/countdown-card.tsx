"use client";

import { useEffect, useState } from "react";
import { countdown, localDateString } from "@kims-planner/core";

/**
 * Days until the event (DSH-1), in the viewer's own time zone.
 *
 * The server doesn't know the viewer's time zone, so it renders with its own
 * (UTC) date and the browser immediately recalculates with the local date.
 * Both renders start from the same `serverToday`, so there's no hydration
 * mismatch; the number only changes for people near midnight UTC.
 */
export function CountdownCard({ eventDate, serverToday }: { eventDate: string; serverToday: string }) {
  const [today, setToday] = useState(serverToday);

  useEffect(() => {
    const update = () => setToday(localDateString(new Date()));
    update();
    // Keep it right if the page stays open past midnight.
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const c = countdown(eventDate, today);

  if (c.state === "today") {
    return (
      <div className="flex flex-col items-center gap-1" data-countdown={c.state}>
        <p className="font-script text-6xl leading-tight text-plum">Today!</p>
        <p className="text-sm text-cloak">It&rsquo;s your big day. Enjoy every moment.</p>
      </div>
    );
  }

  const [number, ...rest] = c.label.split(" ");
  return (
    <div className="flex flex-col items-center gap-1" data-countdown={c.state}>
      {/* One sentence for screen readers ("142 days to go"), styled as a big number. */}
      <p className="flex flex-col items-center text-plum">
        <span className="font-serif text-6xl font-medium leading-none tabular-nums lining-nums md:text-7xl">{number}</span>{" "}
        <span className="mt-1 text-sm font-medium uppercase tracking-[0.25em] text-cloak">{rest.join(" ")}</span>
      </p>
      {c.state === "past" && <p className="text-sm text-cloak">We hope it was wonderful.</p>}
    </div>
  );
}
