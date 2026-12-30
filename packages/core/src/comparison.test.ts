import { describe, expect, it } from "vitest";
import {
  COMPARISON_FIELDS,
  EMPTY_COMPARISON_NOTES,
  buildComparison,
  compareHref,
  comparisonChangesSchema,
  hasComparisonNotes,
  pickComparisonGroup,
  type ComparisonSources,
} from "./comparison";

type Vendor = ComparisonSources["vendors"][number];
type Conversation = ComparisonSources["conversations"][number];
const vendor = (id: string, o: Partial<Vendor> = {}): Vendor => ({ id, business_name: id, category: "bakers", status: "replied", ...o });
const conversation = (id: string, savedVendorId: string | null, o: Partial<Conversation> = {}): Conversation => ({
  id,
  savedVendorId,
  vendorName: `Name ${id}`,
  category: "bakers",
  status: "replied",
  messageCount: 2,
  lastReplyAt: "2027-01-02T10:00:00+00:00",
  ...o,
});
const build = (o: Partial<ComparisonSources>) => buildComparison({ vendors: [], conversations: [], notes: {}, ...o });

describe("comparisonChangesSchema", () => {
  it("keeps only the fields given, trimmed, and allows clearing one", () => {
    expect(comparisonChangesSchema.parse({ price: "  $450 " })).toEqual({ price: "$450" });
    expect(comparisonChangesSchema.parse({ notes: "" })).toEqual({ notes: "" });
  });

  it("refuses nothing, unknown fields and text over the limit", () => {
    expect(comparisonChangesSchema.safeParse({}).success).toBe(false);
    expect(comparisonChangesSchema.safeParse({ status: "confirmed" }).success).toBe(false);
    for (const f of COMPARISON_FIELDS) {
      expect(comparisonChangesSchema.safeParse({ [f.key]: "a".repeat(f.maxLength) }).success).toBe(true);
      expect(comparisonChangesSchema.safeParse({ [f.key]: "a".repeat(f.maxLength + 1) }).error?.issues[0]?.message).toContain(f.label);
    }
  });
});

describe("buildComparison", () => {
  it("compares vendors who replied, by name, and counts who hasn't", () => {
    const groups = build({
      vendors: [
        vendor("b", { business_name: "Zest" }),
        vendor("a", { business_name: "Apple", status: "confirmed" }),
        vendor("c", { status: "contacted" }),
        vendor("d", { status: "saved" }),
        vendor("e", { category: "djs", status: "saved" }),
      ],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ category: "bakers", waiting: 1 });
    expect(groups[0]!.vendors.map((v) => v.name)).toEqual(["Apple", "Zest"]);
  });

  it("includes a vendor with a reply or notes, whatever the status says", () => {
    const groups = build({
      vendors: [vendor("a", { status: "contacted" }), vendor("b", { status: "saved" })],
      conversations: [conversation("1", "a", { status: "contacted" })],
      notes: { b: { ...EMPTY_COMPARISON_NOTES, price: "$1" } },
    });
    expect(groups[0]!.vendors.map((v) => v.savedVendorId)).toEqual(["a", "b"]);
    expect(groups[0]!.waiting).toBe(0);
  });

  it("adds up a vendor's conversations and links to the latest", () => {
    const [group] = build({
      vendors: [vendor("a")],
      conversations: [
        conversation("new", "a", { messageCount: 1, lastReplyAt: null }),
        conversation("old", "a", { messageCount: 3, lastReplyAt: "2027-01-01T10:00:00+00:00" }),
      ],
    });
    expect(group!.vendors[0]!.history).toEqual({ messageCount: 4, lastReplyAt: "2027-01-01T10:00:00+00:00", conversationId: "new" });
  });

  it("keeps a vendor hidden from the directory, but not one removed from My vendors", () => {
    const [group] = build({ conversations: [conversation("1", "hidden"), conversation("2", null, { status: null })] });
    expect(group!.vendors.map((v) => v.name)).toEqual(["Name 1"]);
  });
});

describe("pickComparisonGroup", () => {
  const groups = build({ vendors: [vendor("a", { status: "contacted" }), vendor("b", { category: "djs" })] });

  it("uses the category asked for, else the first with vendors to compare", () => {
    expect(pickComparisonGroup(groups, "bakers")?.category).toBe("bakers");
    expect(pickComparisonGroup(groups, "florists")?.category).toBe("djs");
    expect(pickComparisonGroup(groups, undefined)?.category).toBe("djs");
    expect(pickComparisonGroup([], "bakers")).toBeNull();
  });
});

it("links and empty notes", () => {
  expect(compareHref("e1")).toBe("/app/events/e1/compare");
  expect(compareHref("e1", "bakers")).toBe("/app/events/e1/compare?category=bakers");
  expect(hasComparisonNotes(EMPTY_COMPARISON_NOTES)).toBe(false);
  expect(hasComparisonNotes({ ...EMPTY_COMPARISON_NOTES, notes: "x" })).toBe(true);
});
