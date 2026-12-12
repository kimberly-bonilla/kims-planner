import { buildWeek, formatDayShort } from "@kims-planner/core";
import type { Appointment } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { CalendarItemChip, type Item } from "./calendar-item-chip";

/** Weekly planner (CAL-1): seven boxes, stacked on phones and side by side on laptops. */
export function WeekView({
  date,
  today,
  itemsByDay,
  checklistHref,
  vendorNames,
  onOpen,
}: {
  date: string;
  today: string;
  itemsByDay: Record<string, Item[]>;
  checklistHref: string;
  vendorNames: Record<string, string>;
  onOpen?: (appointment: Appointment) => void;
}) {
  return (
    <ol className="grid gap-3 lg:grid-cols-7 lg:gap-2">
      {buildWeek(date).map((day) => {
        const items = itemsByDay[day] ?? [];
        const isToday = day === today;
        return (
          <li
            key={day}
            data-date={day}
            aria-current={isToday ? "date" : undefined}
            className={cn(
              "flex min-h-24 flex-col gap-2 rounded-lg border bg-white p-3 lg:min-h-64 lg:p-2",
              isToday ? "border-plum" : "border-rosy/40",
            )}
          >
            <h3 className="flex items-center justify-between gap-2 text-sm font-medium text-plum">
              {formatDayShort(day)}
              {isToday && <span className="rounded-full bg-plum px-2 py-0.5 text-xs font-medium text-white">Today</span>}
            </h3>
            {items.length === 0 ? (
              <p className="text-xs text-cloak">Nothing planned</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {items.map((item) => (
                  <li key={`${item.type}-${item.type === "task" ? item.task.id : item.appointment.id}`}>
                    <CalendarItemChip
                      item={item}
                      checklistHref={checklistHref}
                      vendorName={
                        item.type === "appointment" && item.appointment.saved_vendor_id
                          ? vendorNames[item.appointment.saved_vendor_id]
                          : undefined
                      }
                      onOpen={onOpen}
                    />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
