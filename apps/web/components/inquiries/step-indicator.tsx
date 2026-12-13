import { INQUIRY_STEPS } from "@kims-planner/core";
import { cn } from "@/lib/utils";

/** Details → Draft → Review → Sent. `current` is 0-based. */
export function StepIndicator({ current }: { current: number }) {
  return (
    <ol aria-label="Inquiry steps" className="flex flex-wrap items-center gap-2 text-sm">
      {INQUIRY_STEPS.map((step, i) => (
        <li key={step} className="flex items-center gap-2" aria-current={i === current ? "step" : undefined}>
          <span
            aria-hidden="true"
            className={cn(
              "flex size-7 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
              i === current ? "border-plum bg-plum text-white" : i < current ? "border-sage bg-white text-plum" : "border-rosy bg-white text-plum",
            )}
          >
            {i + 1}
          </span>
          <span className={cn("text-plum", i === current && "font-semibold")}>
            {step}
            {i === current && <span className="sr-only"> (current step)</span>}
          </span>
          {i < INQUIRY_STEPS.length - 1 && <span aria-hidden="true" className="mx-1 h-px w-5 bg-rosy" />}
        </li>
      ))}
    </ol>
  );
}
