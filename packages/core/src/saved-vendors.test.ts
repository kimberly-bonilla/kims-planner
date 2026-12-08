import { describe, expect, it } from "vitest";
import { passesAA } from "./contrast";
import {
  VENDOR_STATUSES,
  VENDOR_STATUS_FILL,
  countVendorStatuses,
  groupSavedVendors,
  isVendorStatus,
  vendorStatusLabel,
  vendorStatusSummary,
} from "./saved-vendors";
import { palette } from "./theme";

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
