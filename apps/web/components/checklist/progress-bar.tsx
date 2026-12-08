import type { TaskCounts } from "@kims-planner/core";

/** "12 of 30 tasks done" with a bar (CHK-2). The bar is decorative; the sentence carries the meaning. */
export function ProgressBar({ counts }: { counts: TaskCounts }) {
  const sentence = `${counts.done} of ${counts.total} ${counts.total === 1 ? "task" : "tasks"} done`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-plum" data-testid="checklist-progress">
          <span className="font-serif text-2xl font-medium tabular-nums lining-nums">{counts.done}</span> of{" "}
          <span className="tabular-nums lining-nums">{counts.total}</span> {counts.total === 1 ? "task" : "tasks"} done
        </p>
        <p className="text-sm font-medium text-plum tabular-nums lining-nums" aria-hidden="true">
          {counts.percent}%
        </p>
      </div>
      <div
        role="progressbar"
        aria-label="Checklist progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={counts.percent}
        aria-valuetext={sentence}
        className="h-2.5 overflow-hidden rounded-full bg-chablis"
      >
        <div className="h-full rounded-full bg-plum transition-[width] duration-300" style={{ width: `${counts.percent}%` }} />
      </div>
    </div>
  );
}
