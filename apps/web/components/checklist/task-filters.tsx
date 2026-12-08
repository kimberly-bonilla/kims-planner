import Link from "next/link";
import { TASK_FILTERS, taskFilterLabel, type TaskCounts, type TaskFilter } from "@kims-planner/core";
import { cn } from "@/lib/utils";

/** All / To do / Done (CHK-2). The choice lives in the URL (?show=todo), so a reload keeps it and Back goes to the previous one. */
export function TaskFilters({ basePath, active, counts }: { basePath: string; active: TaskFilter; counts: TaskCounts }) {
  const count: Record<TaskFilter, number> = { all: counts.total, todo: counts.todo, done: counts.done };
  return (
    <nav aria-label="Show tasks">
      <ul className="flex gap-1 rounded-lg bg-ivory p-1">
        {TASK_FILTERS.map((f) => (
          <li key={f} className="flex-1">
            <Link
              href={f === "all" ? basePath : `${basePath}?show=${f}`}
              scroll={false}
              aria-current={f === active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium text-plum hover:bg-chablis",
                f === active && "bg-white shadow-sm hover:bg-white",
              )}
            >
              {taskFilterLabel(f)}
              <span className="tabular-nums lining-nums">({count[f]})</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
