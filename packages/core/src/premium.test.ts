import { describe, expect, it } from "vitest";
import { canCreateEvent } from "./events";
import {
  KEPT_EVENT_CHANGE_DAYS,
  canEditEvent,
  keptEventChangeAvailableOn,
  PREMIUM_EVENT_LIMIT,
  eventLimitFor,
  formatPlanPrice,
  isPremium,
  parseBillingInterval,
  subscriptionUpdateFromStripe,
  summarizePlan,
  yearlySavingsPercent,
  type StripeSubscriptionLike,
} from "./premium";

const now = new Date("2027-03-10T12:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 864e5).toISOString();

describe("prices", () => {
  it("formats the four plan prices", () => {
    expect(formatPlanPrice("usd", "month")).toBe("US$9.99");
    expect(formatPlanPrice("usd", "year")).toBe("US$99");
    expect(formatPlanPrice("cad", "month")).toBe("CA$9.99");
    expect(formatPlanPrice("cad", "year")).toBe("CA$99");
  });
  it("works out the yearly saving", () => {
    expect(yearlySavingsPercent("usd")).toBe(17);
    expect(yearlySavingsPercent("cad")).toBe(17);
  });
  it("defaults the interval to monthly", () => {
    expect(parseBillingInterval("year")).toBe("year");
    expect(parseBillingInterval("week")).toBe("month");
    expect(parseBillingInterval(undefined)).toBe("month");
  });
});

describe("isPremium", () => {
  it("is false without a paid subscription", () => {
    expect(isPremium(null, now)).toBe(false);
    for (const status of ["none", "incomplete", "incomplete_expired", "canceled", "unpaid", "paused"]) {
      expect(isPremium({ status, current_period_end: days(10) }, now)).toBe(false);
    }
  });
  it("is true while trialing, active, or retrying a payment", () => {
    for (const status of ["trialing", "active", "past_due"]) {
      expect(isPremium({ status, current_period_end: days(10) }, now)).toBe(true);
    }
  });
  it("allows 3 days after the period ends, in case a webhook was missed", () => {
    expect(isPremium({ status: "active", current_period_end: days(-2.9) }, now)).toBe(true);
    expect(isPremium({ status: "active", current_period_end: days(-3.1) }, now)).toBe(false);
    expect(isPremium({ status: "active", current_period_end: null }, now)).toBe(true);
  });
  it("raises the event limit", () => {
    expect(eventLimitFor(false)).toBe(1);
    expect(eventLimitFor(true)).toBe(PREMIUM_EVENT_LIMIT);
    expect(canCreateEvent(1, eventLimitFor(false))).toBe(false);
    expect(canCreateEvent(5, eventLimitFor(true))).toBe(true);
  });
});

describe("summarizePlan", () => {
  it("describes each state", () => {
    expect(summarizePlan(null, now)).toEqual({ plan: "free" });
    expect(summarizePlan({ status: "canceled", current_period_end: days(5) }, now)).toEqual({ plan: "free" });
    expect(summarizePlan({ status: "trialing", trial_end: "2027-03-13T12:00:00Z", current_period_end: "2027-03-13T12:00:00Z" }, now)).toEqual({
      plan: "trial",
      endsOn: "2027-03-13",
    });
    expect(summarizePlan({ status: "active", current_period_end: "2027-04-10T12:00:00Z" }, now)).toEqual({
      plan: "premium",
      renewsOn: "2027-04-10",
    });
    expect(summarizePlan({ status: "active", cancel_at_period_end: true, current_period_end: "2027-04-10T12:00:00Z" }, now)).toEqual({
      plan: "canceling",
      endsOn: "2027-04-10",
    });
    expect(summarizePlan({ status: "past_due", current_period_end: days(1) }, now)).toEqual({ plan: "past_due" });
  });
});

describe("subscriptionUpdateFromStripe", () => {
  const base: StripeSubscriptionLike = {
    id: "sub_123",
    status: "trialing",
    customer: "cus_123",
    cancel_at_period_end: false,
    trial_end: 1_805_000_000,
    metadata: { user_id: "user-1" },
    items: { data: [{ current_period_end: 1_805_000_000, price: { id: "price_cad_m", currency: "cad", recurring: { interval: "month" } } }] },
  };

  it("maps a trialing CAD monthly subscription", () => {
    expect(subscriptionUpdateFromStripe(base)).toEqual({
      customerId: "cus_123",
      subscriptionId: "sub_123",
      userId: "user-1",
      status: "trialing",
      interval: "month",
      currency: "cad",
      trialEnd: "2027-03-14T04:53:20.000Z",
      currentPeriodEnd: "2027-03-14T04:53:20.000Z",
      cancelAtPeriodEnd: false,
    });
  });

  it("reads the period end from older API versions, and an expanded customer", () => {
    const old = { ...base, customer: { id: "cus_9" }, current_period_end: 1_805_000_000, items: { data: [{ price: { id: "p", currency: "USD", recurring: { interval: "year" } } }] } };
    const u = subscriptionUpdateFromStripe(old);
    expect([u.customerId, u.currency, u.interval, u.currentPeriodEnd]).toEqual(["cus_9", "usd", "year", "2027-03-14T04:53:20.000Z"]);
  });

  it("handles scheduled cancellation, unknown values and missing metadata", () => {
    const u = subscriptionUpdateFromStripe({
      ...base,
      status: "something_new",
      cancel_at: 1_805_000_000,
      trial_end: null,
      metadata: {},
      items: { data: [{ price: { id: "p", currency: "eur", recurring: { interval: "week" } } }] },
    });
    expect(u).toMatchObject({ status: "incomplete", cancelAtPeriodEnd: true, trialEnd: null, userId: null, currency: null, interval: null });
  });
});

describe("read-only events", () => {
  it("Premium can edit every event; otherwise only the kept one", () => {
    expect(canEditEvent("a", { premium: true, keptEventId: "b" })).toBe(true);
    expect(canEditEvent("a", { premium: false, keptEventId: "a" })).toBe(true);
    expect(canEditEvent("a", { premium: false, keptEventId: "b" })).toBe(false);
    expect(canEditEvent("a", { premium: false, keptEventId: null })).toBe(false);
  });

  it("a different kept event can be chosen once every 30 days", () => {
    const now = new Date("2027-01-31T12:00:00Z");
    expect(KEPT_EVENT_CHANGE_DAYS).toBe(30);
    expect(keptEventChangeAvailableOn(null, now)).toBeNull();
    expect(keptEventChangeAvailableOn("2027-01-20T12:00:00Z", now)?.toISOString()).toBe("2027-02-19T12:00:00.000Z");
    // Exactly 30 days ago: allowed again
    expect(keptEventChangeAvailableOn("2027-01-01T12:00:00Z", now)).toBeNull();
    expect(keptEventChangeAvailableOn("2026-12-01T00:00:00Z", now)).toBeNull();
    expect(keptEventChangeAvailableOn("not a date", now)).toBeNull();
  });
});
