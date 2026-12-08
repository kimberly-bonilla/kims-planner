import type { Metadata } from "next";
import { parseTaskFilter, utcDateString } from "@kims-planner/core";
import { ChecklistManager } from "@/components/checklist/checklist-manager";
import { getEventOr404 } from "@/lib/events";
import { getTasks } from "@/lib/tasks";

type Props = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ show?: string | string[] }>;
};

export const metadata: Metadata = { title: "Checklist" };

export default async function ChecklistPage({ params, searchParams }: Props) {
  const event = await getEventOr404((await params).eventId);
  const [tasks, { show }] = await Promise.all([getTasks(event.id), searchParams]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Checklist</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">Everything to do for {event.name}. Rename, re-date or remove anything.</p>
      </div>
      <ChecklistManager
        eventId={event.id}
        tasks={tasks}
        filter={parseTaskFilter(show)}
        serverToday={utcDateString(new Date())}
      />
    </div>
  );
}
