import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

type Row = { id: string; business_name: string; category: string; city: string; total_count: number };

describe.skipIf(!hasLocalSupabase)("vendor directory (VND-1, VND-2)", () => {
  // A unique word in every test vendor, so searches never match the seed data.
  const tag = `zq${randomUUID().slice(0, 8)}`;
  let user: TestUser;
  const ids: Record<string, string> = {};

  async function search(args: Record<string, unknown>) {
    const { data, error } = await user.client.rpc("search_vendors", args);
    if (error) throw error;
    return data as Row[];
  }

  beforeAll(async () => {
    user = await createSignedInUser("Directory Reader");
    const rows: ({ key: string } & Record<string, unknown>)[] = [
      { key: "cake", business_name: `Crumb ${tag} Cakes`, category: "bakers", city: "Toronto", description: "Buttercream and fondant." },
      { key: "bread", business_name: `Loaf ${tag} Bakery`, category: "bakers", city: "Chicago", description: "Sourdough wedding bread." },
      { key: "photo", business_name: `Shutter ${tag}`, category: "photographers", city: "Toronto", description: "Film photos 100%_real." },
      { key: "hidden", business_name: `Secret ${tag}`, category: "bakers", city: "Toronto", description: null, is_published: false },
    ];
    for (const { key, ...row } of rows) {
      const { data, error } = await adminClient().from("vendors").insert(row).select("id").single();
      if (error) throw error;
      ids[key] = data.id;
    }
  });

  afterAll(async () => {
    await adminClient().from("vendors").delete().in("id", Object.values(ids));
    await deleteUser(user);
  });

  it("lets signed-in users read published vendors only", async () => {
    const { data } = await user.client.from("vendors").select("id, business_name").in("id", Object.values(ids));
    expect(data?.map((v) => v.id).sort()).toEqual([ids.cake, ids.bread, ids.photo].sort());
    expect((await user.client.from("vendors").select("id").eq("id", ids.hidden)).data).toEqual([]);
  });

  it("hides the directory from signed-out visitors", async () => {
    const read = await anonClient().from("vendors").select("id").limit(1);
    expect(read.error?.code).toBe("42501");
    expect((await anonClient().rpc("search_vendors", { search_text: tag })).error).not.toBeNull();
    expect((await anonClient().rpc("vendor_cities")).error).not.toBeNull();
  });

  it("does not let users add, change or delete vendors", async () => {
    const insert = await user.client.from("vendors").insert({ business_name: "Fake", category: "djs", city: "Toronto" });
    expect(insert.error).not.toBeNull();
    await user.client.from("vendors").update({ business_name: "Hacked" }).eq("id", ids.cake);
    await user.client.from("vendors").delete().eq("id", ids.cake);
    const { data } = await adminClient().from("vendors").select("business_name").eq("id", ids.cake).single();
    expect(data?.business_name).toBe(`Crumb ${tag} Cakes`);
  });

  it("searches name and description, every word, any case, any order", async () => {
    expect((await search({ search_text: tag })).map((r) => r.id).sort()).toEqual([ids.cake, ids.bread, ids.photo].sort());
    expect((await search({ search_text: `BUTTERCREAM ${tag}` })).map((r) => r.id)).toEqual([ids.cake]);
    expect((await search({ search_text: `${tag} sourdough` })).map((r) => r.id)).toEqual([ids.bread]);
    expect(await search({ search_text: `${tag} nothing-like-this` })).toEqual([]);
  });

  it("filters by category and city, and never returns unpublished vendors", async () => {
    const bakers = await search({ search_text: tag, category_filter: "bakers" });
    expect(bakers.map((r) => r.id).sort()).toEqual([ids.cake, ids.bread].sort());
    const toronto = await search({ search_text: tag, city_filter: "toronto" });
    expect(toronto.map((r) => r.id).sort()).toEqual([ids.cake, ids.photo].sort());
    expect((await search({ search_text: "Secret" })).some((r) => r.id === ids.hidden)).toBe(false);
  });

  it("treats % and _ as plain characters, not wildcards", async () => {
    expect((await search({ search_text: `${tag} 100%_real` })).map((r) => r.id)).toEqual([ids.photo]);
    expect(await search({ search_text: `${tag} 1%0` })).toEqual([]);
    expect(await search({ search_text: `${tag} ___` })).toEqual([]);
  });

  it("pages results and reports the total", async () => {
    const page1 = await search({ search_text: tag, page_size: 2, page_offset: 0 });
    const page2 = await search({ search_text: tag, page_size: 2, page_offset: 2 });
    expect(page1).toHaveLength(2);
    expect(page2).toHaveLength(1);
    expect(Number(page1[0]!.total_count)).toBe(3);
    // Sorted by name: Crumb, Loaf, Shutter.
    expect([...page1, ...page2].map((r) => r.id)).toEqual([ids.cake, ids.bread, ids.photo]);
  });

  it("lists cities that have published vendors", async () => {
    const { data, error } = await user.client.rpc("vendor_cities");
    expect(error).toBeNull();
    const cities = (data as { city: string }[]).map((r) => r.city);
    expect(cities).toEqual(expect.arrayContaining(["Toronto", "Chicago"]));
  });

  it("rejects invalid vendor data in the database", async () => {
    const bad: Record<string, unknown>[] = [
      { business_name: "", category: "djs", city: "Toronto" },
      { business_name: "X", category: "plumbers", city: "Toronto" },
      { business_name: "X", category: "djs", city: "Toronto", website: "javascript:alert(1)" },
      { business_name: "X", category: "djs", city: "Toronto", contact_email: "not-an-email" },
    ];
    for (const row of bad) expect((await adminClient().from("vendors").insert(row)).error).not.toBeNull();
  });
});
