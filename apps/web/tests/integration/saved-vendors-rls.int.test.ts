import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

async function createEvent(user: TestUser, name: string) {
  const { data, error } = await user.client
    .from("events")
    .insert({ name, type: "wedding", event_date: "2028-06-15", currency: "cad" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

async function createVendor(name: string, isPublished = true) {
  const { data, error } = await adminClient()
    .from("vendors")
    .insert({ business_name: name, category: "bakers", city: "Halifax", is_published: isPublished })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

describe.skipIf(!hasLocalSupabase)("saved vendors (VND-3, VST-1, NFR-3)", () => {
  const tag = `zs${randomUUID().slice(0, 8)}`;
  let a: TestUser;
  let b: TestUser;
  let aEvent: string;
  let bEvent: string;
  let published: string;
  let hidden: string;
  let other: string;
  let aSaved: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    aEvent = await createEvent(a, "Alice's wedding");
    bEvent = await createEvent(b, "Bob's party");
    published = await createVendor(`Published ${tag}`);
    hidden = await createVendor(`Hidden ${tag}`, false);
    other = await createVendor(`Other ${tag}`);
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    await adminClient().from("vendors").delete().ilike("business_name", `%${tag}%`);
  });

  it("saves a vendor to the owner's event as Saved", async () => {
    const { data, error } = await a.client
      .from("saved_vendors")
      .insert({ event_id: aEvent, vendor_id: published })
      .select("id, status")
      .single();
    expect(error).toBeNull();
    expect(data?.status).toBe("saved");
    aSaved = data!.id;
  });

  it("refuses saving the same vendor twice to one event", async () => {
    const { error } = await a.client.from("saved_vendors").insert({ event_id: aEvent, vendor_id: published });
    expect(error?.code).toBe("23505");
  });

  it("refuses unpublished vendors and vendors that don't exist", async () => {
    expect((await a.client.from("saved_vendors").insert({ event_id: aEvent, vendor_id: hidden })).error).not.toBeNull();
    expect((await a.client.from("saved_vendors").insert({ event_id: aEvent, vendor_id: randomUUID() })).error).not.toBeNull();
  });

  it("moves a saved vendor through every status", async () => {
    for (const status of ["contacted", "replied", "confirmed", "saved"]) {
      const { data, error } = await a.client.from("saved_vendors").update({ status }).eq("id", aSaved).select("status").single();
      expect(error).toBeNull();
      expect(data?.status).toBe(status);
    }
    expect((await a.client.from("saved_vendors").update({ status: "booked" }).eq("id", aSaved)).error).not.toBeNull();
  });

  it("only lets the status change: not the event, the vendor, ids or timestamps", async () => {
    expect((await a.client.from("saved_vendors").update({ vendor_id: other }).eq("id", aSaved)).error).not.toBeNull();
    expect((await a.client.from("saved_vendors").update({ event_id: bEvent }).eq("id", aSaved)).error).not.toBeNull();
    expect((await a.client.from("saved_vendors").update({ created_at: "2000-01-01T00:00:00Z" }).eq("id", aSaved)).error).not.toBeNull();
    // A new row can't start past Saved.
    expect(
      (await a.client.from("saved_vendors").insert({ event_id: aEvent, vendor_id: other, status: "confirmed" })).error,
    ).not.toBeNull();
  });

  it("hides saved vendors from other users and signed-out visitors", async () => {
    expect((await b.client.from("saved_vendors").select("id").eq("id", aSaved)).data).toEqual([]);
    expect((await anonClient().from("saved_vendors").select("id")).data ?? []).toEqual([]);
  });

  it("does not let another user save to, change or remove from someone else's event", async () => {
    expect((await b.client.from("saved_vendors").insert({ event_id: aEvent, vendor_id: other })).error).not.toBeNull();
    await b.client.from("saved_vendors").update({ status: "confirmed" }).eq("id", aSaved);
    await b.client.from("saved_vendors").delete().eq("id", aSaved);
    const { data } = await adminClient().from("saved_vendors").select("status").eq("id", aSaved).single();
    expect(data?.status).toBe("saved");
  });

  it("keeps the row but hides the vendor's details once it's unpublished", async () => {
    await adminClient().from("vendors").update({ is_published: false }).eq("id", published);
    const { data } = await a.client
      .from("saved_vendors")
      .select("id, vendor:vendors(business_name)")
      .eq("id", aSaved)
      .single();
    expect(data).toEqual({ id: aSaved, vendor: null });
    await adminClient().from("vendors").update({ is_published: true }).eq("id", published);
  });

  it("removes saved vendors when the owner unsaves them, or when the vendor or event is deleted", async () => {
    const del = await a.client.from("saved_vendors").delete().eq("id", aSaved).select("id");
    expect(del.data).toHaveLength(1);

    const { data: again } = await a.client
      .from("saved_vendors")
      .insert({ event_id: aEvent, vendor_id: other })
      .select("id")
      .single();
    await adminClient().from("vendors").delete().eq("id", other);
    expect((await adminClient().from("saved_vendors").select("id").eq("id", again!.id)).data).toEqual([]);

    const { data: kept } = await b.client
      .from("saved_vendors")
      .insert({ event_id: bEvent, vendor_id: published })
      .select("id")
      .single();
    // Users can't delete events yet (Slice 26); the service role stands in.
    await adminClient().from("events").delete().eq("id", bEvent);
    expect((await adminClient().from("saved_vendors").select("id").eq("id", kept!.id)).data).toEqual([]);
  });
});
