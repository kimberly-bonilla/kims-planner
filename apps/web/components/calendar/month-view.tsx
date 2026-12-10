import Link from "next/link";
import { buildMonthGrid, formatDayLong } from "@kims-planner/core";
import { cn } from "@/lib/utils";
import { CompactChip, type Item } from "./calendar-item-chip";

const WEEKDAYS = [
  ["Sun", "Sunday"],
  ["Mon", "Monday"],
  ["Tue", "Tuesday"],
  ["Wed", "Wednesday"],
  ["Thu", "Thursday"],
  ["Fri", "Friday"],
  ["Sat", "Saturday"],
] as const;

const MAX_CHIPS = 3;

/**
 * Month grid (CAL-1). Every day is a link that selects it (?date=…), and the
 * selected day's full list shows underneath. Laptops see short chips in each
 * cell; phones see up to three dots, keeping the cells big enough to tap.
 */
export function MonthView({
  selected,
  today,
  itemsByDay,
  hrefFor,
}: {
  selected: string;
  today: string;
  itemsByDay: Record<string, Item[]>;
  hrefFor: (date: string) => string;
}) {
  const [year, month] = selected.split("-").map(Number) as [number, number];
  const weeks = buildMonthGrid(year, month);

  return (
    <table className="w-full table-fixed border-collapse overflow-hidden rounded-lg bg-white text-plum shadow-sm">
      <caption className="sr-only">Choose a day to see everything planned for it.</caption>
      <thead>
        <tr>
          {WEEKDAYS.map(([short, long]) => (
            <th key={short} scope="col" className="border-b border-rosy/30 py-2 text-xs font-medium uppercase tracking-[0.15em]">
              <abbr title={long} className="no-underline">
                {short}
              </abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]!.date}>
            {week.map(({ date, inMonth }) => {
              const items = itemsByDay[date] ?? [];
              const isToday = date === today;
              const isSelected = date === selected;
              const label = [
                formatDayLong(date),
                isToday && "today",
                items.length > 0 ? `${items.length} ${items.length === 1 ? "item" : "items"}` : "nothing planned",
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <td key={date} className="h-12 border border-rosy/30 p-0 align-top md:h-28">
                  <Link
                    href={hrefFor(date)}
                    scroll={false}
                    aria-current={isSelected ? "date" : undefined}
                    data-date={date}
                    className={cn(
                      "relative flex h-full min-h-11 flex-col items-center gap-1 p-1 hover:bg-ivory md:items-stretch md:p-1.5",
                      // An outline, not a fill: appointment chips are already Chablis.
                      isSelected && "bg-ivory ring-2 ring-inset ring-plum",
                    )}
                  >
                    {/* The spoken name; the number, dots and chips below are visual only. */}
                    <span className="sr-only">{label}</span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-7 items-center justify-center rounded-full text-sm tabular-nums lining-nums",
                        !inMonth && "text-cloak",
                        isToday && "bg-plum font-medium text-white",
                      )}
                    >
                      {Number(date.slice(8))}
                    </span>
                    {items.length > 0 && (
                      <>
                        {/* Phones: dots */}
                        <span aria-hidden="true" className="flex gap-0.5 md:hidden">
                          {items.slice(0, MAX_CHIPS).map((item, i) => (
                            <span
                              key={i}
                              className={cn("size-1.5 rounded-full", item.type === "task" ? "border border-plum" : "bg-plum")}
                            />
                          ))}
                        </span>
                        {/* Laptops: short chips */}
                        <span aria-hidden="true" className="hidden min-w-0 flex-col gap-0.5 md:flex">
                          {items.slice(0, MAX_CHIPS).map((item, i) => (
                            <CompactChip key={i} item={item} />
                          ))}
                          {items.length > MAX_CHIPS && (
                            <span className="px-1.5 text-xs text-plum">+{items.length - MAX_CHIPS} more</span>
                          )}
                        </span>
                      </>
                    )}
                  </Link>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
