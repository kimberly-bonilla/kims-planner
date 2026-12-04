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

describe.skipIf(!hasLocalSupabase)("budget (BUD-1 to BUD-4, NFR-3)", () => {
  let a: TestUser;
  let b: TestUser;
  let aEvent: string;
  let bEvent: string;
  let venue: string;
  let bCategory: string;
  let deposit: string;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    aEvent = await createEvent(a, "Alice's wedding");
    bEvent = await createEvent(b, "Bob's party");

    const cat = await a.client.from("budget_categories").insert({ event_id: aEvent, name: "Venue" }).select("id").single();
    if (cat.error) throw cat.error;
    venue = cat.data.id;
    const bCat = await b.client.from("budget_categories").insert({ event_id: bEvent, name: "Food" }).select("id").single();
    if (bCat.error) throw bCat.error;
    bCategory = bCat.data.id;

    const exp = await a.client
      .from("expenses")
      .insert({ event_id: aEvent, category_id: venue, description: "Deposit", estimated_cost: "5000.00", actual_cost: "0.29" })
      .select("id, estimated_cost, actual_cost")
      .single();
    if (exp.error) throw exp.error;
    deposit = exp.data.id;
    // numeric(12,2) keeps exact cents (no floating-point drift).
    expect(Number(exp.data.estimated_cost)).toBe(5000);
    expect(Number(exp.data.actual_cost)).toBe(0.29);
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
  });

  it("lets the owner read and update categories and expenses", async () => {
    expect((await a.client.from("budget_categories").select("name").eq("event_id", aEvent)).data).toEqual([{ name: "Venue" }]);
    const { error } = await a.client.from("expenses").update({ actual_cost: "5200.50" }).eq("id", deposit);
    expect(error).toBeNull();
    const { data } = await adminClient().from("expenses").select("actual_cost").eq("id", deposit).single();
    expect(Number(data?.actual_cost)).toBe(5200.5);
  });

  it("hides budgets from other users and signed-out visitors", async () => {
    expect((await b.client.from("budget_categories").select("id").eq("id", venue)).data).toEqual([]);
    expect((await b.client.from("expenses").select("id").eq("id", deposit)).data).toEqual([]);
    expect((await anonClient().from("expenses").select("id")).data ?? []).toEqual([]);
  });

  it("does not let another user add to, change or delete someone else's budget", async () => {
    expect((await b.client.from("budget_categories").insert({ event_id: aEvent, name: "Intruder" })).error).not.toBeNull();
    expect(
      (await b.client.from("expenses").insert({ event_id: aEvent, category_id: venue, description: "Intruder" })).error,
    ).not.toBeNull();
    await b.client.from("expenses").update({ description: "Hacked" }).eq("id", deposit);
    await b.client.from("budget_categories").delete().eq("id", venue);
    const { data } = await adminClient().from("expenses").select("description").eq("id", deposit).single();
    expect(data?.description).toBe("Deposit");
  });

  it("does not let an expense point at another event's category", async () => {
    // Bob owns bEvent and its category, but the expense claims Alice's event: blocked by RLS.
    expect(
      (await b.client.from("expenses").insert({ event_id: aEvent, category_id: bCategory, description: "Mixed" })).error,
    ).not.toBeNull();
    // Alice's expense can't be moved into Bob's category: the composite foreign key rejects it.
    const moved = await a.client.from("expenses").update({ category_id: bCategory }).eq("id", deposit);
    expect(moved.error).not.toBeNull();
  });

  it("rejects duplicate category names (any case) within an event, but allows them across events", async () => {
    expect((await a.client.from("budget_categories").insert({ event_id: aEvent, name: "venue" })).error?.code).toBe("23505");
    expect((await b.client.from("budget_categories").insert({ event_id: bEvent, name: "Venue" })).error).toBeNull();
  });

  it("rejects negative amounts, more than 2 decimals and empty descriptions", async () => {
    const bad: Record<string, unknown>[] = [
      { event_id: aEvent, category_id: venue, description: "Neg", estimated_cost: "-1" },
      { event_id: aEvent, category_id: venue, description: "" },
      { event_id: aEvent, category_id: venue, description: "Huge", actual_cost: "100000000000" },
    ];
    for (const row of bad) expect((await a.client.from("expenses").insert(row)).error).not.toBeNull();
    // numeric(12,2) rounds a third decimal rather than storing it.
    const r = await a.client
      .from("expenses")
      .insert({ event_id: aEvent, category_id: venue, description: "Rounded", estimated_cost: "1.005" })
      .select("id, estimated_cost")
      .single();
    expect(Number(r.data?.estimated_cost)).toBe(1.01);
    await a.client.from("expenses").delete().eq("id", r.data!.id);
  });

  it("does not let a category or expense be moved to another event", async () => {
    expect((await a.client.from("budget_categories").update({ event_id: bEvent }).eq("id", venue)).error).not.toBeNull();
    expect((await a.client.from("expenses").update({ event_id: bEvent }).eq("id", deposit)).error).not.toBeNull();
  });

  it("deletes a category's expenses with it", async () => {
    const cat = await a.client.from("budget_categories").insert({ event_id: aEvent, name: "Flowers" }).select("id").single();
    const exp = await a.client
      .from("expenses")
      .insert({ event_id: aEvent, category_id: cat.data!.id, description: "Bouquets" })
      .select("id")
      .single();
    await a.client.from("budget_categories").delete().eq("id", cat.data!.id);
    expect((await adminClient().from("expenses").select("id").eq("id", exp.data!.id)).data).toEqual([]);
  });
});
