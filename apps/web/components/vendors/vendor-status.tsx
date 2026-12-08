"use client";

import { VENDOR_STATUSES, vendorStatusLabel, type VendorStatus } from "@kims-planner/core";
import { cn } from "@/lib/utils";

/**
 * Status colours (VST-1). Text is always Plum Wine; each fill keeps it at
 * 4.5:1 or better (core test: VENDOR_STATUS_FILL). Confirmed also gets a
 * sage border and a tick, so colour is never the only signal.
 */
const fill: Record<VendorStatus, string> = {
  saved: "border-rosy/60 bg-ivory",
  contacted: "border-rosy bg-chablis",
  replied: "border-rosewater bg-china",
  confirmed: "border-sage border-2 bg-white",
};

function Tick() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 text-plum" fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="m4.5 10.5 3.5 3.5 7.5-8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Read-only status badge (vendor profile). */
export function StatusBadge({ status }: { status: VendorStatus }) {
  return (
    <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium text-plum", fill[status])}>
      {status === "confirmed" && <Tick />}
      {vendorStatusLabel(status)}
    </span>
  );
}

/**
 * Pill-shaped status picker (VST-1). A native <select>, so it works with
 * keyboards, screen readers and the phone's own picker.
 */
export function VendorStatusSelect({
  vendorName,
  status,
  onChange,
}: {
  vendorName: string;
  status: VendorStatus;
  onChange: (status: VendorStatus) => void;
}) {
  return (
    <span className={cn("relative inline-flex items-center rounded-full border", fill[status])}>
      {status === "confirmed" && (
        <span className="pointer-events-none absolute left-3">
          <Tick />
        </span>
      )}
      <select
        aria-label={`Status for ${vendorName}`}
        value={status}
        onChange={(e) => onChange(e.target.value as VendorStatus)}
        className={cn(
          "h-11 cursor-pointer appearance-none rounded-full bg-transparent pr-8 text-sm font-medium text-plum",
          status === "confirmed" ? "pl-8" : "pl-4",
        )}
      >
        {VENDOR_STATUSES.map((value) => (
          <option key={value} value={value}>
            {vendorStatusLabel(value)}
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
