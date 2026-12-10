import { z } from "zod";
import { addDays, addMonths } from "./checklist";

/**
 * Calendar (CAL-1 to CAL-3) and the dashboard's Coming up list (DSH-4).
 *
 * Like task due dates, appointments live on calendar dates ("YYYY-MM-DD")
 * with an optional wall-clock time ("14:30"), so every viewer sees them on
 * the same day. All maths here is done in UTC on those dates, which keeps
 * daylight saving changes from moving anything.
 */

// ---------------------------------------------------------------------------
// Appointment kinds
// ---------------------------------------------------------------------------

export const APPOINTMENT_KINDS = [
  "appointment",
  "vendor_consultation",
  "dress_fitting",
  "hair_appointment",
  "deadline",
] as const;
export type AppointmentKind = (typeof APPOINTMENT_KINDS)[number];

const KIND_LABELS: Record<AppointmentKind, string> = {
  appointment: "Appointment",
  vendor_consultation: "Vendor consultation",
  dress_fitting: "Dress fitting",
  hair_appointment: "Hair appointment",
  deadline: "Deadline",
};

export function appointmentKindLabel(kind: AppointmentKind): string {
  return KIND_LABELS[kind];
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const isoDate = z.iso.date();

function parts(date: string): [number, number, number] {
  return date.split("-").map(Number) as [number, number, number];
}

function utc(date: string): Date {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d));
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(date: string): number {
  return utc(date).getUTCDay();
}

/** The Sunday on or before `date` (weeks start on Sunday, as in Canada and the US). */
export function startOfWeek(date: string): string {
  return addDays(date, -dayOfWeek(date));
}

/** The seven dates of the week containing `date`, Sunday first. */
export function buildWeek(date: string): string[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export type GridDay = { date: string; inMonth: boolean };

/**
 * The weeks to draw for a month (`month` is 1 to 12): Sunday-first rows of
 * seven days, starting with the week of the 1st and ending with the week of
 * the last day. Days from the neighbouring months fill the gaps (inMonth false).
 * That's 4 to 6 rows depending on where the month falls.
 */
export function buildMonthGrid(year: number, month: number): GridDay[][] {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Invalid month: ${year}-${month}`);
  }
  const first = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
  const last = addDays(addMonths(first, 1), -1);
  const weeks: GridDay[][] = [];
  for (let start = startOfWeek(first); start <= last; start = addDays(start, 7)) {
    weeks.push(
      buildWeek(start).map((date) => ({ date, inMonth: date.slice(0, 7) === first.slice(0, 7) })),
    );
  }
  return weeks;
}

// ---------------------------------------------------------------------------
// URL state: ?view=month|week&date=YYYY-MM-DD
// ---------------------------------------------------------------------------

export const CALENDAR_VIEWS = ["month", "week"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export function parseCalendarView(value: unknown): CalendarView {
  return value === "week" ? "week" : "month";
}

/** A valid date from the URL, or `fallback` (normally today). */
export function parseCalendarDate(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !isoDate.safeParse(value).success) return fallback;
  return value >= "2000-01-01" && value <= "2100-12-31" ? value : fallback;
}

/** Next/previous month or week. Months keep the day where they can (Jan 31 → Feb 28). */
export function shiftCalendarDate(date: string, view: CalendarView, step: 1 | -1): string {
  return view === "month" ? addMonths(date, step) : addDays(date, 7 * step);
}

/** First and last date shown: the whole month grid, or the week. */
export function calendarRange(view: CalendarView, date: string): { from: string; to: string } {
  if (view === "week") {
    const week = buildWeek(date);
    return { from: week[0]!, to: week[6]! };
  }
  const [y, m] = parts(date);
  const weeks = buildMonthGrid(y, m);
  return { from: weeks[0]![0]!.date, to: weeks[weeks.length - 1]![6]!.date };
}

// ---------------------------------------------------------------------------
// Putting tasks and appointments on days
// ---------------------------------------------------------------------------

export type AppointmentLike = { id: string; starts_on: string; start_time: string | null };
export type DatedTaskLike = { id: string; due_date: string | null; done: boolean };

export type CalendarItem<A extends AppointmentLike, T extends DatedTaskLike> =
  | { type: "appointment"; date: string; time: string | null; appointment: A }
  | { type: "task"; date: string; task: T };

/** Order within a day: all-day appointments, then tasks, then timed appointments by time. */
function rank(item: CalendarItem<AppointmentLike, DatedTaskLike>): string {
  if (item.type === "task") return "1";
  return item.time === null ? "0" : `2${item.time}`;
}

/**
 * Every appointment, and every task with a due date, grouped by day
 * ("YYYY-MM-DD" → items in display order). Undated tasks aren't on the calendar.
 */
export function mergeCalendarItems<A extends AppointmentLike, T extends DatedTaskLike>(
  tasks: readonly T[],
  appointments: readonly A[],
): Record<string, CalendarItem<A, T>[]> {
  const byDay: Record<string, CalendarItem<A, T>[]> = {};
  const add = (item: CalendarItem<A, T>) => (byDay[item.date] ??= []).push(item);
  for (const a of appointments) add({ type: "appointment", date: a.starts_on, time: a.start_time, appointment: a });
  for (const t of tasks) if (t.due_date !== null) add({ type: "task", date: t.due_date, task: t });
  for (const items of Object.values(byDay)) items.sort((x, y) => (rank(x) < rank(y) ? -1 : rank(x) > rank(y) ? 1 : 0));
  return byDay;
}

/**
 * Coming up (DSH-4): the next unfinished tasks and the next appointments,
 * from `today` (the viewer's date) onwards, soonest first. Overdue tasks
 * stay on the checklist rather than here.
 */
export function upcomingItems<A extends AppointmentLike, T extends DatedTaskLike & { sort_order?: number }>(
  today: string,
  tasks: readonly T[],
  appointments: readonly A[],
  limit = 5,
): { tasks: T[]; appointments: A[] } {
  const nextTasks = tasks
    .filter((t) => !t.done && t.due_date !== null && t.due_date >= today)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : a.due_date! > b.due_date! ? 1 : (a.sort_order ?? 0) - (b.sort_order ?? 0)))
    .slice(0, limit);
  const key = (a: A) => `${a.starts_on} ${a.start_time ?? ""}`;
  const nextAppointments = appointments
    .filter((a) => a.starts_on >= today)
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
    .slice(0, limit);
  return { tasks: nextTasks, appointments: nextAppointments };
}

// ---------------------------------------------------------------------------
// Formatting (en-US, always in UTC so the date never shifts)
// ---------------------------------------------------------------------------

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const monthTitle = fmt({ month: "long", year: "numeric" });
const dayLong = fmt({ weekday: "long", month: "long", day: "numeric" });
const dayShort = fmt({ weekday: "short", month: "short", day: "numeric" });
const timeShort = fmt({ hour: "numeric", minute: "2-digit" });
const monthDay = fmt({ month: "short", day: "numeric" });
const dayWithYear = fmt({ month: "short", day: "numeric", year: "numeric" });

/** "June 2027" */
export function formatMonthTitle(date: string): string {
  return monthTitle.format(utc(date));
}

/** "Wednesday, June 3" */
export function formatDayLong(date: string): string {
  return dayLong.format(utc(date));
}

/** "Wed, Jun 3" */
export function formatDayShort(date: string): string {
  return dayShort.format(utc(date));
}

/** "14:30" or "14:30:00" → "2:30 PM" */
export function formatTime(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return timeShort.format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

/** "Jun 1 – 7, 2027", "May 30 – Jun 5, 2027" or "Dec 26, 2027 – Jan 1, 2028" */
export function formatWeekRange(date: string): string {
  const week = buildWeek(date);
  const [from, to] = [week[0]!, week[6]!];
  const [fy, fm] = parts(from);
  const [ty, tm, td] = parts(to);
  if (fy !== ty) return `${dayWithYear.format(utc(from))} – ${dayWithYear.format(utc(to))}`;
  if (fm !== tm) return `${monthDay.format(utc(from))} – ${monthDay.format(utc(to))}, ${ty}`;
  return `${monthDay.format(utc(from))} – ${td}, ${ty}`;
}

// ---------------------------------------------------------------------------
// Adding and editing appointments
// ---------------------------------------------------------------------------

/** True for IANA names the runtime knows, e.g. "America/Toronto". */
export function isValidTimeZone(value: string): boolean {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const emptyToNull = (v: string) => (v === "" ? null : v);

export const appointmentSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(120, "Use 120 characters or fewer."),
  kind: z
    .string()
    .transform((v) => (v === "" ? "appointment" : v))
    .pipe(z.enum(APPOINTMENT_KINDS, { error: "Choose a type." })),
  date: z
    .string()
    .trim()
    .min(1, "Choose a date.")
    .pipe(z.iso.date("Enter a valid date."))
    .refine((v) => v >= "2000-01-01" && v <= "2100-12-31", "Choose a date between 2000 and 2100."),
  // Optional: no time means all day. Browsers send "HH:MM" from <input type="time">.
  time: z
    .string()
    .trim()
    .transform(emptyToNull)
    .pipe(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time.").nullable()),
  // Filled in by the browser; servers and old browsers fall back to UTC.
  timeZone: z
    .string()
    .trim()
    .transform((v) => (v !== "" && isValidTimeZone(v) ? v : "UTC")),
  notes: z.string().trim().max(1000, "Use 1,000 characters or fewer.").transform(emptyToNull),
  savedVendorId: z
    .string()
    .trim()
    .transform(emptyToNull)
    .pipe(z.uuid("Choose a vendor from the list.").nullable()),
});

export type AppointmentInput = z.output<typeof appointmentSchema>;

export type AppointmentRow = {
  title: string;
  kind: AppointmentKind;
  starts_on: string;
  start_time: string | null;
  time_zone: string;
  notes: string | null;
  saved_vendor_id: string | null;
};

export function appointmentToRow(a: AppointmentInput): AppointmentRow {
  return {
    title: a.title,
    kind: a.kind,
    starts_on: a.date,
    start_time: a.time,
    time_zone: a.timeZone,
    notes: a.notes,
    saved_vendor_id: a.savedVendorId,
  };
}

/** Postgres returns times as "14:30:00"; forms and the UI use "14:30". */
export function toTimeInput(time: string | null): string {
  return time ? time.slice(0, 5) : "";
}
