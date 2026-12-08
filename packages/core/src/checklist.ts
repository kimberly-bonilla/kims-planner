import { z } from "zod";

const isoDate = z.iso.date();

function assertDate(date: string): void {
  if (!isoDate.safeParse(date).success) throw new Error(`Invalid date: ${date}`);
}

/**
 * Checklist (CHK-1 to CHK-3).
 *
 * Every event starts with this wedding checklist, whatever the event type
 * (CHK-1): everything is editable, so "Shop for the wedding dress" can become
 * "Shop for the birthday girl dress". Due dates are counted back from the
 * event date when the list is added.
 */

export type StarterOffset = { amount: number; unit: "month" | "week" | "day"; after?: true };
export type StarterTask = { title: string; due: StarterOffset };

const before = (amount: number, unit: StarterOffset["unit"]): StarterOffset => ({ amount, unit });
const after = (amount: number, unit: StarterOffset["unit"]): StarterOffset => ({ amount, unit, after: true });

/** In the order they should be done. Change freely: only new events pick up changes. */
export const STARTER_TASKS: readonly StarterTask[] = [
  { title: "Set your overall budget", due: before(12, "month") },
  { title: "Draft your guest list", due: before(12, "month") },
  { title: "Book the venue", due: before(12, "month") },
  { title: "Book the caterer", due: before(10, "month") },
  { title: "Book the photographer", due: before(10, "month") },
  { title: "Book the videographer", due: before(9, "month") },
  { title: "Book the DJ or band", due: before(9, "month") },
  { title: "Shop for the wedding dress", due: before(9, "month") },
  { title: "Book the florist", due: before(8, "month") },
  { title: "Send save-the-dates", due: before(8, "month") },
  { title: "Book hair and makeup artists", due: before(6, "month") },
  { title: "Order the cake", due: before(6, "month") },
  { title: "Book the officiant", due: before(6, "month") },
  { title: "Book transportation", due: before(6, "month") },
  { title: "Choose outfits for the wedding party", due: before(6, "month") },
  { title: "Plan the décor", due: before(5, "month") },
  { title: "Order invitations", due: before(4, "month") },
  { title: "Buy the wedding rings", due: before(3, "month") },
  { title: "Choose the menu with the caterer", due: before(3, "month") },
  { title: "Send invitations", due: before(8, "week") },
  { title: "Schedule dress fittings", due: before(8, "week") },
  { title: "Do a hair and makeup trial", due: before(6, "week") },
  { title: "Get the marriage license", due: before(4, "week") },
  { title: "Plan the seating chart", due: before(3, "week") },
  { title: "Confirm the final guest count with the caterer", due: before(2, "week") },
  { title: "Confirm timings with every vendor", due: before(2, "week") },
  { title: "Write your vows and speeches", due: before(2, "week") },
  { title: "Prepare final vendor payments and tips", due: before(1, "week") },
  { title: "Pack for the big day", due: before(3, "day") },
  { title: "Send thank-you cards", due: after(3, "week") },
];

function parts(date: string): [number, number, number] {
  return date.split("-").map(Number) as [number, number, number];
}

function iso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * `date` moved by whole months. Days that don't exist in the target month
 * snap to its last day: March 31 minus one month is February 28 (or 29).
 */
export function addMonths(date: string, months: number): string {
  assertDate(date);
  const [y, m, d] = parts(date);
  const index = y * 12 + (m - 1) + months;
  const ty = Math.floor(index / 12);
  const tm = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return iso(ty, tm, Math.min(d, lastDay));
}

/** `date` moved by whole days (calendar dates, so time zones can't shift it). */
export function addDays(date: string, days: number): string {
  assertDate(date);
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** The due date for one starter task, counted from the event date. */
export function starterDueDate(eventDate: string, due: StarterOffset): string {
  const sign = due.after ? 1 : -1;
  if (due.unit === "month") return addMonths(eventDate, sign * due.amount);
  return addDays(eventDate, sign * due.amount * (due.unit === "week" ? 7 : 1));
}

export type StarterTaskRow = { title: string; due_date: string; sort_order: number };

/** The starter checklist for an event, ready for seed_starter_tasks(). */
export function buildStarterTasks(eventDate: string): StarterTaskRow[] {
  return STARTER_TASKS.map((t, i) => ({ title: t.title, due_date: starterDueDate(eventDate, t.due), sort_order: i + 1 }));
}

// ---------------------------------------------------------------------------
// Adding and editing tasks
// ---------------------------------------------------------------------------

export const taskSchema = z.object({
  title: z.string().trim().min(1, "Enter a task.").max(200, "Use 200 characters or fewer."),
  // Optional: an empty value clears the due date (CHK-3).
  dueDate: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(
      z.iso
        .date("Enter a valid date.")
        .refine((v) => v >= "2000-01-01" && v <= "2100-12-31", "Choose a date between 2000 and 2100.")
        .nullable(),
    ),
});

export type TaskInput = z.output<typeof taskSchema>;

export function taskToRow(t: TaskInput): { title: string; due_date: string | null } {
  return { title: t.title, due_date: t.dueDate };
}

// ---------------------------------------------------------------------------
// Showing tasks
// ---------------------------------------------------------------------------

export type TaskLike = { done: boolean; due_date: string | null; sort_order: number; created_at: string };

/** Checklist order: by due date (undated last), then starter order, then oldest first. */
export function sortTasks<T extends TaskLike>(tasks: readonly T[]): T[] {
  return [...tasks].sort((a, b) => {
    if (a.due_date !== b.due_date) {
      if (a.due_date === null) return 1;
      if (b.due_date === null) return -1;
      return a.due_date < b.due_date ? -1 : 1;
    }
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
  });
}

/** Not done and due before `today` (both calendar dates, in the viewer's time zone). */
export function isOverdue(task: { done: boolean; due_date: string | null }, today: string): boolean {
  return !task.done && task.due_date !== null && task.due_date < today;
}

export const TASK_FILTERS = ["all", "todo", "done"] as const;
export type TaskFilter = (typeof TASK_FILTERS)[number];

const FILTER_LABELS: Record<TaskFilter, string> = { all: "All", todo: "To do", done: "Done" };

export function taskFilterLabel(filter: TaskFilter): string {
  return FILTER_LABELS[filter];
}

/** Reads ?show= from the URL; anything unknown means "all". */
export function parseTaskFilter(value: unknown): TaskFilter {
  return typeof value === "string" && (TASK_FILTERS as readonly string[]).includes(value) ? (value as TaskFilter) : "all";
}

export function filterTasks<T extends { done: boolean }>(tasks: readonly T[], filter: TaskFilter): T[] {
  if (filter === "todo") return tasks.filter((t) => !t.done);
  if (filter === "done") return tasks.filter((t) => t.done);
  return [...tasks];
}

export type TaskCounts = { total: number; done: number; todo: number; percent: number };

/** Progress for the bar and the dashboard. percent is rounded down, so 100 means everything is done. */
export function countTasks(tasks: readonly { done: boolean }[]): TaskCounts {
  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  return { total, done, todo: total - done, percent: total === 0 ? 0 : Math.floor((done / total) * 100) };
}

/** "Due Mar 3, 2028" style label for a calendar date. */
export function formatDueDate(isoDate: string): string {
  const [y, m, d] = parts(isoDate);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}
