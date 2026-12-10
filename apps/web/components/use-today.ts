"use client";

import { useEffect, useState } from "react";
import { localDateString } from "@kims-planner/core";

/**
 * Today's date ("YYYY-MM-DD") in the viewer's own time zone.
 *
 * The server only knows its own (UTC) date, so it renders with `serverToday`
 * and the browser switches to the local date straight after loading. Both
 * renders start from the same value, so there's no hydration mismatch. It also
 * stays right if the page is left open past midnight.
 */
export function useToday(serverToday: string): string {
  const [today, setToday] = useState(serverToday);
  useEffect(() => {
    const update = () => setToday(localDateString(new Date()));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}
