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

describe.skipIf(!hasLocalSupabase)("guests (GST-1 to GST-4, NFR-3)", () => {
  let a: TestUser;
  let b: TestUser;
  let aEvent: string;
  let bEvent: string;
  let aGuest: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    aEvent = await createEvent(a, "Alice's wedding");
    bEvent = await createEvent(b, "Bob's party");
    const { data, error } = await a.client
      .from("guests")
      .insert({ event_id: aEvent, name: "Amara Okafor", email: "amara@example.com" })
      .select("id, rsvp_status")
      .single();
    if (error) throw error;
    aGuest = data.id;
    expect(data.rsvp_status).toBe("pending"); // GST-3 default
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
  });

  it("lets the event owner read, update and change the RSVP of their guests", async () => {
    expect((await a.client.from("guests").select("id").eq("event_id", aEvent)).data).toEqual([{ id: aGuest }]);
    const { error } = await a.client.from("guests").update({ rsvp_status: "attending", phone: "416 555 0199" }).eq("id", aGuest);
    expect(error).toBeNull();
    const { data } = await adminClient().from("guests").select("rsvp_status, phone").eq("id", aGuest).single();
    expect(data).toEqual({ rsvp_status: "attending", phone: "416 555 0199" });
  });

  it("hides guests from other users and signed-out visitors", async () => {
    expect((await b.client.from("guests").select("id").eq("id", aGuest)).data).toEqual([]);
    expect((await b.client.from("guests").select("id")).data).toEqual([]);
    expect((await anonClient().from("guests").select("id")).data ?? []).toEqual([]);
  });

  it("does not let another user add, edit or delete guests on someone else's event", async () => {
    expect((await b.client.from("guests").insert({ event_id: aEvent, name: "Intruder" })).error).not.toBeNull();
    await b.client.from("guests").update({ name: "Hacked" }).eq("id", aGuest);
    await b.client.from("guests").delete().eq("id", aGuest);
    const { data } = await adminClient().from("guests").select("name").eq("id", aGuest).single();
    expect(data?.name).toBe("Amara Okafor");
  });

  it("does not let a guest be moved to another event", async () => {
    const { error } = await a.client.from("guests").update({ event_id: bEvent }).eq("id", aGuest);
    expect(error).not.toBeNull();
    const { data } = await adminClient().from("guests").select("event_id").eq("id", aGuest).single();
    expect(data?.event_id).toBe(aEvent);
  });

  it("rejects invalid values at the database level", async () => {
    const bad: Record<string, unknown>[] = [
      { event_id: aEvent, name: "" },
      { event_id: aEvent, name: "X", email: "not-an-email" },
      { event_id: aEvent, name: "X", rsvp_status: "maybe" },
      { event_id: aEvent, name: "X", notes: "n".repeat(1001) },
    ];
    for (const row of bad) expect((await a.client.from("guests").insert(row)).error).not.toBeNull();
  });

  it("lets the owner delete a guest", async () => {
    const { data: created } = await a.client.from("guests").insert({ event_id: aEvent, name: "Temp" }).select("id").single();
    await a.client.from("guests").delete().eq("id", created!.id);
    expect((await adminClient().from("guests").select("id").eq("id", created!.id)).data).toEqual([]);
  });

  it("does not let users call is_event_owner when signed out", async () => {
    expect((await anonClient().rpc("is_event_owner", { target_event_id: aEvent })).error).not.toBeNull();
  });

  it("deletes an event's guests when the event's owner account is deleted", async () => {
    const c = await createSignedInUser("Carol Example");
    const cEvent = await createEvent(c, "Carol's shower");
    await c.client.from("guests").insert({ event_id: cEvent, name: "Dina" });
    await deleteUser(c);
    expect((await adminClient().from("guests").select("id").eq("event_id", cEvent)).data).toEqual([]);
  });
});
