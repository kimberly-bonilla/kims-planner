import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

const BUCKET = "inquiry-attachments";
const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
// A 1×1 JPEG.
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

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

describe.skipIf(!hasLocalSupabase)("inquiries and inquiry photos (Slice 14)", () => {
  let a: TestUser;
  let b: TestUser;
  let eventId: string;
  const vendorIds: string[] = [];
  const bakers: string[] = [];
  let florist: string;
  let inquiryId: string;

  const create = (user: TestUser, ids: string[], event = eventId) =>
    user.client.rpc("create_inquiry", { target_event_id: event, saved_vendor_ids: ids, details: { city: "Toronto" }, initial_questions: ["Are you available?"] });

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    const { data: vendors, error } = await adminClient()
      .from("vendors")
      .insert([
        ...[1, 2, 3].map((i) => ({ business_name: `IT Baker ${i} ${randomUUID().slice(0, 6)}`, category: "bakers", city: "Toronto", contact_email: `baker${i}@example.com` })),
        { business_name: `IT Florist ${randomUUID().slice(0, 6)}`, category: "florists", city: "Toronto", contact_email: "florist@example.com" },
      ])
      .select("id, category");
    if (error) throw error;
    vendorIds.push(...vendors.map((v) => v.id));

    const { data: event, error: eventError } = await a.client
      .from("events")
      .insert({ name: "Wedding", type: "wedding", event_date: "2028-06-15", currency: "cad" })
      .select("id")
      .single();
    if (eventError) throw eventError;
    eventId = event.id;
    for (const v of vendors) {
      const { data, error: saveError } = await a.client.from("saved_vendors").insert({ event_id: eventId, vendor_id: v.id }).select("id").single();
      if (saveError) throw saveError;
      if (v.category === "bakers") bakers.push(data.id);
      else florist = data.id;
    }
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    if (vendorIds.length) await adminClient().from("vendors").delete().in("id", vendorIds);
  });

  it("needs Premium to start an inquiry", async () => {
    const { error } = await create(a, bakers);
    expect(error?.message).toContain("inquiry_not_allowed");
  });

  it("creates one inquiry for several vendors in one category", async () => {
    await setSubscription(a.id, "active", future(30));
    const { data, error } = await create(a, bakers);
    expect(error).toBeNull();
    inquiryId = data as string;

    const { data: rows } = await a.client.from("inquiry_vendors").select("reply_token, send_status").eq("inquiry_id", inquiryId);
    expect(rows).toHaveLength(3);
    expect(new Set(rows!.map((r) => r.reply_token)).size).toBe(3);
    const { data: inquiry } = await a.client.from("inquiries").select("category, status, questions").eq("id", inquiryId).single();
    expect(inquiry).toEqual({ category: "bakers", status: "draft", questions: ["Are you available?"] });

    expect((await create(a, [bakers[0]!, florist])).error?.message).toContain("inquiry_mixed_categories");
    expect((await create(a, [])).error?.message).toContain("inquiry_vendor_count");
  });

  it("lets the owner edit the draft but not its status or vendors", async () => {
    const { data } = await a.client.from("inquiries").update({ notes: "Three tiers", questions: ["Do you deliver?"] }).eq("id", inquiryId).select("notes").single();
    expect(data?.notes).toBe("Three tiers");
    expect((await a.client.from("inquiries").update({ status: "sent" }).eq("id", inquiryId)).error).not.toBeNull();
    expect((await a.client.from("inquiries").insert({ event_id: eventId, category: "bakers" })).error).not.toBeNull();
    expect((await a.client.from("inquiry_vendors").insert({ inquiry_id: inquiryId, saved_vendor_id: florist })).error).not.toBeNull();
  });

  it("stores photos privately in the owner's folder", async () => {
    const path = `${a.id}/${inquiryId}/${randomUUID()}.jpg`;
    // The app's flow: a one-time upload link, then upload with its token.
    const { data: ticket, error: ticketError } = await a.client.storage.from(BUCKET).createSignedUploadUrl(path);
    expect(ticketError).toBeNull();
    const upload = await a.client.storage.from(BUCKET).uploadToSignedUrl(path, ticket!.token, JPEG, { contentType: "image/jpeg" });
    expect(upload.error).toBeNull();
    expect((await a.client.from("inquiry_attachments").insert({ inquiry_id: inquiryId, storage_path: path, kind: "photo" })).error).toBeNull();

    // The owner can view it; another user can't, even with the path.
    expect((await a.client.storage.from(BUCKET).createSignedUrl(path, 60)).data?.signedUrl).toBeTruthy();
    expect((await b.client.storage.from(BUCKET).download(path)).data).toBeNull();
    expect((await b.client.storage.from(BUCKET).createSignedUrl(path, 60)).data).toBeNull();
    expect((await b.client.from("inquiry_attachments").select("id")).data).toEqual([]);

    // Uploads elsewhere, or that aren't images, are refused.
    expect((await a.client.storage.from(BUCKET).upload(`${b.id}/${inquiryId}/x.jpg`, JPEG, { contentType: "image/jpeg" })).error).not.toBeNull();
    expect((await a.client.storage.from(BUCKET).upload(`${a.id}/${randomUUID()}/x.jpg`, JPEG, { contentType: "image/jpeg" })).error).not.toBeNull();
    expect((await a.client.storage.from(BUCKET).upload(`${a.id}/${inquiryId}/x.txt`, Buffer.from("hi"), { contentType: "text/plain" })).error).not.toBeNull();
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 1);
    expect((await a.client.storage.from(BUCKET).upload(`${a.id}/${inquiryId}/big.jpg`, big, { contentType: "image/jpeg" })).error).not.toBeNull();
  });

  it("allows at most 10 photos", async () => {
    for (let i = 0; i < 9; i++) {
      const { error } = await a.client.from("inquiry_attachments").insert({ inquiry_id: inquiryId, storage_path: `${a.id}/${inquiryId}/p${i}.jpg`, kind: "palette" });
      expect(error).toBeNull();
    }
    const eleventh = await a.client.from("inquiry_attachments").insert({ inquiry_id: inquiryId, storage_path: `${a.id}/${inquiryId}/p10.jpg` });
    expect(eleventh.error?.message).toContain("inquiry_attachment_limit");
    const upload = await a.client.storage.from(BUCKET).upload(`${a.id}/${inquiryId}/p10.jpg`, JPEG, { contentType: "image/jpeg" });
    expect(upload.error).not.toBeNull();
  });

  it("keeps other users out", async () => {
    await setSubscription(b.id, "active", future(30));
    expect((await b.client.from("inquiries").select("id")).data).toEqual([]);
    expect((await b.client.from("inquiry_vendors").select("id")).data).toEqual([]);
    expect((await create(b, bakers)).error?.message).toContain("inquiry_not_allowed");
    expect((await b.client.from("inquiries").update({ notes: "x" }).eq("id", inquiryId).select("id")).data).toEqual([]);
    expect((await b.client.from("inquiries").delete().eq("id", inquiryId).select("id")).data).toEqual([]);
  });

  it("keeps drafts readable but frozen after Premium ends", async () => {
    await setSubscription(a.id, "canceled", future(-10));
    expect((await a.client.from("inquiries").select("notes").eq("id", inquiryId).single()).data?.notes).toBe("Three tiers");
    expect((await a.client.from("inquiries").update({ notes: "x" }).eq("id", inquiryId).select("id")).data).toEqual([]);
    expect((await a.client.storage.from(BUCKET).upload(`${a.id}/${inquiryId}/late.jpg`, JPEG, { contentType: "image/jpeg" })).error).not.toBeNull();
    expect((await create(a, [florist])).error?.message).toContain("inquiry_not_allowed");
  });

  it("deletes a draft with its vendors and photos", async () => {
    await setSubscription(a.id, "active", future(30));
    const { data: files } = await a.client.storage.from(BUCKET).list(`${a.id}/${inquiryId}`);
    expect(files?.length).toBe(1);
    expect((await a.client.storage.from(BUCKET).remove(files!.map((f) => `${a.id}/${inquiryId}/${f.name}`))).error).toBeNull();
    expect((await a.client.from("inquiries").delete().eq("id", inquiryId).select("id")).data).toHaveLength(1);
    const admin = adminClient();
    expect((await admin.from("inquiry_vendors").select("id").eq("inquiry_id", inquiryId)).data).toEqual([]);
    expect((await admin.from("inquiry_attachments").select("id").eq("inquiry_id", inquiryId)).data).toEqual([]);
  });
});
