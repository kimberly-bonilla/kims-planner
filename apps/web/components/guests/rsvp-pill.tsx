"use client";

import { RSVP_STATUSES, rsvpLabel, type RsvpStatus } from "@kims-planner/core";
import { cn } from "@/lib/utils";

/**
 * Pill-shaped RSVP control (GST-3), styled after the Ivory & Bloom reference.
 * It's a native <select>, so it works with keyboards, screen readers and the
 * phone's own picker. Text is always Plum Wine on a light fill (WCAG AA); the
 * coloured dot is decoration, never the only signal.
 */
const styles: Record<RsvpStatus, { pill: string; dot: string }> = {
  attending: { pill: "border-sage bg-white", dot: "bg-sage" },
  declined: { pill: "border-rosy bg-chablis", dot: "bg-cloak" },
  pending: { pill: "border-rosy/60 bg-ivory", dot: "bg-rosy" },
};

export function RsvpPill({
  guestName,
  status,
  onChange,
  disabled,
  readOnly = false,
}: {
  guestName: string;
  status: RsvpStatus;
  onChange: (status: RsvpStatus) => void;
  disabled?: boolean;
  /** Show the status as text, without the picker (a read-only event). */
  readOnly?: boolean;
}) {
  const s = styles[status];
  if (readOnly) {
    return (
      <span className={cn("inline-flex h-11 items-center gap-2 rounded-full border px-3 text-sm font-medium text-plum", s.pill)}>
        <span aria-hidden="true" className={cn("size-2 rounded-full", s.dot)} />
        {rsvpLabel(status)}
      </span>
    );
  }
  return (
    <span className={cn("relative inline-flex items-center rounded-full border", s.pill)}>
      <span aria-hidden="true" className={cn("pointer-events-none absolute left-3 size-2 rounded-full", s.dot)} />
      <select
        aria-label={`RSVP for ${guestName}`}
        value={status}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as RsvpStatus)}
        className="h-11 cursor-pointer appearance-none rounded-full bg-transparent pl-7 pr-8 text-sm font-medium text-plum disabled:cursor-wait"
      >
        {RSVP_STATUSES.map((v) => (
          <option key={v} value={v}>
            {rsvpLabel(v)}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="pointer-events-none absolute right-3 size-3.5 text-plum"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
