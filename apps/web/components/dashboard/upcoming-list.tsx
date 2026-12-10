"use client";

import Link from "next/link";
import { formatDayShort, formatTime, upcomingItems } from "@kims-planner/core";
import { useToday } from "@/components/use-today";
import type { Appointment } from "@/lib/calendar";

type UpcomingTask = { id: string; title: string; due_date: string | null; done: boolean; sort_order: number };

/**
 * Coming up (DSH-4): the next 5 unfinished tasks and the next 5 appointments,
 * soonest first, from the viewer's own today.
 */
export function UpcomingList({
  eventId,
  serverToday,
  tasks,
  appointments,
}: {
  eventId: string;
  serverToday: string;
  tasks: UpcomingTask[];
  appointments: Appointment[];
}) {
  const today = useToday(serverToday);
  const next = upcomingItems(today, tasks, appointments);
  const base = `/app/events/${eventId}`;

  return (
    <section
      aria-labelledby="summary-coming-up"
      className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-5 shadow-sm md:col-span-2"
    >
      <h2 id="summary-coming-up" className="font-serif text-xl font-medium text-plum">
        Coming up
      </h2>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium uppercase tracking-[0.15em] text-cloak">Tasks</h3>
          {next.tasks.length === 0 ? (
            <p className="text-sm text-cloak">No upcoming tasks with due dates.</p>
          ) : (
            <ul className="flex flex-col gap-1.5" aria-label="Upcoming tasks">
              {next.tasks.map((t) => (
                <li key={t.id} className="flex items-baseline gap-3 text-sm">
                  <span className="w-24 shrink-0 text-xs text-cloak tabular-nums lining-nums">{formatDayShort(t.due_date!)}</span>
                  <span className="min-w-0 break-words text-plum">{t.title}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href={`${base}/checklist?show=todo`} className="text-sm font-medium text-plum underline underline-offset-4">
            Open checklist
          </Link>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium uppercase tracking-[0.15em] text-cloak">Appointments</h3>
          {next.appointments.length === 0 ? (
            <p className="text-sm text-cloak">No appointments yet.</p>
          ) : (
            <ul className="flex flex-col gap-1.5" aria-label="Upcoming appointments">
              {next.appointments.map((a) => (
                <li key={a.id} className="flex items-baseline gap-3 text-sm">
                  <span className="w-24 shrink-0 text-xs text-cloak tabular-nums lining-nums">
                    {formatDayShort(a.starts_on)}
                    {a.start_time && <span className="block">{formatTime(a.start_time)}</span>}
                  </span>
                  <Link
                    href={`${base}/calendar?view=week&date=${a.starts_on}`}
                    className="min-w-0 break-words text-plum underline-offset-4 hover:underline"
                  >
                    {a.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href={`${base}/calendar`} className="text-sm font-medium text-plum underline underline-offset-4">
            Open calendar
          </Link>
        </div>
      </div>
    </section>
  );
}
