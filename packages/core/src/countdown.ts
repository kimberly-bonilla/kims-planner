import { z } from "zod";

/**
 * Event countdown (DSH-1).
 *
 * All maths uses calendar dates ("YYYY-MM-DD"), never instants, so time zones
 * and daylight saving can't shift a day. "Today" must be computed in the
 * viewer's own time zone (localDateString) — at the same moment it can be
 * June 14 in Vancouver and June 15 in Tokyo.
 */

const MS_PER_DAY = 86_400_000;
const isoDate = z.iso.date();

function toUtcMidnight(date: string): number {
  if (!isoDate.safeParse(date).success) throw new Error(`Invalid date: ${date}`);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMidnight(to) - toUtcMidnight(from)) / MS_PER_DAY);
}

export type Countdown =
  | { state: "upcoming"; days: number; label: string }
  | { state: "today"; days: 0; label: string }
  | { state: "past"; days: number; label: string };

const count = new Intl.NumberFormat("en-US");
const plural = (n: number) => `${count.format(n)} ${n === 1 ? "day" : "days"}`;

/** "142 days to go", "1 day to go", "Today!", "3 days ago". */
export function countdown(eventDate: string, today: string): Countdown {
  const days = daysBetween(today, eventDate);
  if (days > 0) return { state: "upcoming", days, label: `${plural(days)} to go` };
  if (days === 0) return { state: "today", days: 0, label: "Today!" };
  return { state: "past", days: -days, label: `${plural(-days)} ago` };
}

/** The calendar date of `instant` in UTC, as "YYYY-MM-DD". */
export function utcDateString(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

/**
 * The calendar date of `instant` in a time zone (default: the runtime's own,
 * i.e. the viewer's when run in the browser), as "YYYY-MM-DD".
 */
export function localDateString(instant: Date, timeZone?: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}
