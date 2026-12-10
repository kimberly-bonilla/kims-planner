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

async function saveVendor(user: TestUser, eventId: string, vendorId: string) {
  const { data, error } = await user.client.from("saved_vendors").insert({ event_id: eventId, vendor_id: vendorId }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

const appointment = (eventId: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  event_id: eventId,
  title: "Cake tasting",
  kind: "vendor_consultation",
  starts_on: "2028-03-12",
  start_time: "14:30",
  time_zone: "America/Toronto",
  ...extra,
});

describe.skipIf(!hasLocalSupabase)("appointments (CAL-1 to CAL-3, NFR-3)", () => {
  let a: TestUser;
  let b: TestUser;
  let aEvent: string;
  let bEvent: string;
  let vendorId: string;
  let aSaved: string;
  let bSaved: string;
  let aAppointment: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    aEvent = await createEvent(a, "Alice's wedding");
    bEvent = await createEvent(b, "Bob's wedding");
    const { data: vendor, error } = await adminClient()
      .from("vendors")
      .insert({ business_name: "Calendar Test Bakery", category: "bakers", city: "Halifax", contact_email: "cal@example.com" })
      .select("id")
      .single();
    if (error) throw error;
    vendorId = vendor.id;
    aSaved = await saveVendor(a, aEvent, vendorId);
    bSaved = await saveVendor(b, bEvent, vendorId);
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    if (vendorId) await adminClient().from("vendors").delete().eq("id", vendorId);
  });

  it("lets the owner add an appointment with a time and a saved vendor", async () => {
    const { data, error } = await a.client
      .from("appointments")
      .insert(appointment(aEvent, { saved_vendor_id: aSaved }))
      .select("id, kind, start_time, saved_vendor_id")
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ kind: "vendor_consultation", start_time: "14:30:00", saved_vendor_id: aSaved });
    aAppointment = data!.id;

    const allDay = await a.client
      .from("appointments")
      .insert({ event_id: aEvent, title: "Venue walk-through", starts_on: "2028-03-13", time_zone: "UTC" })
      .select("kind, start_time")
      .single();
    expect(allDay.data).toEqual({ kind: "appointment", start_time: null });
  });

  it("lets the owner edit and delete appointments", async () => {
    const { error } = await a.client
      .from("appointments")
      .update({ title: "Final cake tasting", start_time: null, kind: "deadline", starts_on: "2028-03-20" })
      .eq("id", aAppointment);
    expect(error).toBeNull();
    const { data } = await adminClient().from("appointments").select("title, start_time, kind, starts_on").eq("id", aAppointment).single();
    expect(data).toEqual({ title: "Final cake tasting", start_time: null, kind: "deadline", starts_on: "2028-03-20" });

    const extra = await a.client.from("appointments").insert(appointment(aEvent)).select("id").single();
    await a.client.from("appointments").delete().eq("id", extra.data!.id);
    expect((await adminClient().from("appointments").select("id").eq("id", extra.data!.id)).data).toEqual([]);
  });

  it("hides appointments from other users and signed-out visitors", async () => {
    expect((await b.client.from("appointments").select("id").eq("event_id", aEvent)).data).toEqual([]);
    expect((await anonClient().from("appointments").select("id")).data ?? []).toEqual([]);
  });

  it("does not let another user add, edit or delete appointments on someone else's event", async () => {
    expect((await b.client.from("appointments").insert(appointment(aEvent))).error).not.toBeNull();
    await b.client.from("appointments").update({ title: "Hacked" }).eq("id", aAppointment);
    await b.client.from("appointments").delete().eq("id", aAppointment);
    const { data } = await adminClient().from("appointments").select("title").eq("id", aAppointment).single();
    expect(data?.title).toBe("Final cake tasting");
  });

  it("only links vendors saved to the same event, and keeps appointments on their event", async () => {
    expect((await a.client.from("appointments").insert(appointment(aEvent, { saved_vendor_id: bSaved }))).error).not.toBeNull();
    expect((await a.client.from("appointments").update({ saved_vendor_id: bSaved }).eq("id", aAppointment)).error).not.toBeNull();
    expect((await a.client.from("appointments").update({ event_id: bEvent }).eq("id", aAppointment)).error).not.toBeNull();
  });

  it("rejects invalid values at the database level", async () => {
    const bad = [
      { title: "" },
      { title: "x".repeat(121) },
      { kind: "party" },
      { starts_on: "2101-01-01" },
      { start_time: "14:30:15" },
      { time_zone: "" },
      { time_zone: "America/Toronto; drop table" },
      { notes: "n".repeat(1001) },
    ];
    for (const extra of bad) expect((await a.client.from("appointments").insert(appointment(aEvent, extra))).error).not.toBeNull();
  });

  it("keeps the appointment but clears the link when the saved vendor is removed", async () => {
    const { data } = await a.client
      .from("appointments")
      .insert(appointment(aEvent, { saved_vendor_id: aSaved }))
      .select("id")
      .single();
    await a.client.from("saved_vendors").delete().eq("id", aSaved);
    const after = await adminClient().from("appointments").select("saved_vendor_id, event_id").eq("id", data!.id).single();
    expect(after.data).toEqual({ saved_vendor_id: null, event_id: aEvent });
  });
});
