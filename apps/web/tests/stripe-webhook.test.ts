import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import type { StripeSubscriptionLike } from "@kims-planner/core";
import { handleStripeWebhook, processStripeEvent, type StripeEventLike, type WebhookDeps } from "@/lib/billing/stripe-webhook";

// Stripe's own signature code, with a made-up key: no network calls.
const stripe = new Stripe("sk_test_fake_for_tests");
const SECRET = "whsec_test_secret";

const subscription = (overrides: Partial<StripeSubscriptionLike> = {}): StripeSubscriptionLike => ({
  id: "sub_1",
  status: "trialing",
  customer: "cus_1",
  cancel_at_period_end: false,
  trial_end: 1_805_000_000,
  metadata: { user_id: "user-1" },
  items: { data: [{ current_period_end: 1_805_000_000, price: { id: "price_x", currency: "cad", recurring: { interval: "month" } } }] },
  ...overrides,
});

function fakeDeps(overrides: Partial<WebhookDeps> = {}) {
  const processed = new Set<string>();
  const deps: WebhookDeps = {
    verify: async (payload, signature) =>
      (await stripe.webhooks.constructEventAsync(payload, signature, SECRET)) as unknown as StripeEventLike,
    retrieveSubscription: vi.fn(async () => subscription()),
    findUserByCustomer: vi.fn(async () => null),
    applySubscription: vi.fn(async () => {}),
    beginEvent: vi.fn(async (id: string) => {
      if (processed.has(id)) return false;
      processed.add(id);
      return true;
    }),
    finishEvent: vi.fn(async (id: string, error: string | null) => {
      if (error) processed.delete(id);
    }),
    ...overrides,
  };
  return deps;
}

function signed(event: object) {
  const payload = JSON.stringify(event);
  return { payload, signature: stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }) };
}

const event = (type: string, object: Record<string, unknown>, id = "evt_1") => ({ id, type, object: "event", data: { object } });

describe("handleStripeWebhook", () => {
  it("rejects a missing or forged signature without touching the database", async () => {
    const deps = fakeDeps();
    const { payload } = signed(event("customer.subscription.updated", { id: "sub_1" }));
    expect((await handleStripeWebhook(payload, null, deps)).status).toBe(400);
    const forged = stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_wrong" });
    expect((await handleStripeWebhook(payload, forged, deps)).status).toBe(400);
    expect(deps.beginEvent).not.toHaveBeenCalled();
    expect(deps.applySubscription).not.toHaveBeenCalled();
  });

  it("applies a subscription update once, even when Stripe sends it twice", async () => {
    const deps = fakeDeps();
    const { payload, signature } = signed(event("customer.subscription.updated", { id: "sub_1" }));

    const first = await handleStripeWebhook(payload, signature, deps);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ received: true, result: "applied" });

    const second = await handleStripeWebhook(payload, signature, deps);
    expect(await second.json()).toEqual({ received: true, duplicate: true });

    expect(deps.retrieveSubscription).toHaveBeenCalledWith("sub_1");
    expect(deps.applySubscription).toHaveBeenCalledTimes(1);
    expect(deps.applySubscription).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({ status: "trialing", currency: "cad", interval: "month", subscriptionId: "sub_1" }),
    );
    expect(deps.finishEvent).toHaveBeenCalledWith("evt_1", null);
  });

  it("records a failure and returns 500 so Stripe retries", async () => {
    const deps = fakeDeps({ applySubscription: vi.fn(async () => Promise.reject(new Error("database down"))) });
    const { payload, signature } = signed(event("customer.subscription.deleted", { id: "sub_1" }));
    const res = await handleStripeWebhook(payload, signature, deps);
    expect(res.status).toBe(500);
    expect(deps.finishEvent).toHaveBeenCalledWith("evt_1", "database down");
  });

  it("ignores event types it doesn't handle", async () => {
    const deps = fakeDeps();
    const { payload, signature } = signed(event("customer.created", { id: "cus_1" }));
    expect(await (await handleStripeWebhook(payload, signature, deps)).json()).toEqual({ received: true, ignored: true });
    expect(deps.beginEvent).not.toHaveBeenCalled();
  });
});

describe("processStripeEvent", () => {
  it("checkout completed: uses the session's subscription and user", async () => {
    const deps = fakeDeps({ retrieveSubscription: vi.fn(async () => subscription({ metadata: {} })) });
    await processStripeEvent(
      event("checkout.session.completed", { mode: "subscription", subscription: "sub_9", client_reference_id: "user-7" }),
      deps,
    );
    expect(deps.retrieveSubscription).toHaveBeenCalledWith("sub_9");
    expect(deps.applySubscription).toHaveBeenCalledWith("user-7", expect.objectContaining({ subscriptionId: "sub_1" }));
  });

  it("a one-off checkout (no subscription) is ignored", async () => {
    const deps = fakeDeps();
    expect(await processStripeEvent(event("checkout.session.completed", { mode: "payment" }), deps)).toBe("ignored");
  });

  it("payment failed: finds the subscription on new and old invoice shapes", async () => {
    const deps = fakeDeps({ retrieveSubscription: vi.fn(async () => subscription({ status: "past_due" })) });
    await processStripeEvent(event("invoice.payment_failed", { parent: { subscription_details: { subscription: "sub_new" } } }), deps);
    await processStripeEvent(event("invoice.payment_failed", { subscription: "sub_old" }), deps);
    expect(deps.retrieveSubscription).toHaveBeenNthCalledWith(1, "sub_new");
    expect(deps.retrieveSubscription).toHaveBeenNthCalledWith(2, "sub_old");
    expect(deps.applySubscription).toHaveBeenLastCalledWith("user-1", expect.objectContaining({ status: "past_due" }));
  });

  it("falls back to the customer's saved user, and fails loudly when there is none", async () => {
    const noUser = subscription({ metadata: {} });
    const found = fakeDeps({ retrieveSubscription: vi.fn(async () => noUser), findUserByCustomer: vi.fn(async () => "user-3") });
    await processStripeEvent(event("customer.subscription.updated", { id: "sub_1" }), found);
    expect(found.applySubscription).toHaveBeenCalledWith("user-3", expect.anything());

    const missing = fakeDeps({ retrieveSubscription: vi.fn(async () => noUser) });
    await expect(processStripeEvent(event("customer.subscription.updated", { id: "sub_1" }), missing)).rejects.toThrow(
      "No user found for Stripe customer cus_1",
    );
  });
});
