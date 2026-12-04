import { describe, expect, it } from "vitest";
import {
  VENDOR_CATEGORIES,
  hasVendorFilters,
  parseVendorSearch,
  phoneHref,
  safeWebsiteUrl,
  vendorCategoryLabel,
  vendorResultsSummary,
  vendorSearchHref,
  vendorSearchTitle,
  websiteLabel,
  type VendorSearch,
} from "./vendors";

const none: VendorSearch = { q: "", category: null, city: null, page: 1 };

describe("VENDOR_CATEGORIES", () => {
  it("has the ten PRD categories (VND-1)", () => {
    expect(VENDOR_CATEGORIES.map((c) => c.value)).toEqual([
      "bakers",
      "photographers",
      "florists",
      "makeup_artists",
      "hairstylists",
      "djs",
      "caterers",
      "venues",
      "decorators",
      "transportation",
    ]);
  });

  it("labels categories in plural and singular", () => {
    expect(vendorCategoryLabel("djs")).toBe("DJs");
    expect(vendorCategoryLabel("makeup_artists", "singular")).toBe("Makeup artist");
  });
});

describe("parseVendorSearch", () => {
  it("defaults to everything on page 1", () => {
    expect(parseVendorSearch({})).toEqual(none);
  });

  it("reads and tidies the URL values", () => {
    expect(parseVendorSearch({ q: "  buttercream   cake ", category: "bakers", city: " Toronto ", page: "3" })).toEqual({
      q: "buttercream cake",
      category: "bakers",
      city: "Toronto",
      page: 3,
    });
  });

  it("ignores invalid values instead of failing", () => {
    expect(parseVendorSearch({ category: "plumbers", page: "abc", city: "   " })).toEqual(none);
    expect(parseVendorSearch({ page: "0" }).page).toBe(1);
    expect(parseVendorSearch({ page: "2.5" }).page).toBe(1);
    expect(parseVendorSearch({ page: "999999" }).page).toBe(1);
  });

  it("uses the first value when a parameter repeats, and cuts very long text", () => {
    expect(parseVendorSearch({ category: ["florists", "bakers"] }).category).toBe("florists");
    expect(parseVendorSearch({ q: "x".repeat(500) }).q).toHaveLength(100);
  });
});

describe("vendorSearchHref", () => {
  it("leaves defaults out of the URL", () => {
    expect(vendorSearchHref(none)).toBe("/app/vendors");
  });

  it("keeps other filters and goes back to page 1 when a filter changes", () => {
    const current: VendorSearch = { q: "cake", category: null, city: "Toronto", page: 3 };
    expect(vendorSearchHref(current, { category: "bakers" })).toBe("/app/vendors?q=cake&category=bakers&city=Toronto");
  });

  it("changes only the page for pagination", () => {
    const current: VendorSearch = { q: "", category: "djs", city: null, page: 1 };
    expect(vendorSearchHref(current, { page: 2 })).toBe("/app/vendors?category=djs&page=2");
  });

  it("encodes text safely", () => {
    expect(vendorSearchHref(none, { q: "sugar & lace", city: "Montréal" })).toBe(
      "/app/vendors?q=sugar%20%26%20lace&city=Montr%C3%A9al",
    );
  });

  it("can clear a filter", () => {
    expect(vendorSearchHref({ ...none, category: "bakers", city: "Chicago" }, { category: null })).toBe(
      "/app/vendors?city=Chicago",
    );
  });
});

describe("titles and summaries", () => {
  it("describes the current filters", () => {
    expect(vendorSearchTitle({ category: null, city: null })).toBe("All vendors");
    expect(vendorSearchTitle({ category: "bakers", city: null })).toBe("Bakers");
    expect(vendorSearchTitle({ category: null, city: "Toronto" })).toBe("Vendors in Toronto");
    expect(vendorSearchTitle({ category: "florists", city: "Chicago" })).toBe("Florists in Chicago");
  });

  it("counts results", () => {
    expect(vendorResultsSummary(1, "")).toBe("1 vendor");
    expect(vendorResultsSummary(3, "cake")).toBe("3 vendors matching “cake”");
    expect(vendorResultsSummary(0, "")).toBe("0 vendors");
  });

  it("knows when filters are applied", () => {
    expect(hasVendorFilters(none)).toBe(false);
    expect(hasVendorFilters({ ...none, q: "dj" })).toBe(true);
  });
});

describe("contact links", () => {
  it("only allows http and https websites", () => {
    expect(safeWebsiteUrl("https://sweetlayers.example.com")).toBe("https://sweetlayers.example.com");
    expect(safeWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(safeWebsiteUrl("data:text/html,hi")).toBeNull();
    expect(safeWebsiteUrl("not a url")).toBeNull();
    expect(safeWebsiteUrl(null)).toBeNull();
  });

  it("shows a short website label", () => {
    expect(websiteLabel("https://www.example.com/")).toBe("example.com");
    expect(websiteLabel("http://shop.example.com/cakes")).toBe("shop.example.com/cakes");
  });

  it("builds phone links", () => {
    expect(phoneHref("(416) 555-0101")).toBe("tel:4165550101");
    expect(phoneHref("+44 20 7946 0018")).toBe("tel:+442079460018");
  });
});
