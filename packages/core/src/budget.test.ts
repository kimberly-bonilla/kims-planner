import { describe, expect, it } from "vitest";
import { firstFieldErrors } from "./auth";
import {
  SUGGESTED_CATEGORIES,
  budgetTotals,
  categorySchema,
  centsToDecimalString,
  centsToInput,
  dbMoneyToCents,
  expenseSchema,
  parseMoneyInput,
} from "./budget";

describe("parseMoneyInput", () => {
  it.each([
    ["1234.56", 123456],
    ["1,234.56", 123456],
    ["$1,234", 123400],
    ["CA$ 50", 5000],
    ["US$99.9", 9990],
    [" 0.10 ", 10],
    ["0", 0],
    [".5", 50],
    ["7.", 700],
  ])("parses %s as %d cents", (input, cents) => {
    expect(parseMoneyInput(input)).toEqual({ ok: true, cents });
  });

  it("treats an empty value as 'not set'", () => {
    expect(parseMoneyInput("   ")).toEqual({ ok: true, cents: null });
  });

  it.each(["-5", "1.234", "abc", "1,2,3.4.5", "12 34", "10000000000"])("rejects %s", (input) => {
    expect(parseMoneyInput(input).ok).toBe(false);
  });

  it("never uses floating point (0.1 + 0.2 style errors)", () => {
    const a = parseMoneyInput("0.10");
    const b = parseMoneyInput("0.20");
    expect(a.ok && b.ok && a.cents! + b.cents!).toBe(30);
  });
});

describe("conversions", () => {
  it("formats cents for the database and for form inputs", () => {
    expect(centsToDecimalString(123456)).toBe("1234.56");
    expect(centsToDecimalString(5)).toBe("0.05");
    expect(centsToInput(123400)).toBe("1234.00");
    expect(centsToInput(null)).toBe("");
  });

  it("reads database numerics (number or string) into whole cents", () => {
    expect(dbMoneyToCents(1234.56)).toBe(123456);
    expect(dbMoneyToCents("1234.56")).toBe(123456);
    expect(dbMoneyToCents(0.29)).toBe(29); // 0.29 * 100 = 28.999… in floating point
    expect(dbMoneyToCents(null)).toBeNull();
  });
});

describe("categorySchema", () => {
  it("trims and requires a name", () => {
    expect(categorySchema.parse({ name: "  Venue " })).toEqual({ name: "Venue" });
    const r = categorySchema.safeParse({ name: " " });
    expect(r.success).toBe(false);
    if (!r.success) expect(firstFieldErrors(r.error).name).toBe("Give the category a name.");
  });
});

describe("expenseSchema", () => {
  it("parses money fields into cents and allows them to be empty", () => {
    expect(expenseSchema.parse({ description: " Deposit ", estimatedCost: "2,500", actualCost: "" })).toEqual({
      description: "Deposit",
      estimatedCost: 250000,
      actualCost: null,
    });
  });

  it("reports friendly errors", () => {
    const r = expenseSchema.safeParse({ description: "", estimatedCost: "-1", actualCost: "1.999" });
    expect(r.success).toBe(false);
    if (r.success) return;
    expect(firstFieldErrors(r.error)).toEqual({
      description: "Describe the expense.",
      estimatedCost: "Enter an amount like 1,250.00 (no negative numbers).",
      actualCost: "Enter an amount like 1,250.00 (no negative numbers).",
    });
  });
});

describe("budgetTotals (BUD-4 roll-up)", () => {
  const categories = [{ id: "venue" }, { id: "cake" }, { id: "flowers" }];
  const expenses = [
    { category_id: "venue", estimated_cents: 500000, actual_cents: 520000 },
    { category_id: "venue", estimated_cents: 10, actual_cents: null },
    { category_id: "cake", estimated_cents: 20, actual_cents: 30 },
    { category_id: "cake", estimated_cents: null, actual_cents: null },
  ];

  it("rolls up per category and for the whole event; empty costs count as 0", () => {
    const t = budgetTotals(categories, expenses);
    expect(t.byCategory).toEqual({
      venue: { estimated: 500010, actual: 520000, count: 2 },
      cake: { estimated: 20, actual: 30, count: 2 },
      flowers: { estimated: 0, actual: 0, count: 0 },
    });
    expect(t.estimated).toBe(500030);
    expect(t.actual).toBe(520030);
    expect(t.difference).toBe(20000); // actual - estimated: over budget
  });

  it("is all zeros with no expenses", () => {
    expect(budgetTotals([], [])).toEqual({ byCategory: {}, estimated: 0, actual: 0, difference: 0 });
  });
});

describe("SUGGESTED_CATEGORIES", () => {
  it("matches the PRD's starting categories (BUD-1)", () => {
    expect(SUGGESTED_CATEGORIES).toEqual(["Venue", "Catering", "Cake", "Photography", "Flowers", "Entertainment"]);
  });
});
