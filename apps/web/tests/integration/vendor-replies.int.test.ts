import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
type Claimed = { inquiry_vendor_id: string; vendor_email: string; reply_token: string };
type Reply = { message_id: string; inserted: boolean; owner_id: string; vendor_name: string; notification_id: string | null };

const reply = (token: string, providerId: string, text = "Yes, June 15 works.") =>
  adminClient().rpc("record_vendor_reply", {
    token,
    provider_id: providerId,
    sender_email: "hello@sweetlayers.example.com",
    sender_name: "Maria",
    recipient_email: `reply+${token}@reply.kimsplanner.test`,
    message_subject: "Re: Cake for June 15",
    reply_text: text,
    full_text: `${text}\n\nOn Tue, Jordan wrote:\n> Hello`,
    message_html: null,
    rfc_message_id: "<abc@mail.example.com>",
    received_at: new Date().toISOString(),
  });

describe.skipIf(!hasLocalSupabase)("vendor replies (Slice 17)", () => {
  let a: TestUser;
  let b: TestUser;
  let eventId: string;
  let savedId: string;
  let vendorId: string;
  let claimed: Claimed;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    const { data: vendor, error } = await adminClient()
      .from("vendors")
      .insert({ business_name: `IT Reply Baker ${randomUUID().slice(0, 6)}`, category: "bakers", city: "Toronto", contact_email: "r1@example.com" })
      .select("id")
      .single();
    if (error) throw error;
    vendorId = vendor.id;
    const { data: event } = await a.client.from("events").insert({ name: "Our Wedding", type: "wedding", event_date: "2028-06-15", currency: "cad" }).select("id").single();
    eventId = event!.id;
    const { data: saved } = await a.client.from("saved_vendors").insert({ event_id: eventId, vendor_id: vendorId }).select("id").single();
    savedId = saved!.id;
    await adminClient().rpc("apply_stripe_subscription", {
      target_user_id: a.id,
      customer_id: `cus_${a.id.slice(0, 8)}`,
      subscription_id: `sub_${a.id.slice(0, 8)}`,
      new_status: "active",
      new_interval: "month",
      new_currency: "cad",
      new_trial_end: null,
      new_period_end: future(30),
      new_cancel_at_period_end: false,
    });
    const { data: id } = await a.client.rpc("create_inquiry", { target_event_id: eventId, saved_vendor_ids: [savedId] });
    await a.client.rpc("approve_inquiry", { target_inquiry_id: id, subject: "Cake for June 15", body: "Hello" });
    claimed = ((await a.client.rpc("start_inquiry_send", { target_inquiry_id: id })).data as Claimed[])[0]!;
    await adminClient().rpc("record_vendor_send", {
      target_inquiry_vendor_id: claimed.inquiry_vendor_id,
      succeeded: true,
      provider_id: `out-${randomUUID()}`,
      failure: null,
      from_address: "outreach@kimsplanner.test",
      to_address: "r1@example.com",
      message_subject: "Cake for June 15",
      message_body: "Hello",
    });
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    if (vendorId) await adminClient().from("vendors").delete().eq("id", vendorId);
  });

  it("only the server records replies", async () => {
    const args = { token: claimed.reply_token, provider_id: "x", sender_email: "a", sender_name: null, recipient_email: "b", message_subject: "c", reply_text: "d", full_text: "d", message_html: null, rfc_message_id: null, received_at: null };
    expect((await a.client.rpc("record_vendor_reply", args)).error).not.toBeNull();
  });

  it("a reply joins the conversation once, marks the vendor Replied and notifies only the owner", async () => {
    const providerId = `in-${randomUUID()}`;
    const [first, second] = await Promise.all([reply(claimed.reply_token, providerId), reply(claimed.reply_token, providerId)]);
    const rows = [first, second].flatMap((r) => (r.data as Reply[] | null) ?? []);
    expect(rows.filter((r) => r.inserted)).toHaveLength(1);
    expect(rows[0]!.owner_id).toBe(a.id);

    const { data: messages } = await a.client.from("messages").select("direction, body_text, from_name").eq("inquiry_vendor_id", claimed.inquiry_vendor_id).order("sent_or_received_at");
    expect(messages).toEqual([
      { direction: "outbound", body_text: "Hello", from_name: null },
      { direction: "inbound", body_text: "Yes, June 15 works.", from_name: "Maria" },
    ]);
    expect((await a.client.from("saved_vendors").select("status").eq("id", savedId).single()).data?.status).toBe("replied");
    const { data: notes } = await a.client.from("notifications").select("type, title, link").eq("type", "vendor_reply");
    expect(notes).toHaveLength(1);
    expect(notes![0]!.link).toBe(`/app/events/${eventId}/hub?conversation=${claimed.inquiry_vendor_id}`);
    expect((await b.client.from("messages").select("id")).data).toEqual([]);
    expect((await b.client.from("notifications").select("id")).data).toEqual([]);
  });

  it("an unknown token records nothing", async () => {
    const { data, error } = await reply("0".repeat(32), `in-${randomUUID()}`);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("vendors' files are private to the owner", async () => {
    const { data } = await reply(claimed.reply_token, `in-${randomUUID()}`, "Here's our menu.");
    const messageId = (data as Reply[])[0]!.message_id;
    const path = `${a.id}/${messageId}/1-menu.pdf`;
    const upload = await adminClient().storage.from("message-attachments").upload(path, Buffer.from("%PDF-1.4 menu"), { contentType: "application/pdf" });
    expect(upload.error).toBeNull();
    await adminClient().from("message_attachments").insert({ message_id: messageId, storage_path: path, filename: "menu.pdf", content_type: "application/pdf", size_bytes: 13 });

    expect((await a.client.from("message_attachments").select("filename").eq("message_id", messageId)).data).toEqual([{ filename: "menu.pdf" }]);
    expect((await a.client.storage.from("message-attachments").download(path)).error).toBeNull();
    expect((await b.client.from("message_attachments").select("id")).data).toEqual([]);
    expect((await b.client.storage.from("message-attachments").download(path)).data).toBeNull();
    expect((await a.client.storage.from("message-attachments").upload(`${a.id}/${messageId}/2-x.pdf`, Buffer.from("x"))).error).not.toBeNull();
    expect((await a.client.from("inbound_failures").select("id")).error).not.toBeNull();
  });

  it("the hub counts unread replies until the owner reads them (Slice 18)", async () => {
    const id = claimed.inquiry_vendor_id;
    const { data } = await reply(claimed.reply_token, `in-${randomUUID()}`, "One more thing.");
    const messageId = (data as Reply[])[0]!.message_id;
    const summary = async () => (await a.client.from("conversation_summaries").select("id, status, last_preview, last_direction, unread_count").eq("event_id", eventId)).data;
    const { count } = await a.client.from("messages").select("id", { count: "exact", head: true }).eq("inquiry_vendor_id", id).eq("direction", "inbound");
    expect(await summary()).toEqual([{ id, status: "replied", last_preview: "One more thing.", last_direction: "inbound", unread_count: count }]);
    expect((await b.client.from("conversation_summaries").select("id")).data).toEqual([]);

    const { data: newest } = await a.client.from("messages").select("created_at").eq("id", messageId).single();
    const args = { target_inquiry_vendor_id: id, up_to: newest!.created_at as string };
    expect((await b.client.rpc("mark_conversation_read", args)).data).toBe(false);
    expect((await summary())![0]!.unread_count).toBe(count);
    expect((await a.client.rpc("mark_conversation_read", args)).data).toBe(true);
    expect((await summary())![0]!.unread_count).toBe(0);
    const { data: unread } = await a.client.from("notifications").select("id").eq("type", "vendor_reply").is("read_at", null);
    expect(unread).toEqual([]);
    expect((await a.client.from("inquiry_vendors").update({ last_read_at: null }).eq("id", id)).error).not.toBeNull();
  });

  it("a hub reply is saved once, can fail and be retried (Slice 18b)", async () => {
    const id = claimed.inquiry_vendor_id;
    const messageId = randomUUID();
    const args = { target_inquiry_vendor_id: id, new_message_id: messageId, reply_body: "Could we come for a tasting?" };
    expect((await b.client.rpc("start_hub_reply", args)).error?.message).toContain("hub_reply_not_allowed");

    // The same reply twice at once is claimed once.
    const both = await Promise.all([a.client.rpc("start_hub_reply", args), a.client.rpc("start_hub_reply", args)]);
    expect(both.map((r) => r.error)).toEqual([null, null]);
    const rows = both.flatMap((r) => r.data as Record<string, unknown>[]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ message_id: messageId, to_email: "hello@sweetlayers.example.com", reply_token: claimed.reply_token, subject: "Re: Cake for June 15", in_reply_to: "<abc@mail.example.com>" });

    const result = { target_message_id: messageId, succeeded: false, provider_id: null, from_address: "outreach@kimsplanner.test" };
    expect((await a.client.rpc("record_hub_reply", result)).error).not.toBeNull();
    const status = async () => (await a.client.from("messages").select("send_status").eq("id", messageId).single()).data?.send_status;
    expect((await adminClient().rpc("record_hub_reply", result)).error).toBeNull();
    expect(await status()).toBe("failed");
    expect((await b.client.rpc("start_hub_reply_retry", { target_message_id: messageId })).error).not.toBeNull();
    expect((await a.client.rpc("start_hub_reply_retry", { target_message_id: messageId })).data).toHaveLength(1);
    await adminClient().rpc("record_hub_reply", { ...result, succeeded: true, provider_id: `out-${randomUUID()}` });
    expect(await status()).toBe("sent");
    expect((await a.client.from("saved_vendors").select("status").eq("id", savedId).single()).data?.status).toBe("replied");
  });

  it("comparison notes save field by field, only for the owner (Slice 19)", async () => {
    const save = (user: TestUser, changes: Record<string, string>) => user.client.rpc("save_comparison_notes", { target_saved_vendor_id: savedId, ...changes });
    expect((await save(b, { new_price: "$1" })).error?.code).toBe("42501");
    // Two tabs saving different fields at once keep both.
    const both = await Promise.all([save(a, { new_price: "$450" }), save(a, { new_notes: "Lovely" })]);
    expect(both.map((r) => r.error)).toEqual([null, null]);

    // The same queries the pages use.
    const { data: own, error } = await a.client.from("comparison_notes").select("price, availability, notes, saved_vendor:saved_vendors!inner(event_id)").eq("saved_vendor.event_id", eventId);
    expect(error).toBeNull();
    expect(own).toEqual([{ price: "$450", availability: "", notes: "Lovely", saved_vendor: { event_id: eventId } }]);
    const { data: thread } = await a.client.from("inquiry_vendors").select("saved_vendor:saved_vendors(id, comparison_notes(price))").eq("id", claimed.inquiry_vendor_id).single();
    expect(thread).toEqual({ saved_vendor: { id: savedId, comparison_notes: { price: "$450" } } });
    expect((await b.client.from("comparison_notes").select("price")).data).toEqual([]);
    const { data: summary } = await a.client.from("conversation_summaries").select("saved_vendor_id, message_count, last_reply_at").eq("id", claimed.inquiry_vendor_id).single();
    expect(summary!.saved_vendor_id).toBe(savedId);
    expect(summary!.message_count).toBeGreaterThan(1);
    expect(summary!.last_reply_at).not.toBeNull();
  });

  it("owners delete a conversation, then its inquiry (Slice 18c)", async () => {
    const id = claimed.inquiry_vendor_id;
    const count = async () => (await adminClient().from("messages").select("id", { count: "exact", head: true }).eq("inquiry_vendor_id", id)).count;
    expect((await b.client.rpc("delete_conversation", { target_inquiry_vendor_id: id })).error).not.toBeNull();
    expect(await count()).toBeGreaterThan(0);
    const deleted = await a.client.rpc("delete_conversation", { target_inquiry_vendor_id: id });
    expect(deleted.error).toBeNull();
    expect((deleted.data as { storage_path: string }[]).map((f) => f.storage_path)).toEqual([expect.stringMatching(/\/1-menu\.pdf$/)]);
    expect(await count()).toBe(0);

    // The vendor can still reply, which starts it again.
    await reply(claimed.reply_token, `in-${randomUUID()}`, "Hello again.");
    expect((await a.client.from("conversation_summaries").select("last_preview").eq("event_id", eventId)).data).toEqual([{ last_preview: "Hello again." }]);

    const { data: row } = await a.client.from("inquiry_vendors").select("inquiry_id").eq("id", id).single();
    const args = { target_inquiry_id: row!.inquiry_id as string };
    expect((await b.client.rpc("delete_inquiry", args)).error).not.toBeNull();
    expect((await a.client.rpc("delete_inquiry", args)).error).toBeNull();
    expect((await a.client.from("inquiries").select("id")).data).toEqual([]);
    expect(await count()).toBe(0);
    expect((await a.client.from("saved_vendors").select("id").eq("id", savedId)).data).toHaveLength(1);
  });
});
