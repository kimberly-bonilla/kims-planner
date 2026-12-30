"use client";

import { useEffect, useId, useRef, useState } from "react";
import { COMPARISON_FIELDS, type ComparisonField } from "@kims-planner/core";
import { upsertComparisonNotes } from "@/app/(app)/app/events/[eventId]/compare/actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const AUTOSAVE_MS = 1000;

/** One thing about one vendor. Saves by itself a moment after typing, and when leaving the field. */
export function ComparisonCell({
  eventId,
  savedVendorId,
  vendorName,
  field,
  value,
  editable,
}: {
  eventId: string;
  savedVendorId: string;
  vendorName: string;
  field: ComparisonField;
  value: string;
  editable: boolean;
}) {
  const id = useId();
  const { label, maxLength, placeholder } = COMPARISON_FIELDS.find((f) => f.key === field)!;
  const [text, setText] = useState(value);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(value);
  const stored = useRef(value);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** One save at a time. Anything typed meanwhile is saved straight after. */
  const save = async () => {
    clearTimeout(timer.current);
    if (saving.current || latest.current === stored.current) return;
    saving.current = true;
    setError(null);
    setState("saving");
    let problem: string | null = null;
    while (!problem && latest.current !== stored.current) {
      const sent = latest.current;
      try {
        const result = await upsertComparisonNotes(eventId, savedVendorId, { [field]: sent });
        if (result.ok) stored.current = sent;
        else problem = result.message;
      } catch {
        problem = "That couldn't be saved. Check your connection.";
      }
    }
    saving.current = false;
    setError(problem);
    setState(problem ? "idle" : "saved");
  };

  useEffect(() => {
    // Don't lose what was typed when closing the tab.
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current !== stored.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      clearTimeout(timer.current);
    };
  }, []);

  if (!editable) {
    return (
      <div className="flex flex-col gap-1 text-sm text-plum">
        <p className="font-medium">{label}</p>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value || "Not added"}</p>
      </div>
    );
  }

  const props = {
    id,
    value: text,
    maxLength,
    placeholder,
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": error ? `${id}-error` : undefined,
    onBlur: () => void save(),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      latest.current = e.target.value;
      setText(e.target.value);
      if (!saving.current) setState("idle");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
    },
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>
          {label}
          <span className="sr-only"> for {vendorName}</span>
        </Label>
        <span className="text-xs text-plum">
          {state === "saving" && <span aria-hidden="true">Saving…</span>}
          <span role="status">{state === "saved" ? "Saved" : ""}</span>
        </span>
      </div>
      {field === "price" ? <Input {...props} /> : <Textarea rows={field === "availability" ? 2 : 4} className={field === "availability" ? "min-h-16" : undefined} {...props} />}
      {error && (
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-plum">
          <p id={`${id}-error`} role="alert" className="font-medium">
            {error}
          </p>
          <button type="button" onClick={() => void save()} className="min-h-11 font-medium underline underline-offset-4">
            Try again<span className="sr-only"> to save {label.toLowerCase()} for {vendorName}</span>
          </button>
        </div>
      )}
    </div>
  );
}
