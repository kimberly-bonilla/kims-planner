import { cn } from "@/lib/utils";

/** A small "Premium" pill. */
export function PremiumBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-plum px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider text-white",
        className,
      )}
    >
      Premium
    </span>
  );
}
