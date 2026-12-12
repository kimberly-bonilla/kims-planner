import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

const future = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
const day = (days: number) => future(days).slice(0, 10);

/** What the Stripe webhook does, through the service role. */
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

async function createEvent(user: TestUser, name: string, date: string): Promise<string> {
  const { data, error } = await user.client
    .from("events")
    .insert({ name, type: "wedding", event_date: date, currency: "cad" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

describe.skipIf(!hasLocalSupabase)("read-only extra events after Premium ends (Slice 13b)", () => {
  let a: TestUser;
  let b: TestUser;
  let soon: string;
  let far: string;

  const editable = async (user: TestUser, eventId: string) =>
    (await user.client.rpc("is_event_editable", { target_event_id: eventId })).data;
  const kept = async (user: TestUser) => (await user.client.rpc("my_kept_event")).data;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    await setSubscription(a.id, "active", future(30));
    far = await createEvent(a, "Far wedding", day(400));
    soon = await createEvent(a, "Soon shower", day(20));
    for (const eventId of [soon, far]) {
      const { error } = await a.client.from("guests").insert({ event_id: eventId, name: "Amara Okafor" });
      if (error) throw error;
    }
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
  });

  it("with Premium every event is editable", async () => {
    expect(await editable(a, soon)).toBe(true);
    expect(await editable(a, far)).toBe(true);
  });

  it("after Premium ends only the soonest upcoming event stays editable", async () => {
    await setSubscription(a.id, "canceled", future(-5));
    expect(await kept(a)).toBe(soon);
    expect(await editable(a, soon)).toBe(true);
    expect(await editable(a, far)).toBe(false);
  });

  it("the read-only event can be read but not changed", async () => {
    expect((await a.client.from("guests").select("name").eq("event_id", far)).data).toEqual([{ name: "Amara Okafor" }]);

    const insert = await a.client.from("guests").insert({ event_id: far, name: "New guest" });
    expect(insert.error?.code).toBe("42501");
    const update = await a.client.from("guests").update({ name: "Changed" }).eq("event_id", far).select();
    expect(update.data).toEqual([]);
    const remove = await a.client.from("guests").delete().eq("event_id", far).select();
    expect(remove.data).toEqual([]);
    const event = await a.client.from("events").update({ name: "Renamed" }).eq("id", far).select();
    expect(event.data).toEqual([]);
    const task = await a.client.from("tasks").insert({ event_id: far, title: "Book a DJ" });
    expect(task.error?.code).toBe("42501");

    // The kept event still works
    expect((await a.client.from("guests").update({ name: "Amara O." }).eq("event_id", soon).select()).data).toHaveLength(1);
  });

  it("the automatic choice doesn't move when the kept event's date changes", async () => {
    expect((await a.client.from("events").update({ event_date: day(-1) }).eq("id", soon).select()).data).toHaveLength(1);
    expect(await kept(a)).toBe(soon);
    expect(await editable(a, far)).toBe(false);
  });

  it("the user can choose a different event once every 30 days", async () => {
    // Clients can't set the columns directly
    expect((await a.client.from("profiles").update({ kept_event_id: far }).eq("id", a.id)).error).not.toBeNull();

    expect((await a.client.rpc("choose_kept_event", { target_event_id: far })).error).toBeNull();
    expect(await editable(a, far)).toBe(true);
    expect(await editable(a, soon)).toBe(false);

    const again = await a.client.rpc("choose_kept_event", { target_event_id: soon });
    expect(again.error?.message).toContain("kept_event_locked");
    expect(await kept(a)).toBe(far);
  });

  it("nobody can choose or edit someone else's event", async () => {
    expect((await b.client.rpc("choose_kept_event", { target_event_id: far })).error?.message).toContain("event_not_found");
    expect(await editable(b, far)).toBe(false);
  });

  it("Premium again makes every event editable", async () => {
    await setSubscription(a.id, "active", future(30));
    expect(await editable(a, soon)).toBe(true);
    expect(await editable(a, far)).toBe(true);
  });
});
