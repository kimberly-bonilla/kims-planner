import { describe, expect, it } from "vitest";
import { categorySchema, SUGGESTED_CATEGORIES } from "./budget";
import { passesAA } from "./contrast";
import {
  VENDOR_BUDGET_CATEGORY,
  VENDOR_STATUSES,
  VENDOR_STATUS_FILL,
  budgetCategoryForVendor,
  confirmMessage,
  countVendorStatuses,
  groupSavedVendors,
  isConfirmOutcome,
  isVendorStatus,
  vendorStatusLabel,
  vendorStatusSummary,
} from "./saved-vendors";
import { palette } from "./theme";
import { VENDOR_CATEGORIES } from "./vendors";

describe("vendor statuses (VST-1)", () => {
  it("lists the four statuses in order, with labels", () => {
    expect(VENDOR_STATUSES).toEqual(["saved", "contacted", "replied", "confirmed"]);
    expect(VENDOR_STATUSES.map(vendorStatusLabel)).toEqual(["Saved", "Contacted", "Replied", "Confirmed"]);
  });

  it("recognises valid statuses only", () => {
    expect(isVendorStatus("replied")).toBe(true);
    for (const value of ["Replied", "booked", "", null, undefined, 3]) expect(isVendorStatus(value)).toBe(false);
  });

  it("keeps badge text readable on every status colour (WCAG AA)", () => {
    for (const status of VENDOR_STATUSES) {
      expect(passesAA(palette.plum, palette[VENDOR_STATUS_FILL[status]])).toBe(true);
    }
  });
});

describe("countVendorStatuses and vendorStatusSummary", () => {
  it("counts each status", () => {
    const counts = countVendorStatuses([
      { status: "saved" },
      { status: "saved" },
      { status: "replied" },
      { status: "confirmed" },
    ]);
    expect(counts).toEqual({ total: 4, saved: 2, contacted: 0, replied: 1, confirmed: 1 });
    expect(vendorStatusSummary(counts)).toBe("1 confirmed · 1 replied · 2 saved");
  });

  it("handles an empty list", () => {
    const counts = countVendorStatuses([]);
    expect(counts.total).toBe(0);
    expect(vendorStatusSummary(counts)).toBe("");
  });
});

describe("groupSavedVendors (My vendors)", () => {
  it("groups by category in directory order, sorted by name, skipping empty categories", () => {
    const groups = groupSavedVendors([
      { category: "florists", business_name: "Petal & Stem" },
      { category: "bakers", business_name: "sweet Layers" },
      { category: "bakers", business_name: "Ávila Cakes" },
      { category: "djs", business_name: "Beat Box" },
    ] as const);
    expect(groups.map((g) => g.label)).toEqual(["Bakers", "Florists", "DJs"]);
    expect(groups[0]!.vendors.map((v) => v.business_name)).toEqual(["Ávila Cakes", "sweet Layers"]);
  });

  it("returns no groups for no vendors", () => {
    expect(groupSavedVendors([])).toEqual([]);
  });
});

describe("vendor → budget category (founder decision 5)", () => {
  it("maps every directory category", () => {
    expect(VENDOR_CATEGORIES.map((c) => budgetCategoryForVendor(c.value))).toEqual([
      "Cake",
      "Photography",
      "Flowers",
      "Beauty",
      "Beauty",
      "Entertainment",
      "Catering",
      "Venue",
      "Decor",
      "Transportation",
    ]);
  });

  it("uses the suggested budget category names where they exist", () => {
    for (const name of SUGGESTED_CATEGORIES) {
      expect(Object.values(VENDOR_BUDGET_CATEGORY)).toContain(name);
    }
  });

  it("fits the budget category rules (1 to 60 characters)", () => {
    for (const name of Object.values(VENDOR_BUDGET_CATEGORY)) {
      expect(categorySchema.safeParse({ name }).success).toBe(true);
    }
  });
});

describe("confirm outcomes", () => {
  it("recognises the database function's results", () => {
    for (const o of ["flagged", "priced", "needs_line", "created"]) expect(isConfirmOutcome(o)).toBe(true);
    for (const o of ["ok", "", null, "FLAGGED"]) expect(isConfirmOutcome(o)).toBe(false);
  });

  it("writes a message for each outcome", () => {
    expect(confirmMessage("Sweet Layers Bakery", "Cake", "flagged")).toBe(
      "Sweet Layers Bakery is confirmed. Add the price you agreed in your Cake budget.",
    );
    expect(confirmMessage("Bloom Theory", "Flowers", "priced")).toBe("Bloom Theory is confirmed. Its price is already in your budget.");
    expect(confirmMessage("Bloom Theory", "Flowers", "needs_line")).toBe(
      "Bloom Theory is confirmed. Add a Flowers budget line to track the price.",
    );
  });
});
