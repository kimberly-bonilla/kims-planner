"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { buildNavItems, currentEventId, type NavContext, type NavIcon, type NavItem } from "./nav-items";

const iconPaths: Record<NavIcon, React.ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" strokeLinejoin="round" />,
  guests: (
    <>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 20c.9-3.3 3.4-5 6.5-5s5.6 1.7 6.5 5" strokeLinecap="round" />
      <path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M18 15.4c1.8.7 3 2.3 3.5 4.6" strokeLinecap="round" />
    </>
  ),
  budget: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18M16 14.5h2" strokeLinecap="round" />
    </>
  ),
  vendors: (
    <>
      <path d="M4 9.5V20h16V9.5" strokeLinejoin="round" />
      <path d="M3 9.5 4.5 4h15L21 9.5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z" strokeLinejoin="round" />
      <path d="M10 20v-5h4v5" strokeLinejoin="round" />
    </>
  ),
  admin: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.4 3.1 8.2 7.5 9.5 4.4-1.3 7.5-5.1 7.5-9.5V6z" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" strokeLinecap="round" />
      <path d="M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01" strokeLinecap="round" strokeWidth="2.2" />
    </>
  ),
  // Event details: sliders.
  event: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" strokeLinecap="round" />,
  checklist: (
    <>
      <rect x="4.5" y="3.5" width="15" height="17" rx="2" />
      <path d="m8 9 1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9.5h2.5M14 15.5h2.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  account: (
    <>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" strokeLinecap="round" />
    </>
  ),
};

function Icon({ name }: { name: NavIcon }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6">
      {iconPaths[name]}
    </svg>
  );
}

function isActive(pathname: string, item: NavItem) {
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  if (item.exact) return pathname === item.href;
  return under(item.href) || (item.alsoActive ?? []).some(under);
}

function navItemsFor(pathname: string, nav: NavContext): NavItem[] {
  return buildNavItems(currentEventId(pathname, nav), { isAdmin: nav.isAdmin });
}

/** Side navigation on laptops. */
export function SideNav({ nav }: { nav: NavContext }) {
  const pathname = usePathname();
  const items = navItemsFor(pathname, nav);
  return (
    <nav aria-label="Main" className="hidden w-56 shrink-0 border-r border-rosy/30 bg-ivory px-3 py-6 md:block">
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const active = isActive(pathname, item);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-11 items-center gap-3 rounded-md px-3 text-sm font-medium text-plum hover:bg-chablis",
                  active && "bg-chablis",
                )}
              >
                <Icon name={item.icon} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Bottom tab bar on phones (DES-5: large tap targets). */
export function BottomNav({ nav }: { nav: NavContext }) {
  const pathname = usePathname();
  const items = navItemsFor(pathname, nav);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-rosy/30 bg-ivory pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="flex">
        {items.filter((item) => !item.desktopOnly).map((item) => {
          const active = isActive(pathname, item);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-cloak",
                  active && "text-plum",
                )}
              >
                <Icon name={item.icon} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
