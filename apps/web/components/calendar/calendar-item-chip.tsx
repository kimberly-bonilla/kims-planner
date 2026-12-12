import Link from "next/link";
import { appointmentKindLabel, formatTime, type CalendarItem } from "@kims-planner/core";
import type { Appointment } from "@/lib/calendar";
import { cn } from "@/lib/utils";

export type CalendarTask = { id: string; title: string; due_date: string | null; done: boolean };
export type Item = CalendarItem<Appointment, CalendarTask>;

/** Plum text on these fills passes WCAG AA (contrast.test.ts). */
const FILL = { appointment: "bg-chablis", deadline: "bg-china" } as const;

/**
 * One calendar entry, full size (day list and week view).
 * Appointments open their edit dialog (or, in a read-only event, aren't clickable); tasks are
 * read-only here and link to the checklist (CAL-2).
 */
export function CalendarItemChip({
  item,
  checklistHref,
  vendorName,
  onOpen,
}: {
  item: Item;
  checklistHref: string;
  vendorName?: string;
  /** Omitted in a read-only event. */
  onOpen?: (appointment: Appointment) => void;
}) {
  if (item.type === "task") {
    const { task } = item;
    return (
      <Link
        href={checklistHref}
        className="flex min-h-11 w-full items-start gap-2 rounded-md border border-rosy/50 bg-white px-3 py-2 text-left text-sm text-plum hover:bg-ivory"
      >
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border border-plum",
            task.done && "bg-plum text-white",
          )}
        >
          {task.done && (
            <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="m3.5 8.5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block hyphens-auto break-words font-medium", task.done && "line-through")}>{task.title}</span>
          <span className="block text-xs">
            {task.done ? "Done · " : ""}Checklist task
          </span>
        </span>
      </Link>
    );
  }

  const a = item.appointment;
  const className = cn(
    "flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm text-plum",
    onOpen && "hover:ring-1 hover:ring-plum",
    a.kind === "deadline" ? FILL.deadline : FILL.appointment,
  );
  const content = (
    <>
      <span className="text-xs font-medium tabular-nums lining-nums">{a.start_time ? formatTime(a.start_time) : "All day"}</span>
      <span className="hyphens-auto break-words font-medium">{a.title}</span>
      <span className="text-xs">
        {appointmentKindLabel(a.kind)}
        {vendorName ? ` · ${vendorName}` : ""}
      </span>
    </>
  );
  if (!onOpen) return <div className={className}>{content}</div>;
  return (
    <button type="button" onClick={() => onOpen(a)} className={className}>
      {content}
    </button>
  );
}

/** A compact one-line version for inside month grid cells (laptops). Not interactive: the cell is the link. */
export function CompactChip({ item }: { item: Item }) {
  if (item.type === "task") {
    return (
      <span
        className={cn(
          "block truncate rounded-sm border border-rosy/50 bg-white px-1.5 text-xs leading-5 text-plum",
          item.task.done && "line-through",
        )}
      >
        {item.task.title}
      </span>
    );
  }
  const a = item.appointment;
  return (
    <span
      className={cn(
        "block truncate rounded-sm px-1.5 text-xs leading-5 text-plum",
        a.kind === "deadline" ? FILL.deadline : FILL.appointment,
      )}
    >
      {a.start_time && <span className="tabular-nums lining-nums">{formatTime(a.start_time)} </span>}
      {a.title}
    </span>
  );
}
