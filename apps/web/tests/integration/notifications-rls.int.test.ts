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

describe.skipIf(!hasLocalSupabase)("notifications (NTF-1, NFR-3)", () => {
  let a: TestUser;
  let b: TestUser;
  let aEvent: string;
  let guest: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    aEvent = await createEvent(a, "Alice's wedding");
    const { data, error } = await a.client.from("guests").insert({ event_id: aEvent, name: "Amara Okafor" }).select("id").single();
    if (error) throw error;
    guest = data.id;
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
  });

  const mine = async (user: TestUser) =>
    (await user.client.from("notifications").select("id, type, title, body, link, read_at").order("created_at")).data ?? [];

  it("creates one RSVP notification for the event owner when an RSVP changes", async () => {
    expect(await mine(a)).toEqual([]);
    await a.client.from("guests").update({ rsvp_status: "declined" }).eq("id", guest);
    const list = await mine(a);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      type: "rsvp_update",
      title: "Amara Okafor declined",
      body: "Alice's wedding",
      link: `/app/events/${aEvent}/guests`,
      read_at: null,
    });
  });

  it("doesn't notify when the RSVP stays the same", async () => {
    await a.client.from("guests").update({ rsvp_status: "declined", notes: "Sends regrets" }).eq("id", guest);
    await a.client.from("guests").update({ name: "Amara O." }).eq("id", guest);
    expect(await mine(a)).toHaveLength(1);
    await a.client.from("guests").update({ rsvp_status: "attending" }).eq("id", guest);
    expect((await mine(a)).map((n) => n.title)).toEqual(["Amara Okafor declined", "Amara O. is attending"]);
  });

  it("hides notifications from other users and signed-out visitors", async () => {
    expect(await mine(b)).toEqual([]);
    expect((await anonClient().from("notifications").select("id")).data ?? []).toEqual([]);
    await b.client.from("notifications").update({ read_at: new Date().toISOString() }).neq("id", "00000000-0000-0000-0000-000000000000");
    expect((await mine(a)).every((n) => n.read_at === null)).toBe(true);
  });

  it("lets users mark their own notifications read, and nothing else", async () => {
    const first = (await mine(a))[0]!;
    const ok = await a.client.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", first.id).select("id");
    expect(ok.data).toHaveLength(1);
    expect((await mine(a)).filter((n) => n.read_at === null)).toHaveLength(1);

    expect((await a.client.from("notifications").update({ title: "Changed" }).eq("id", first.id)).error).not.toBeNull();
    expect((await a.client.from("notifications").update({ user_id: b.id }).eq("id", first.id)).error).not.toBeNull();
    expect(
      (await a.client.from("notifications").insert({ user_id: a.id, type: "rsvp_update", title: "Fake" })).error,
    ).not.toBeNull();

    await a.client.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    expect((await mine(a)).filter((n) => n.read_at === null)).toHaveLength(0);
  });

  it("only lets the server create notifications, with links inside the app", async () => {
    const args = (link: string | null) => ({
      target_user_id: b.id,
      target_event_id: null,
      kind: "vendor_reply",
      notification_title: "Sweet Layers replied",
      notification_body: null,
      notification_link: link,
    });
    expect((await a.client.rpc("notify_user", args("/app/notifications"))).error).not.toBeNull();
    expect((await adminClient().rpc("notify_user", args("/app/notifications"))).error).toBeNull();
    expect((await adminClient().rpc("notify_user", args("https://evil.example"))).error).not.toBeNull();
    expect((await mine(b)).map((n) => n.title)).toEqual(["Sweet Layers replied"]);
  });

  it("lets users delete their own notifications, and only theirs", async () => {
    const [mineB] = await mine(b);
    // A can't delete B's: RLS hides it, so nothing is deleted.
    expect((await a.client.from("notifications").delete().eq("id", mineB!.id).select("id")).data).toEqual([]);
    expect(await mine(b)).toHaveLength(1);
    expect((await b.client.from("notifications").delete().eq("id", mineB!.id).select("id")).data).toHaveLength(1);
    expect(await mine(b)).toEqual([]);
    expect((await anonClient().from("notifications").delete().neq("id", "00000000-0000-0000-0000-000000000000")).error).not.toBeNull();
  });

  it("removes an event's notifications with the event", async () => {
    expect(await mine(a)).toHaveLength(2);
    // Users can't delete events yet (account deletion, Slice 26), so delete it as the server would.
    const { error } = await adminClient().from("events").delete().eq("id", aEvent);
    expect(error).toBeNull();
    expect(await mine(a)).toEqual([]);
  });
});
