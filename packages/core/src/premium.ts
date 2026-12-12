import { formatMoney, type Currency } from "./money";

/** Premium (PRM-1, PRM-2). Matches public.is_premium() and public.max_events_for() in the database. */
export const PREMIUM_EVENT_LIMIT = 1000;
export const TRIAL_DAYS = 3;

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

/** Premium prices in cents (founder decisions, Dec 10-11 2026). Stripe holds the real prices; these are for display. */
export const PLAN_PRICES: Record<Currency, Record<BillingInterval, number>> = {
  usd: { month: 999, year: 9900 },
  cad: { month: 999, year: 9900 },
};

export function parseBillingInterval(value: unknown): BillingInterval {
  return value === "year" ? "year" : "month";
}

/** "US$9.99" / "CA$99". Whole amounts drop the cents. */
export function formatPlanPrice(currency: Currency, interval: BillingInterval): string {
  const cents = PLAN_PRICES[currency][interval];
  const text = formatMoney(cents, currency);
  return cents % 100 === 0 ? text.replace(/\.00$/, "") : text;
}

/** How much a year costs less than twelve months, rounded down: 17 for both currencies. */
export function yearlySavingsPercent(currency: Currency): number {
  const { month, year } = PLAN_PRICES[currency];
  return Math.floor((1 - year / (month * 12)) * 100);
}

export const SUBSCRIPTION_STATUSES = [
  "none",
  "incomplete",
  "incomplete_expired",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type SubscriptionSnapshot = {
  status: string;
  current_period_end: string | null;
  trial_end?: string | null;
  cancel_at_period_end?: boolean;
  price_interval?: string | null;
  currency?: string | null;
  has_used_trial?: boolean;
};

const GRACE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Trialing, active, or a payment being retried. A period that ended more than
 * 3 days ago doesn't count, in case a webhook was missed.
 */
export function isPremium(sub: SubscriptionSnapshot | null | undefined, now: Date): boolean {
  if (!sub || !["trialing", "active", "past_due"].includes(sub.status)) return false;
  if (!sub.current_period_end) return true;
  return new Date(sub.current_period_end).getTime() > now.getTime() - GRACE_MS;
}

export function eventLimitFor(premium: boolean): number {
  return premium ? PREMIUM_EVENT_LIMIT : 1;
}

export type PlanSummary =
  | { plan: "free" }
  | { plan: "trial"; endsOn: string | null }
  | { plan: "premium"; renewsOn: string | null }
  | { plan: "canceling"; endsOn: string | null }
  | { plan: "past_due" };

/** What the billing page says about a subscription. Dates are "YYYY-MM-DD" in UTC. */
export function summarizePlan(sub: SubscriptionSnapshot | null | undefined, now: Date): PlanSummary {
  if (!isPremium(sub, now) || !sub) return { plan: "free" };
  const day = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 10) : null);
  if (sub.status === "past_due") return { plan: "past_due" };
  if (sub.cancel_at_period_end) return { plan: "canceling", endsOn: day(sub.current_period_end) };
  if (sub.status === "trialing") return { plan: "trial", endsOn: day(sub.trial_end ?? sub.current_period_end) };
  return { plan: "premium", renewsOn: day(sub.current_period_end) };
}

/** The shape of a Stripe Subscription this app reads (kept free of the Stripe SDK so it's testable). */
export type StripeSubscriptionLike = {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end: boolean;
  /** Set when Stripe has scheduled the end (newer API versions use this instead of cancel_at_period_end). */
  cancel_at?: number | null;
  trial_end: number | null;
  metadata?: Record<string, string> | null;
  /** Older API versions only; newer ones keep it on each item. */
  current_period_end?: number | null;
  items: {
    data: {
      current_period_end?: number | null;
      price: { id: string; currency: string; recurring: { interval: string } | null };
    }[];
  };
};

export type SubscriptionUpdate = {
  customerId: string;
  subscriptionId: string;
  userId: string | null;
  status: SubscriptionStatus;
  interval: BillingInterval | null;
  currency: Currency | null;
  trialEnd: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

const iso = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000).toISOString() : null);

/** Turns a Stripe subscription into the values public.apply_stripe_subscription() stores. */
export function subscriptionUpdateFromStripe(sub: StripeSubscriptionLike): SubscriptionUpdate {
  const item = sub.items.data[0];
  const interval = item?.price.recurring?.interval;
  const currency = item?.price.currency?.toLowerCase();
  const status = (SUBSCRIPTION_STATUSES as readonly string[]).includes(sub.status) ? (sub.status as SubscriptionStatus) : "incomplete";
  return {
    customerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    subscriptionId: sub.id,
    userId: sub.metadata?.user_id || null,
    status,
    interval: interval === "month" || interval === "year" ? interval : null,
    currency: currency === "usd" || currency === "cad" ? currency : null,
    trialEnd: iso(sub.trial_end),
    currentPeriodEnd: iso(item?.current_period_end ?? sub.current_period_end),
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end || sub.cancel_at),
  };
}

// ---------------------------------------------------------------------------
// Read-only events after Premium ends (Slice 13b)
// ---------------------------------------------------------------------------

/** How often a user without Premium can choose a different event to keep editing. */
export const KEPT_EVENT_CHANGE_DAYS = 30;

/** Shown when a change is refused because the event is read-only. */
export const READ_ONLY_EVENT_MESSAGE =
  "This event is read-only on the free plan. Get Premium again, or choose it as the event you keep editing.";

/**
 * Whether the signed-in user can change an event: with Premium every event,
 * otherwise only the kept one. Matches public.is_event_editable, which
 * enforces it in the database.
 */
export function canEditEvent(eventId: string, access: { premium: boolean; keptEventId: string | null }): boolean {
  return access.premium || access.keptEventId === eventId;
}

/**
 * When the user may choose a different kept event, or null if they can now.
 * chosenAt is null when they never chose (an automatic default doesn't count).
 * Matches the 30-day rule in public.choose_kept_event.
 */
export function keptEventChangeAvailableOn(chosenAt: string | Date | null, now: Date): Date | null {
  if (!chosenAt) return null;
  const chosen = new Date(chosenAt);
  if (Number.isNaN(chosen.getTime())) return null;
  const available = new Date(chosen.getTime() + KEPT_EVENT_CHANGE_DAYS * 86_400_000);
  return available > now ? available : null;
}
