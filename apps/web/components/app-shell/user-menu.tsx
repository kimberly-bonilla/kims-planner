"use client";

import Link from "next/link";
import { PremiumBadge } from "@/components/premium/premium-badge";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { logOut } from "@/app/(auth)/actions";

const itemClass = "flex h-11 w-full items-center rounded-md px-3 text-left text-sm text-plum hover:bg-chablis";

/**
 * Name + email with account links and log out. Built on <details>, so it
 * still opens and works without JavaScript. With JavaScript it also closes:
 * - after choosing a link (the header stays on screen during client-side
 *   navigation, so an open menu would otherwise cover the next page; Slice 7 bug),
 * - on a click or tap outside it,
 * - on Escape, returning focus to the menu button.
 */
export function UserMenu({
  name,
  email,
  isAdmin = false,
  isPremium = false,
}: {
  name: string;
  email: string;
  isAdmin?: boolean;
  isPremium?: boolean;
}) {
  const initial = (name || email).trim().charAt(0).toUpperCase() || "?";
  const menuRef = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  const close = () => {
    if (menuRef.current) menuRef.current.open = false;
  };

  // Any page change closes the menu (covers the back button too).
  useEffect(close, [pathname]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.open && !menuRef.current.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDetailsElement>) => {
    if (event.key === "Escape" && menuRef.current?.open) {
      close();
      menuRef.current.querySelector("summary")?.focus();
    }
  };

  return (
    <details ref={menuRef} className="group relative" onKeyDown={onKeyDown}>
      {/*
        No aria-label here: the accessible name must contain the visible text
        (WCAG 2.5.3 "label in name"), so the visible name comes first and the
        extra hint is screen-reader-only text.
      */}
      <summary className="flex h-11 cursor-pointer list-none items-center gap-2 rounded-full pl-1 pr-3 text-sm font-medium text-plum hover:bg-chablis [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-plum text-white">
          {initial}
        </span>
        <span className="hidden max-w-40 truncate sm:inline">{name || email}</span>
        <span className="sr-only">, account menu</span>
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-64 rounded-md border border-rosy/40 bg-white p-2 shadow-lg">
        <div className="px-3 py-2">
          <p className="truncate text-sm font-medium text-plum">{name || "Your account"}</p>
          <p className="truncate text-xs text-cloak">{email}</p>
          {isPremium && <PremiumBadge className="mt-2" />}
        </div>
        <Link href="/app/events/new" className={itemClass} onClick={close}>
          New event
        </Link>
        <Link href="/app/settings/account" className={itemClass} onClick={close}>
          Account settings
        </Link>
        <Link href="/app/settings/billing" className={itemClass} onClick={close}>
          Plan &amp; billing
        </Link>
        {isAdmin && (
          <Link href="/app/admin/vendors" className={itemClass} onClick={close}>
            Vendor admin
          </Link>
        )}
        <form action={logOut}>
          <button type="submit" className={itemClass}>
            Log out
          </button>
        </form>
      </div>
    </details>
  );
}
