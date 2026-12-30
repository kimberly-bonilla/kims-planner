import { describe, expect, it } from "vitest";
import { filterConversations, hasHubFilters, hubHref, messagePreview, parseHubFilters } from "./hub";

const none = { category: null, status: null };

describe("parseHubFilters", () => {
  it("reads known values and treats anything else as all", () => {
    expect(parseHubFilters({ category: "bakers", status: "replied" })).toEqual({ category: "bakers", status: "replied" });
    expect(parseHubFilters({ category: ["djs", "bakers"] })).toEqual({ category: "djs", status: null });
    expect(parseHubFilters({ category: "plumbers", status: "" })).toEqual(none);
    expect(parseHubFilters({})).toEqual(none);
  });
});

describe("hubHref", () => {
  it("keeps the filters on the list and on a conversation", () => {
    expect(hubHref("e1", none)).toBe("/app/events/e1/hub");
    expect(hubHref("e1", none, "c1")).toBe("/app/events/e1/hub/c1");
    expect(hubHref("e1", { category: "bakers", status: "replied" }, "c1")).toBe("/app/events/e1/hub/c1?category=bakers&status=replied");
    expect(hubHref("e1", { category: null, status: "replied" })).toBe("/app/events/e1/hub?status=replied");
  });
});

describe("filterConversations", () => {
  const items = [
    { id: 1, category: "bakers", status: "replied" },
    { id: 2, category: "djs", status: "replied" },
    { id: 3, category: "bakers", status: null },
  ] as const;
  const ids = (f: Parameters<typeof filterConversations>[1]) => filterConversations(items, f).map((c) => c.id);

  it("matches every chosen filter and keeps the order", () => {
    expect(ids(none)).toEqual([1, 2, 3]);
    expect(ids({ category: "bakers", status: null })).toEqual([1, 3]);
    expect(ids({ category: null, status: "replied" })).toEqual([1, 2]);
    expect(ids({ category: "bakers", status: "replied" })).toEqual([1]);
  });

  it("knows when a filter is on", () => {
    expect(hasHubFilters(none)).toBe(false);
    expect(hasHubFilters({ category: null, status: "saved" })).toBe(true);
  });
});

describe("messagePreview", () => {
  it("puts the message on one line and shortens it", () => {
    expect(messagePreview("Hi Jordan,\n\n  Yes!  ")).toBe("Hi Jordan, Yes!");
    expect(messagePreview("one two three", 8)).toBe("one two…");
    expect(messagePreview("🎂🎂🎂", 2)).toBe("🎂🎂…");
  });
});
