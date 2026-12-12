"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  CALENDAR_VIEWS,
  formatDayLong,
  formatMonthTitle,
  formatWeekRange,
  shiftCalendarDate,
  type CalendarView,
} from "@kims-planner/core";
import {
  createAppointment,
  deleteAppointment,
  updateAppointment,
} from "@/app/(app)/app/events/[eventId]/calendar/actions";
import { useEventReadOnly } from "@/components/events/event-read-only";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { Dialog } from "@/components/ui/dialog";
import { useToday } from "@/components/use-today";
import type { Appointment } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { AppointmentForm, type VendorOption } from "./appointment-form";
import { CalendarItemChip, type Item } from "./calendar-item-chip";
import { MonthView } from "./month-view";
import { WeekView } from "./week-view";

type DialogState = { mode: "add" } | { mode: "edit"; appointment: Appointment } | { mode: "delete"; appointment: Appointment } | null;

const VIEW_LABELS: Record<CalendarView, string> = { month: "Month", week: "Week" };

function ArrowLink({ href, label, direction }: { href: string; label: string; direction: "prev" | "next" }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-label={label}
      className="flex size-11 items-center justify-center rounded-md text-plum hover:bg-chablis"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d={direction === "prev" ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  );
}

/**
 * Calendar (CAL-1 to CAL-3): month grid with a day list, or a weekly planner.
 * View and date live in the URL (?view=week&date=2027-06-15), so the arrows,
 * Back and reloads all keep your place.
 */
export function CalendarManager({
  eventId,
  view,
  date,
  serverToday,
  itemsByDay,
  vendors,
}: {
  eventId: string;
  view: CalendarView;
  date: string;
  serverToday: string;
  itemsByDay: Record<string, Item[]>;
  vendors: VendorOption[];
}) {
  const today = useToday(serverToday);
  const readOnly = useEventReadOnly();
  const [dialog, setDialog] = useState<DialogState>(null);
  // Announced to screen readers: "“Cake tasting” was added to your calendar."
  const [announcement, setAnnouncement] = useState("");

  const base = `/app/events/${eventId}/calendar`;
  const hrefFor = useCallback((v: CalendarView, d: string) => `${base}?view=${v}&date=${d}`, [base]);
  const checklistHref = `/app/events/${eventId}/checklist`;
  const vendorNames = Object.fromEntries(vendors.map((v) => [v.id, v.name]));

  const closeDialog = useCallback(() => setDialog(null), []);
  const onSaved = useCallback((message: string) => {
    setAnnouncement(message);
    setDialog(null);
  }, []);
  const openAppointment = useCallback((appointment: Appointment) => setDialog({ mode: "edit", appointment }), []);

  const unit = view === "month" ? "month" : "week";
  const title = view === "month" ? formatMonthTitle(date) : formatWeekRange(date);
  const dayItems = itemsByDay[date] ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            className={cn("text-plum", view === "month" ? "font-script text-4xl md:text-5xl" : "font-serif text-2xl md:text-3xl")}
            aria-live="polite"
          >
            {title}
          </h2>
          {!readOnly && <Button onClick={() => setDialog({ mode: "add" })}>Add appointment</Button>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <ArrowLink href={hrefFor(view, shiftCalendarDate(date, view, -1))} label={`Previous ${unit}`} direction="prev" />
            <Link
              href={hrefFor(view, today)}
              scroll={false}
              className="flex h-11 items-center rounded-md border border-rosy px-4 text-sm font-medium text-plum hover:bg-chablis"
            >
              Today
            </Link>
            <ArrowLink href={hrefFor(view, shiftCalendarDate(date, view, 1))} label={`Next ${unit}`} direction="next" />
          </div>

          {/* ViewToggle */}
          <nav aria-label="Calendar view">
            <ul className="flex gap-1 rounded-lg bg-ivory p-1">
              {CALENDAR_VIEWS.map((v) => (
                <li key={v}>
                  <Link
                    href={hrefFor(v, date)}
                    scroll={false}
                    aria-current={v === view ? "page" : undefined}
                    className={cn(
                      "flex h-11 items-center rounded-md px-4 text-sm font-medium text-plum hover:bg-chablis",
                      v === view && "bg-white shadow-sm hover:bg-white",
                    )}
                  >
                    {VIEW_LABELS[v]}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {view === "month" ? (
        <>
          <MonthView selected={date} today={today} itemsByDay={itemsByDay} hrefFor={(d) => hrefFor("month", d)} />

          {/* The selected day's full list: on phones this is where the details are. */}
          <section aria-labelledby="day-heading" className="flex flex-col gap-3 rounded-lg border border-rosy/40 bg-white p-4 sm:p-5">
            <h3 id="day-heading" className="flex flex-wrap items-center gap-2 font-serif text-xl font-medium text-plum">
              {formatDayLong(date)}
              {date === today && <span className="rounded-full bg-plum px-2 py-0.5 font-sans text-xs font-medium text-white">Today</span>}
            </h3>
            {dayItems.length === 0 ? (
              <p className="text-sm text-cloak">Nothing planned for this day.</p>
            ) : (
              <ul className="flex flex-col gap-2" aria-label={`Plans for ${formatDayLong(date)}`}>
                {dayItems.map((item) => (
                  <li key={`${item.type}-${item.type === "task" ? item.task.id : item.appointment.id}`}>
                    <CalendarItemChip
                      item={item}
                      checklistHref={checklistHref}
                      vendorName={
                        item.type === "appointment" && item.appointment.saved_vendor_id
                          ? vendorNames[item.appointment.saved_vendor_id]
                          : undefined
                      }
                      onOpen={readOnly ? undefined : openAppointment}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <WeekView
          date={date}
          today={today}
          itemsByDay={itemsByDay}
          checklistHref={checklistHref}
          vendorNames={vendorNames}
          onOpen={readOnly ? undefined : openAppointment}
        />
      )}

      <Dialog open={dialog?.mode === "add"} onClose={closeDialog} title="Add an appointment">
        {dialog?.mode === "add" && (
          <AppointmentForm
            mode="add"
            action={createAppointment.bind(null, eventId)}
            initialValues={{ title: "", kind: "appointment", date, time: "", notes: "", savedVendorId: "" }}
            vendors={vendors}
            onCancel={closeDialog}
            onSaved={onSaved}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.mode === "edit"} onClose={closeDialog} title="Edit appointment">
        {dialog?.mode === "edit" && (
          <AppointmentForm
            key={dialog.appointment.id}
            mode="edit"
            action={updateAppointment.bind(null, eventId, dialog.appointment.id)}
            initialValues={{
              title: dialog.appointment.title,
              kind: dialog.appointment.kind,
              date: dialog.appointment.starts_on,
              time: dialog.appointment.start_time ?? "",
              notes: dialog.appointment.notes ?? "",
              savedVendorId: dialog.appointment.saved_vendor_id ?? "",
            }}
            vendors={vendors}
            onCancel={closeDialog}
            onSaved={onSaved}
            onDelete={() => setDialog({ mode: "delete", appointment: dialog.appointment })}
          />
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={dialog?.mode === "delete"}
        title={dialog?.mode === "delete" ? `Delete “${dialog.appointment.title}”?` : "Delete appointment?"}
        description="This removes the appointment from your calendar. It can't be undone."
        confirmLabel="Delete appointment"
        onClose={closeDialog}
        onConfirm={async () => {
          if (dialog?.mode !== "delete") return { ok: true };
          const { id, title } = dialog.appointment;
          const result = await deleteAppointment(eventId, id);
          if (result.ok) setAnnouncement(`“${title}” was deleted.`);
          return result;
        }}
      />
    </div>
  );
}
