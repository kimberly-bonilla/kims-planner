import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

async function createEvent(user: TestUser) {
  const { data, error } = await user.client
    .from("events")
    .insert({ name: "Confirm test", type: "wedding", event_date: "2028-06-15", currency: "cad" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

describe.skipIf(!hasLocalSupabase)("confirming a vendor (VST-2, BUD-4)", () => {
  const tag = `zc${randomUUID().slice(0, 8)}`;
  let a: TestUser;
  let b: TestUser;
  let event: string;
  let otherEvent: string;
  const vendorIds: string[] = [];

  async function vendor(name: string, category = "bakers") {
    const { data, error } = await adminClient()
      .from("vendors")
      .insert({
        business_name: `${name} ${tag}`,
        category,
        city: "Halifax",
        contact_email: "hello@example.com",
        phone: "902 555 0100",
        website: "https://example.com",
      })
      .select("id")
      .single();
    if (error) throw error;
    vendorIds.push(data.id);
    return data.id as string;
  }

  async function save(vendorId: string, eventId = event, user = a) {
    const { data, error } = await user.client
      .from("saved_vendors")
      .insert({ event_id: eventId, vendor_id: vendorId })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  async function category(name: string, eventId = event, user = a) {
    const { data, error } = await user.client.from("budget_categories").insert({ event_id: eventId, name }).select("id").single();
    if (error) throw error;
    return data.id as string;
  }

  async function expense(categoryId: string, description: string, actual: string | null = null) {
    const { data, error } = await a.client
      .from("expenses")
      .insert({ event_id: event, category_id: categoryId, description, actual_cost: actual })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  const confirm = (savedId: string, budgetCategory: string, create = false, user = a) =>
    user.client.rpc("confirm_saved_vendor", {
      target_saved_vendor_id: savedId,
      budget_category: budgetCategory,
      create_budget_line: create,
    });

  const expenseRow = async (id: string) =>
    (await adminClient().from("expenses").select("needs_price, source_saved_vendor_id, actual_cost").eq("id", id).single()).data;

  beforeAll(async () => {
    a = await createSignedInUser("Alice Example");
    b = await createSignedInUser("Bob Example");
    event = await createEvent(a);
    otherEvent = await createEvent(b);
  });

  afterAll(async () => {
    await deleteUser(a);
    await deleteUser(b);
    if (vendorIds.length) await adminClient().from("vendors").delete().in("id", vendorIds);
  });

  it("confirms, saves the vendor's details and flags the only unpriced line in the matching category", async () => {
    const saved = await save(await vendor("Sweet Layers"));
    const cake = await category("cake"); // case doesn't matter
    const line = await expense(cake, "Wedding cake");

    const { data, error } = await confirm(saved, "Cake");
    expect(error).toBeNull();
    expect(data).toBe("flagged");
    expect(await expenseRow(line)).toEqual({ needs_price: true, source_saved_vendor_id: saved, actual_cost: null });

    const { data: row } = await a.client.from("saved_vendors").select("status, confirmed_at, confirmed_snapshot").eq("id", saved).single();
    expect(row?.status).toBe("confirmed");
    expect(row?.confirmed_at).not.toBeNull();
    expect(row?.confirmed_snapshot).toEqual({
      business_name: `Sweet Layers ${tag}`,
      category: "bakers",
      city: "Halifax",
      contact_email: "hello@example.com",
      phone: "902 555 0100",
      website: "https://example.com",
    });

    // Entering the actual cost clears the flag. The price is never filled in for the user.
    await a.client.from("expenses").update({ actual_cost: "1250.00" }).eq("id", line);
    expect(await expenseRow(line)).toMatchObject({ needs_price: false, source_saved_vendor_id: saved });

    // Confirming again finds the same, already-priced line.
    expect((await confirm(saved, "Cake")).data).toBe("priced");
  });

  it("asks for a line when there's none (or several), then creates one on request", async () => {
    const florist = await save(await vendor("Bloom", "florists"));
    expect((await confirm(florist, "Flowers")).data).toBe("needs_line");
    // Still confirmed, even without a line.
    expect((await a.client.from("saved_vendors").select("status").eq("id", florist).single()).data?.status).toBe("confirmed");

    expect((await confirm(florist, "Flowers", true)).data).toBe("created");
    const { data: lines } = await a.client
      .from("expenses")
      .select("description, needs_price, category:budget_categories(name)")
      .eq("source_saved_vendor_id", florist);
    expect(lines).toEqual([{ description: `Bloom ${tag}`, needs_price: true, category: { name: "Flowers" } }]);

    // Two unpriced photography lines: no guessing which one.
    const photo = await category("Photography");
    await expense(photo, "Engagement shoot");
    await expense(photo, "Wedding day");
    const photographer = await save(await vendor("Snap", "photographers"));
    expect((await confirm(photographer, "Photography")).data).toBe("needs_line");
    expect((await confirm(photographer, "Photography", true)).data).toBe("created");
    // It went into the existing category rather than a duplicate one.
    expect((await a.client.from("budget_categories").select("id").eq("event_id", event).ilike("name", "photography")).data).toHaveLength(1);
  });

  it("only lets the event owner confirm, and checks the category name", async () => {
    const saved = await save(await vendor("Owner only"));
    const { error } = await confirm(saved, "Cake", false, b);
    expect(error?.code).toBe("P0002");
    expect((await adminClient().from("saved_vendors").select("status").eq("id", saved).single()).data?.status).toBe("saved");
    expect((await confirm(saved, "   ")).error?.code).toBe("22023");
    expect((await confirm(saved, "x".repeat(61))).error?.code).toBe("22023");
    expect((await confirm(randomUUID(), "Cake")).error?.code).toBe("P0002");
  });

  it("never lets the client set the flag, the link, or the confirmation details directly", async () => {
    const saved = await save(await vendor("Direct"));
    const cat = await category("Direct");
    const line = await expense(cat, "Direct line");
    expect((await a.client.from("expenses").update({ needs_price: true }).eq("id", line)).error).not.toBeNull();
    expect((await a.client.from("expenses").update({ source_saved_vendor_id: saved }).eq("id", line)).error).not.toBeNull();
    expect((await a.client.from("saved_vendors").update({ confirmed_snapshot: { business_name: "Fake" } }).eq("id", saved)).error).not.toBeNull();
    expect((await a.client.from("saved_vendors").update({ confirmed_at: new Date().toISOString() }).eq("id", saved)).error).not.toBeNull();
  });

  it("can't link a budget line to a saved vendor from another event", async () => {
    const bSaved = await save(await vendor("Bob's"), otherEvent, b);
    const cat = await category("Cross");
    // Even the service role is stopped by the composite foreign key.
    const { error } = await adminClient()
      .from("expenses")
      .insert({ event_id: event, category_id: cat, description: "Cross", source_saved_vendor_id: bSaved });
    expect(error).not.toBeNull();
  });

  it("clears the confirmation date when the status moves back, but keeps the line", async () => {
    const saved = await save(await vendor("Undo"));
    expect((await confirm(saved, "Undo", true)).data).toBe("created");
    await a.client.from("saved_vendors").update({ status: "replied" }).eq("id", saved);
    const { data } = await a.client.from("saved_vendors").select("status, confirmed_at").eq("id", saved).single();
    expect(data).toEqual({ status: "replied", confirmed_at: null });
    expect((await a.client.from("expenses").select("id").eq("source_saved_vendor_id", saved)).data).toHaveLength(1);
  });

  it("keeps confirmed vendors (with their details) when the vendor is deleted from the directory", async () => {
    const keptVendor = await vendor("Kept");
    const goneVendor = await vendor("Gone");
    const kept = await save(keptVendor);
    const gone = await save(goneVendor);
    await confirm(kept, "Kept", true);

    await adminClient().from("vendors").delete().in("id", [keptVendor, goneVendor]);

    const { data } = await a.client.from("saved_vendors").select("id, vendor_id, status, confirmed_snapshot").in("id", [kept, gone]);
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({ id: kept, vendor_id: null, status: "confirmed" });
    expect((data![0]!.confirmed_snapshot as { business_name: string }).business_name).toBe(`Kept ${tag}`);

    // Confirming again still works from the snapshot.
    expect((await confirm(kept, "Kept")).data).toBe("flagged");

    // Removing the saved vendor keeps the budget line, just unlinked.
    await a.client.from("saved_vendors").delete().eq("id", kept);
    const { data: line } = await a.client.from("expenses").select("needs_price, source_saved_vendor_id").eq("description", `Kept ${tag}`).single();
    expect(line?.source_saved_vendor_id).toBeNull();
  });
});
