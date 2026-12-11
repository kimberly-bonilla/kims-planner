import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

async function createEvent(user: TestUser, name: string) {
  return user.client.from("events").insert({ name, type: "wedding", event_date: "2028-06-15", currency: "cad" }).select("id").single();
}

const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();

/** What the Stripe webhook does, through the service role. */
async function applySubscription(userId: string, subscriptionId: string, status: string, periodEnd = future(30)) {
  const { error } = await adminClient().rpc("apply_stripe_subscription", {
    target_user_id: userId,
    customer_id: `cus_${userId.slice(0, 8)}`,
    subscription_id: subscriptionId,
    new_status: status,
    new_interval: "month",
    new_currency: "cad",
    new_trial_end: status === "trialing" ? future(3) : null,
    new_period_end: periodEnd,
    new_cancel_at_period_end: false,
  });
  if (error) throw error;
}

describe.skipIf(!hasLocalSupabase)("subscriptions and Premium event limit (PRM-2, INT-2, EVT-1)", () => {
  let a: TestUser;
  let b: TestUser;
  let firstEvent: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    const { data, error } = await createEvent(a, "Alice's wedding");
    if (error) throw error;
    firstEvent = data.id;
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
  });

  it("free users get one event", async () => {
    const { error } = await createEvent(a, "Second");
    expect(error?.message).toContain("event_limit_reached");
  });

  it("users can't write their own subscription or call the webhook functions", async () => {
    const insert = await a.client.from("subscriptions").insert({ user_id: a.id, status: "active" });
    expect(insert.error).not.toBeNull();
    const rpc = await a.client.rpc("apply_stripe_subscription", {
      target_user_id: a.id,
      customer_id: "cus_x",
      subscription_id: "sub_x",
      new_status: "active",
      new_interval: "month",
      new_currency: "usd",
      new_trial_end: null,
      new_period_end: null,
      new_cancel_at_period_end: false,
    });
    expect(rpc.error).not.toBeNull();
    expect((await a.client.rpc("begin_webhook_event", { event_id: "evt", event_source: "stripe", event_type: "t" })).error).not.toBeNull();
    expect((await a.client.from("webhook_events").select("id")).error).not.toBeNull();
    expect((await anonClient().from("subscriptions").select("user_id")).data ?? []).toEqual([]);
  });

  it("a trial grants unlimited events, visible only to its owner", async () => {
    await applySubscription(a.id, "sub_a1", "trialing");

    const own = await a.client.from("subscriptions").select("status, has_used_trial, currency, price_interval");
    expect(own.data).toEqual([{ status: "trialing", has_used_trial: true, currency: "cad", price_interval: "month" }]);
    expect((await b.client.from("subscriptions").select("user_id")).data).toEqual([]);

    expect((await createEvent(a, "Bridal shower")).error).toBeNull();
    expect((await createEvent(a, "Engagement party")).error).toBeNull();

    const update = await a.client.from("subscriptions").update({ status: "active" }).eq("user_id", a.id).select();
    expect(update.data ?? []).toEqual([]);
  });

  it("after cancelling, existing events stay but no new ones can be made", async () => {
    await applySubscription(a.id, "sub_a1", "canceled");
    expect((await createEvent(a, "Fourth")).error?.message).toContain("event_limit_reached");
    expect((await a.client.from("events").select("id")).data).toHaveLength(3);
  });

  it("a late event about an old subscription doesn't overwrite a newer one", async () => {
    await applySubscription(a.id, "sub_a2", "active");
    await applySubscription(a.id, "sub_a1", "canceled");
    const { data } = await adminClient().from("subscriptions").select("stripe_subscription_id, status").eq("user_id", a.id).single();
    expect(data).toEqual({ stripe_subscription_id: "sub_a2", status: "active" });
  });

  it("webhook deliveries are processed once, and failures can be retried", async () => {
    const admin = adminClient();
    const id = `evt_test_${Date.now()}`;
    const begin = async () => (await admin.rpc("begin_webhook_event", { event_id: id, event_source: "stripe", event_type: "customer.subscription.updated" })).data;

    expect(await begin()).toBe(true);
    expect(await begin()).toBe(false);
    await admin.rpc("finish_webhook_event", { event_id: id, failure: "boom" });
    expect((await admin.from("webhook_events").select("error, processed_at").eq("id", id).single()).data).toEqual({ error: "boom", processed_at: null });
    expect(await begin()).toBe(true);
    await admin.rpc("finish_webhook_event", { event_id: id, failure: null });
    expect(await begin()).toBe(false);
    await admin.from("webhook_events").delete().eq("id", id);
  });

  it("the active event must be the user's own", async () => {
    const own = await a.client.from("profiles").update({ active_event_id: firstEvent }).eq("id", a.id).select("active_event_id");
    expect(own.data).toEqual([{ active_event_id: firstEvent }]);

    const { data: bEvent, error } = await createEvent(b, "Bob's party");
    if (error) throw error;
    const other = await a.client.from("profiles").update({ active_event_id: bEvent.id }).eq("id", a.id);
    expect(other.error?.message).toContain("active_event_not_owned");
  });
});
