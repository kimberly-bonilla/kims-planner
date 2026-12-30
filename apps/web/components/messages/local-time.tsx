"use client";

import { useEffect, useState } from "react";

const DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
const DATE_TIME: Intl.DateTimeFormatOptions = { ...DATE, hour: "numeric", minute: "2-digit" };

const format = (iso: string, options: Intl.DateTimeFormatOptions, timeZone?: string) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(iso));

/** In the reader's own time zone (UTC until the page is interactive). */
function Local({ iso, options }: { iso: string; options: Intl.DateTimeFormatOptions }) {
  const [text, setText] = useState(() => format(iso, options, "UTC"));
  useEffect(() => setText(format(iso, options)), [iso, options]);
  return <time dateTime={iso}>{text}</time>;
}

/** "Jun 3, 2:15 PM" */
export const LocalTime = ({ iso }: { iso: string }) => <Local iso={iso} options={DATE_TIME} />;

/** "Jun 3" */
export const LocalDate = ({ iso }: { iso: string }) => <Local iso={iso} options={DATE} />;
