"use client";

import { usePathname } from "next/navigation";

/**
 * A hidden form field holding the page the user is on, so a server action can
 * send them back to it. usePathname also works in the server render, so the
 * path is there before JavaScript loads; `fallback` covers the rare case
 * where it's empty.
 */
export function CurrentPathInput({ name, fallback }: { name: string; fallback: string }) {
  const pathname = usePathname();
  return <input type="hidden" name={name} value={pathname || fallback} />;
}
