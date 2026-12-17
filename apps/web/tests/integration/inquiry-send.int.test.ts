import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEND_LIMITS } from "@kims-planner/core";
import { adminClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
type Claimed = { inquiry_vendor_id: string; vendor_email: string; reply_token: string };

async function setSubscription(userId: string, status: string, periodEnd: string) {
  const { error } = await adminClient().rpc("apply_stripe_subscription", {
    target_user_id: userId,
    customer_id: `cus_${userId.slice(0, 8)}`,
    subscription_id: `sub_${userId.slice(0, 8)}`,
    new_status: status,
    new_interval: "month",
    new_currency: "cad",
    new_trial_end: null,
    new_period_end: periodEnd,
    new_cancel_at_period_end: false,
  });
  if (error) throw error;
}

const record = (id: string, ok: boolean) =>
  adminClient().rpc("record_vendor_send", {
    target_inquiry_vendor_id: id,
    succeeded: ok,
    provider_id: ok ? `pm-${randomUUID()}` : null,
    failure: ok ? null : "Postmark said no",
    from_address: `"Alice via Kim's Planner" <outreach@kimsplanner.test>`,
    to_address: "vendor@example.com",
    message_subject: "Cake for June 15",
    message_body: "Hello",
  });

describe.skipIf(!hasLocalSupabase)("sending inquiries (Slice 16)", () => {
  let a: TestUser;
  let b: TestUser;
  let eventId: string;
  const vendorIds: string[] = [];
  const saved: string[] = [];

  const newApproved = async (ids: string[]) => {
    const { data: id, error } = await a.client.rpc("create_inquiry", { target_event_id: eventId, saved_vendor_ids: ids });
    if (error) throw error;
    const { error: approveError } = await a.client.rpc("approve_inquiry", { target_inquiry_id: id, subject: "Cake for June 15", body: "Hello" });
    if (approveError) throw approveError;
    return id as string;
  };

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    const { data: vendors, error } = await adminClient()
      .from("vendors")
      .insert([1, 2, 3].map((i) => ({ business_name: `IT Baker ${i} ${randomUUID().slice(0, 6)}`, category: "bakers", city: "Toronto", contact_email: `b${i}@example.com` })))
      .select("id");
    if (error) throw error;
    vendorIds.push(...vendors.map((v) => v.id));
    const { data: event } = await a.client.from("events").insert({ name: "Wedding", type: "wedding", event_date: "2028-06-15", currency: "cad" }).select("id").single();
    eventId = event!.id;
    for (const v of vendors) {
      const { data } = await a.client.from("saved_vendors").insert({ event_id: eventId, vendor_id: v.id }).select("id").single();
      saved.push(data!.id);
    }
    await setSubscription(a.id, "active", future(30));
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    if (vendorIds.length) await adminClient().from("vendors").delete().in("id", vendorIds);
  });

  it("two clicks at once send once", async () => {
    const id = await newApproved(saved.slice(0, 2));
    const [first, second] = await Promise.all([
      a.client.rpc("start_inquiry_send", { target_inquiry_id: id }),
      a.client.rpc("start_inquiry_send", { target_inquiry_id: id }),
    ]);
    const claimed = [first, second].flatMap((r) => (r.data as Claimed[] | null) ?? []);
    expect(claimed).toHaveLength(2);
    expect([first.error, second.error].filter(Boolean)).toHaveLength(1);
    expect(new Set(claimed.map((c) => c.reply_token)).size).toBe(2);

    expect((await b.client.rpc("start_inquiry_send", { target_inquiry_id: id })).error?.message).toContain("inquiry_not_allowed");
    expect((await a.client.rpc("record_vendor_send", { target_inquiry_vendor_id: claimed[0]!.inquiry_vendor_id, succeeded: true, provider_id: "x", failure: null, from_address: "a", to_address: "b", message_subject: "c", message_body: "d" })).error).not.toBeNull();

    // Recorded at the same moment, as the server does: the last one still settles the inquiry.
    const results = await Promise.all(claimed.map((c) => record(c.inquiry_vendor_id, true)));
    expect(results.map((r) => r.error)).toEqual([null, null]);
    const { data: inquiry } = await a.client.from("inquiries").select("status, sent_at").eq("id", id).single();
    expect(inquiry?.status).toBe("sent");
    expect(inquiry?.sent_at).not.toBeNull();
    const { data: statuses } = await a.client.from("saved_vendors").select("status").in("id", saved.slice(0, 2));
    expect(statuses!.map((s) => s.status)).toEqual(["contacted", "contacted"]);
    expect((await a.client.from("messages").select("id")).data).toHaveLength(2);
    expect((await b.client.from("messages").select("id")).data).toEqual([]);
  });

  it("a failure is refunded and can be retried", async () => {
    await adminClient().from("send_usage").delete().eq("user_id", a.id);
    const id = await newApproved([saved[2]!]);
    const claimed = (await a.client.rpc("start_inquiry_send", { target_inquiry_id: id })).data as Claimed[];
    await record(claimed[0]!.inquiry_vendor_id, false);
    const { data: usage } = await a.client.from("send_usage").select("kind, count").eq("kind", "vendor_emails_day").single();
    expect(usage?.count).toBe(0);
    expect((await a.client.from("inquiries").select("status").eq("id", id).single()).data?.status).toBe("approved");

    const retry = await a.client.rpc("start_vendor_retry", { target_inquiry_vendor_id: claimed[0]!.inquiry_vendor_id });
    expect(retry.error).toBeNull();
    await record(claimed[0]!.inquiry_vendor_id, true);
    expect((await a.client.from("inquiries").select("status").eq("id", id).single()).data?.status).toBe("sent");
  });

  it("enforces the daily limit, matching the app's", async () => {
    await adminClient().from("send_usage").delete().eq("user_id", a.id);
    await adminClient().from("send_usage").insert({ user_id: a.id, kind: "vendor_emails_day", period_start: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").toISOString(), count: SEND_LIMITS.vendorEmailsPerDay });
    const { data: vendor } = await adminClient().from("vendors").insert({ business_name: `IT Baker 4 ${randomUUID().slice(0, 6)}`, category: "bakers", city: "Toronto", contact_email: "b4@example.com" }).select("id").single();
    vendorIds.push(vendor!.id);
    const { data: s } = await a.client.from("saved_vendors").insert({ event_id: eventId, vendor_id: vendor!.id }).select("id").single();
    const id = await newApproved([s!.id]);
    expect((await a.client.rpc("start_inquiry_send", { target_inquiry_id: id })).error?.message).toContain("send_limit_day");
    expect((await a.client.from("inquiries").select("status").eq("id", id).single()).data?.status).toBe("approved");
  });

  it("removing a contacted vendor from My vendors keeps the conversation", async () => {
    await a.client.from("saved_vendors").delete().eq("id", saved[0]!);
    const { data } = await a.client.from("inquiry_vendors").select("saved_vendor_id, vendor_name, messages(subject)").eq("vendor_email", "b1@example.com");
    expect(data).toHaveLength(1);
    expect(data![0]!.saved_vendor_id).toBeNull();
    expect(data![0]!.vendor_name).toMatch(/^IT Baker 1/);
    expect(data![0]!.messages).toEqual([{ subject: "Cake for June 15" }]);
  });
});
