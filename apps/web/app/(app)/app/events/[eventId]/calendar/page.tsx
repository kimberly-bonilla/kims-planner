import type { Metadata } from "next";
import {
  calendarRange,
  mergeCalendarItems,
  parseCalendarDate,
  parseCalendarView,
  utcDateString,
} from "@kims-planner/core";
import { CalendarManager } from "@/components/calendar/calendar-manager";
import { getAppointments } from "@/lib/calendar";
import { getEventOr404 } from "@/lib/events";
import { getSavedVendors } from "@/lib/saved-vendors";
import { getTasks } from "@/lib/tasks";

type Props = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ view?: string | string[]; date?: string | string[] }>;
};

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ params, searchParams }: Props) {
  const event = await getEventOr404((await params).eventId);
  const query = await searchParams;
  const serverToday = utcDateString(new Date());
  const view = parseCalendarView(query.view);
  // Without a date in the URL, open on today (the server's date; the browser
  // corrects "today" highlighting to the viewer's own date).
  const date = parseCalendarDate(query.date, serverToday);
  const { from, to } = calendarRange(view, date);

  const [appointments, tasks, { vendors }] = await Promise.all([
    getAppointments(event.id, from, to),
    getTasks(event.id),
    getSavedVendors(event.id),
  ]);
  const inRange = tasks
    .filter((t) => t.due_date !== null && t.due_date >= from && t.due_date <= to)
    .map(({ id, title, due_date, done }) => ({ id, title, due_date, done }));

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Calendar</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">Appointments and checklist deadlines for {event.name}.</p>
      </div>
      <CalendarManager
        eventId={event.id}
        view={view}
        date={date}
        serverToday={serverToday}
        itemsByDay={mergeCalendarItems(inRange, appointments)}
        vendors={vendors.map((v) => ({ id: v.id, name: v.business_name }))}
      />
    </div>
  );
}
