import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_DAILY_LIMITS } from "@kims-planner/core";
import { adminClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();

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

describe.skipIf(!hasLocalSupabase)("AI usage limit and approving inquiry emails (Slice 15)", () => {
  let a: TestUser;
  let b: TestUser;
  let vendorId: string;
  let inquiryId: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    const { data: vendor, error } = await adminClient()
      .from("vendors")
      .insert({ business_name: `IT Baker ${randomUUID().slice(0, 6)}`, category: "bakers", city: "Toronto", contact_email: "baker@example.com" })
      .select("id")
      .single();
    if (error) throw error;
    vendorId = vendor.id;
    const { data: event } = await a.client.from("events").insert({ name: "Wedding", type: "wedding", event_date: "2028-06-15", currency: "cad" }).select("id").single();
    const { data: saved } = await a.client.from("saved_vendors").insert({ event_id: event!.id, vendor_id: vendorId }).select("id").single();
    await setSubscription(a.id, "active", future(30));
    const { data, error: createError } = await a.client.rpc("create_inquiry", { target_event_id: event!.id, saved_vendor_ids: [saved!.id] });
    if (createError) throw createError;
    inquiryId = data as string;
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    if (vendorId) await adminClient().from("vendors").delete().eq("id", vendorId);
  });

  it("allows the daily number of AI drafts, then refuses, matching the app's limit", async () => {
    const limit = AI_DAILY_LIMITS.inquiry_draft;
    const results = await Promise.all(Array.from({ length: limit + 3 }, () => a.client.rpc("use_ai_quota", { usage_kind: "inquiry_draft" })));
    expect(results.filter((r) => r.data === true)).toHaveLength(limit);
    const { data } = await a.client.from("ai_usage").select("count").single();
    expect(data?.count).toBe(limit);
  });

  it("only the server can give a use back, and users can't change their count", async () => {
    const { error } = await a.client.rpc("refund_ai_quota", { target_user_id: a.id, usage_kind: "inquiry_draft" });
    expect(error).not.toBeNull();
    const { data: updated } = await a.client.from("ai_usage").update({ count: 0 }).eq("user_id", a.id).select();
    expect(updated ?? []).toHaveLength(0);

    await adminClient().rpc("refund_ai_quota", { target_user_id: a.id, usage_kind: "inquiry_draft" });
    expect((await a.client.rpc("use_ai_quota", { usage_kind: "inquiry_draft" })).data).toBe(true);
    expect((await a.client.rpc("use_ai_quota", { usage_kind: "inquiry_draft" })).data).toBe(false);
    expect((await b.client.from("ai_usage").select("count")).data).toEqual([]);
  });

  it("the owner edits the draft email; others can't", async () => {
    const { data } = await a.client.from("inquiries").update({ draft_email_subject: "AI subject", draft_email_body: "AI body" }).eq("id", inquiryId).select("id");
    expect(data).toHaveLength(1);
    const { data: other } = await b.client.from("inquiries").update({ draft_email_body: "x" }).eq("id", inquiryId).select("id");
    expect(other ?? []).toHaveLength(0);
    const { error } = await a.client.from("inquiries").update({ approved_email_body: "x" }).eq("id", inquiryId);
    expect(error).not.toBeNull();
  });

  it("approving stores the user's text and locks the inquiry", async () => {
    expect((await b.client.rpc("approve_inquiry", { target_inquiry_id: inquiryId, subject: "S", body: "B" })).error?.message).toContain("inquiry_not_allowed");
    expect((await a.client.rpc("approve_inquiry", { target_inquiry_id: inquiryId, subject: " ", body: "B" })).error?.message).toContain("inquiry_email_invalid");

    const { error } = await a.client.rpc("approve_inquiry", { target_inquiry_id: inquiryId, subject: " Edited subject ", body: "Edited body\n" });
    expect(error).toBeNull();
    const { data } = await a.client.from("inquiries").select("status, approved_email_subject, approved_email_body").eq("id", inquiryId).single();
    expect(data).toEqual({ status: "approved", approved_email_subject: "Edited subject", approved_email_body: "Edited body" });

    const { data: edit } = await a.client.from("inquiries").update({ draft_email_body: "later" }).eq("id", inquiryId).select("id");
    expect(edit ?? []).toHaveLength(0);
    expect((await a.client.rpc("approve_inquiry", { target_inquiry_id: inquiryId, subject: "Again", body: "Again" })).error?.message).toContain("inquiry_not_allowed");
    // Nothing is sent yet.
    const { data: vendors } = await a.client.from("inquiry_vendors").select("send_status").eq("inquiry_id", inquiryId);
    expect(vendors).toEqual([{ send_status: "pending" }]);
  });
});
