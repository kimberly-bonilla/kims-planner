import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, anonClient, createSignedInUser, deleteUser, hasLocalSupabase, type TestUser } from "./helpers";

describe.skipIf(!hasLocalSupabase)("vendor admin (VND-4)", () => {
  const tag = `zq${randomUUID().slice(0, 8)}`;
  let admin: TestUser;
  let user: TestUser;
  let hiddenId: string;

  beforeAll(async () => {
    admin = await createSignedInUser("Admin Example");
    user = await createSignedInUser("Regular Example");
    // Admins are made by hand in SQL; here the service role does it.
    const { error } = await adminClient().from("profiles").update({ is_admin: true }).eq("id", admin.id);
    if (error) throw error;
  });

  afterAll(async () => {
    await adminClient().from("vendors").delete().ilike("business_name", `%${tag}%`);
    await deleteUser(admin);
    await deleteUser(user);
  });

  it("reports who is an admin, and signed-out visitors can't ask", async () => {
    expect((await admin.client.rpc("is_admin")).data).toBe(true);
    expect((await user.client.rpc("is_admin")).data).toBe(false);
    expect((await anonClient().rpc("is_admin")).error).not.toBeNull();
  });

  it("does not let users make themselves admin", async () => {
    const { error } = await user.client.from("profiles").update({ is_admin: true }).eq("id", user.id);
    expect(error).not.toBeNull();
    const { data } = await adminClient().from("profiles").select("is_admin").eq("id", user.id).single();
    expect(data?.is_admin).toBe(false);
  });

  it("lets an admin add a hidden vendor that only admins can see", async () => {
    const { data, error } = await admin.client
      .from("vendors")
      .insert({ business_name: `Hidden ${tag}`, category: "florists", city: "Halifax", is_published: false })
      .select("id")
      .single();
    expect(error).toBeNull();
    hiddenId = data!.id;

    expect((await admin.client.from("vendors").select("id").eq("id", hiddenId)).data).toHaveLength(1);
    expect((await user.client.from("vendors").select("id").eq("id", hiddenId)).data).toEqual([]);
    // The directory search hides unpublished vendors from admins too.
    const search = await admin.client.rpc("search_vendors", { search_text: tag });
    expect(search.data).toEqual([]);
  });

  it("lets an admin publish, edit and delete vendors", async () => {
    const publish = await admin.client.from("vendors").update({ is_published: true, city: "Moncton" }).eq("id", hiddenId).select("city");
    expect(publish.error).toBeNull();
    expect(publish.data).toEqual([{ city: "Moncton" }]);
    // Now everyone signed in sees it.
    expect((await user.client.from("vendors").select("id").eq("id", hiddenId)).data).toHaveLength(1);

    const temp = await admin.client
      .from("vendors")
      .insert({ business_name: `Temp ${tag}`, category: "djs", city: "Halifax" })
      .select("id")
      .single();
    const del = await admin.client.from("vendors").delete().eq("id", temp.data!.id).select("id");
    expect(del.data).toHaveLength(1);
  });

  it("does not let regular users add, change, publish or delete vendors", async () => {
    const insert = await user.client.from("vendors").insert({ business_name: `Nope ${tag}`, category: "djs", city: "Halifax" });
    expect(insert.error).not.toBeNull();
    await user.client.from("vendors").update({ is_published: false, business_name: "Hacked" }).eq("id", hiddenId);
    await user.client.from("vendors").delete().eq("id", hiddenId);
    const { data } = await adminClient().from("vendors").select("business_name, is_published").eq("id", hiddenId).single();
    expect(data).toEqual({ business_name: `Hidden ${tag}`, is_published: true });
  });

  it("still validates admin input and never lets the client set ids or timestamps", async () => {
    const bad = await admin.client
      .from("vendors")
      .insert({ business_name: `Bad ${tag}`, category: "djs", city: "Halifax", website: "javascript:alert(1)" });
    expect(bad.error).not.toBeNull();
    const withId = await admin.client
      .from("vendors")
      .insert({ id: randomUUID(), business_name: `Id ${tag}`, category: "djs", city: "Halifax" });
    expect(withId.error).not.toBeNull();
    const stamp = await admin.client.from("vendors").update({ created_at: "2000-01-01T00:00:00Z" }).eq("id", hiddenId);
    expect(stamp.error).not.toBeNull();
  });
});
