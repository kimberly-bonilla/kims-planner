import * as React from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "flex min-h-24 w-full rounded-md border border-rosy bg-white px-3 py-2 text-base text-plum placeholder:text-cloak/80 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-plum aria-invalid:ring-1 aria-invalid:ring-plum md:text-sm",
        className,
      )}
      {...props}
    />
  );
}
