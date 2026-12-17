export type NavIcon = "home" | "guests" | "budget" | "vendors" | "checklist" | "calendar" | "event" | "account" | "admin";

export type NavItem = {
  href: string;
  label: string;
  icon: NavIcon;
  exact?: boolean;
  /**
   * Leave out of the phone tab bar (it has room for six). Account is still
   * one tap away in the user menu at the top of every page.
   */
  desktopOnly?: boolean;
  /** Other pages that also highlight this item (e.g. My vendors under Vendors). */
  alsoActive?: string[];
};

/**
 * Main navigation for the current event.
 * Without an event, only the pages that don't need one show.
 */
export function buildNavItems(eventId: string | null, options: { isAdmin?: boolean } = {}): NavItem[] {
  const vendors: NavItem = { href: "/app/vendors", label: "Vendors", icon: "vendors" };
  const account: NavItem = { href: "/app/settings/account", label: "Account", icon: "account" };
  // Admins only (VND-4). On phones it lives in the user menu instead.
  const admin: NavItem[] = options.isAdmin
    ? [{ href: "/app/admin/vendors", label: "Vendor admin", icon: "admin", desktopOnly: true }]
    : [];
  if (!eventId) {
    return [{ href: "/app", label: "Home", icon: "home", exact: true }, vendors, account, ...admin];
  }
  const base = `/app/events/${eventId}`;
  return [
    { href: base, label: "Home", icon: "home", exact: true },
    { href: `${base}/guests`, label: "Guests", icon: "guests" },
    { href: `${base}/budget`, label: "Budget", icon: "budget" },
    { href: `${base}/checklist`, label: "Checklist", icon: "checklist" },
    { href: `${base}/calendar`, label: "Calendar", icon: "calendar" },
    { ...vendors, alsoActive: [`${base}/vendors`, `${base}/inquiries`, `${base}/hub`] },
    // On phones the tab bar is full (six items); the dashboard's "Edit event details" button links here.
    { href: `${base}/settings`, label: "Event details", icon: "event", desktopOnly: true },
    { ...account, desktopOnly: true },
    ...admin,
  ];
}

/** What the nav needs to work out the current event in the browser. */
export type NavContext = {
  /** The user's events, so a URL can only select one of their own. */
  eventIds: string[];
  /** The event picked in the switcher (or the oldest), for pages outside any event. */
  fallbackEventId: string | null;
  isAdmin: boolean;
};

/**
 * The event whose page is open, else the fallback. Keeps the nav on the event
 * the user is looking at, e.g. after following a notification to another event.
 */
export function currentEventId(pathname: string, nav: Pick<NavContext, "eventIds" | "fallbackEventId">): string | null {
  const match = /^\/app\/events\/([0-9a-f-]{36})(?:\/|$)/.exec(pathname);
  const id = match?.[1];
  return id && nav.eventIds.includes(id) ? id : nav.fallbackEventId;
}
