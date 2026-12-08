import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildStarterTasks, STARTER_TASKS } from "@kims-planner/core";
import { adminClient, anonClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

async function createEvent(user: TestUser, name: string) {
  const { data, error } = await user.client
    .from("events")
    .insert({ name, type: "birthday_party", event_date: "2028-06-15", currency: "cad" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

const seed = (user: TestUser, eventId: string, tasks: unknown = buildStarterTasks("2028-06-15")) =>
  user.client.rpc("seed_starter_tasks", { target_event_id: eventId, starter_tasks: tasks });

describe.skipIf(!hasLocalSupabase)("checklist tasks (CHK-1 to CHK-3, NFR-3)", () => {
  let a: TestUser;
  let b: TestUser;
  let aEvent: string;
  let bEvent: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    aEvent = await createEvent(a, "Alice's 30th");
    bEvent = await createEvent(b, "Bob's party");
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
  });

  it("adds the starter checklist once, even to a birthday party (CHK-1)", async () => {
    const first = await seed(a, aEvent);
    expect(first.error).toBeNull();
    expect(first.data).toBe(STARTER_TASKS.length);

    const again = await seed(a, aEvent);
    expect(again.data).toBe(0);

    const { data } = await a.client.from("tasks").select("title, source, done, due_date").eq("event_id", aEvent);
    expect(data).toHaveLength(STARTER_TASKS.length);
    expect(data?.every((t) => t.source === "starter" && t.done === false && t.due_date !== null)).toBe(true);
    expect(data?.some((t) => t.title === "Shop for the wedding dress")).toBe(true);
  });

  it("lets the owner rename, re-date, tick off and delete tasks (CHK-2, CHK-3)", async () => {
    const { data: dress } = await a.client
      .from("tasks")
      .select("id")
      .eq("event_id", aEvent)
      .eq("title", "Shop for the wedding dress")
      .single();
    const { error } = await a.client
      .from("tasks")
      .update({ title: "Shop for the birthday girl dress", due_date: null, done: true })
      .eq("id", dress!.id);
    expect(error).toBeNull();
    const { data } = await adminClient().from("tasks").select("title, due_date, done").eq("id", dress!.id).single();
    expect(data).toEqual({ title: "Shop for the birthday girl dress", due_date: null, done: true });

    const added = await a.client
      .from("tasks")
      .insert({ event_id: aEvent, title: "Order balloons", due_date: "2028-06-01" })
      .select("id, source")
      .single();
    expect(added.data?.source).toBe("custom");
    await a.client.from("tasks").delete().eq("id", added.data!.id);
    expect((await adminClient().from("tasks").select("id").eq("id", added.data!.id)).data).toEqual([]);
  });

  it("hides tasks from other users and signed-out visitors", async () => {
    expect((await b.client.from("tasks").select("id").eq("event_id", aEvent)).data).toEqual([]);
    expect((await anonClient().from("tasks").select("id")).data ?? []).toEqual([]);
  });

  it("does not let another user seed, add, edit or delete tasks on someone else's event", async () => {
    expect((await seed(b, aEvent)).error).not.toBeNull();
    expect((await b.client.from("tasks").insert({ event_id: aEvent, title: "Intruder" })).error).not.toBeNull();
    await b.client.from("tasks").update({ title: "Hacked" }).eq("event_id", aEvent);
    await b.client.from("tasks").delete().eq("event_id", aEvent);
    const { data } = await adminClient().from("tasks").select("title").eq("event_id", aEvent);
    expect(data).toHaveLength(STARTER_TASKS.length);
    expect(data?.some((t) => t.title === "Hacked")).toBe(false);
  });

  it("keeps source, order, the seeded flag and the event fixed for clients", async () => {
    const { data: one } = await a.client.from("tasks").select("id").eq("event_id", aEvent).limit(1).single();
    expect((await a.client.from("tasks").insert({ event_id: aEvent, title: "x", source: "starter" })).error).not.toBeNull();
    expect((await a.client.from("tasks").update({ sort_order: 99 }).eq("id", one!.id)).error).not.toBeNull();
    expect((await a.client.from("tasks").update({ event_id: bEvent }).eq("id", one!.id)).error).not.toBeNull();
    expect((await a.client.from("events").update({ checklist_seeded_at: null }).eq("id", aEvent)).error).not.toBeNull();
  });

  it("rejects bad starter lists and invalid tasks without adding anything", async () => {
    for (const bad of [{}, [], [{ title: "", due_date: null }], [{ title: "x", due_date: "2028-02-30" }]]) {
      expect((await seed(b, bEvent, bad)).error).not.toBeNull();
    }
    expect((await b.client.from("tasks").select("id").eq("event_id", bEvent)).data).toEqual([]);
    const { data: event } = await b.client.from("events").select("checklist_seeded_at").eq("id", bEvent).single();
    expect(event?.checklist_seeded_at).toBeNull();

    const badRows: Record<string, unknown>[] = [
      { event_id: bEvent, title: "" },
      { event_id: bEvent, title: "x".repeat(201) },
      { event_id: bEvent, title: "x", due_date: "2101-01-01" },
    ];
    for (const row of badRows) {
      expect((await b.client.from("tasks").insert(row)).error).not.toBeNull();
    }
  });

  it("doesn't bring the starter list back after every task is deleted", async () => {
    await a.client.from("tasks").delete().eq("event_id", aEvent);
    expect((await seed(a, aEvent)).data).toBe(0);
    expect((await a.client.from("tasks").select("id").eq("event_id", aEvent)).data).toEqual([]);
  });
});
