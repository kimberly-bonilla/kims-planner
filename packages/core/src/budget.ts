import { z } from "zod";

/**
 * Budget (BUD-1 to BUD-4).
 *
 * All money is handled as whole cents (integers) in the app and as
 * numeric(12,2) in Postgres. Floating-point dollars are never added
 * together, so 0.10 + 0.20 is always 0.30.
 */

/** Suggested starting categories from the PRD (BUD-1). */
export const SUGGESTED_CATEGORIES = ["Venue", "Catering", "Cake", "Photography", "Flowers", "Entertainment"] as const;

/** numeric(12,2) holds up to 9,999,999,999.99. */
const MAX_CENTS = 999_999_999_999;

export type MoneyParse = { ok: true; cents: number | null } | { ok: false };

/**
 * Parse what a person types ("1,234.56", "$1,234", "CA$ 50", ".5") into cents.
 * Empty means "not set" (null). Negative numbers and more than 2 decimals are rejected.
 */
export function parseMoneyInput(input: string): MoneyParse {
  const cleaned = input.trim().replace(/^(?:CA|US)?\$\s*/i, "");
  if (cleaned === "") return { ok: true, cents: null };
  // Optional thousands separators in groups of 3, optional 1-2 decimals.
  const match = /^(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return { ok: false };
  const whole = (match[1] ?? "").replace(/,/g, "");
  const fraction = match[2] ?? "";
  if (whole === "" && fraction === "") return { ok: false };
  const cents = Number(whole || "0") * 100 + Number(fraction.padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return { ok: false };
  return { ok: true, cents };
}

/** 123456 -> "1234.56" (sent to Postgres as an exact decimal string). */
export function centsToDecimalString(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Value for a money <input>: "1234.00", or "" when not set. */
export function centsToInput(cents: number | null): string {
  return cents === null ? "" : centsToDecimalString(cents);
}

/** Postgres numeric (returned as a number or string) -> whole cents. */
export function dbMoneyToCents(value: number | string | null): number | null {
  if (value === null) return null;
  const n = typeof value === "string" ? Number(value) : value;
  // Round to undo floating-point noise: 0.29 * 100 === 28.999999999999996.
  return Math.round(n * 100);
}

const MONEY_ERROR = "Enter an amount like 1,250.00 (no negative numbers).";

const moneyField = z.string().transform((value, ctx) => {
  const parsed = parseMoneyInput(value);
  if (!parsed.ok) {
    ctx.addIssue({ code: "custom", message: MONEY_ERROR });
    return z.NEVER;
  }
  return parsed.cents;
});

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Give the category a name.").max(60, "Use 60 characters or fewer."),
});

export const expenseSchema = z.object({
  description: z.string().trim().min(1, "Describe the expense.").max(120, "Use 120 characters or fewer."),
  estimatedCost: moneyField,
  actualCost: moneyField,
});

export type ExpenseInput = z.output<typeof expenseSchema>;

export type CategoryTotals = { estimated: number; actual: number; count: number };

export type BudgetTotals = {
  byCategory: Record<string, CategoryTotals>;
  estimated: number;
  actual: number;
  /** actual - estimated: positive means over budget. */
  difference: number;
};

/** Roll up per category and for the whole event. Empty costs count as 0 (BUD-4). */
export function budgetTotals(
  categories: readonly { id: string }[],
  expenses: readonly { category_id: string; estimated_cents: number | null; actual_cents: number | null }[],
): BudgetTotals {
  const byCategory: Record<string, CategoryTotals> = {};
  for (const c of categories) byCategory[c.id] = { estimated: 0, actual: 0, count: 0 };

  let estimated = 0;
  let actual = 0;
  for (const e of expenses) {
    const bucket = (byCategory[e.category_id] ??= { estimated: 0, actual: 0, count: 0 });
    bucket.estimated += e.estimated_cents ?? 0;
    bucket.actual += e.actual_cents ?? 0;
    bucket.count += 1;
    estimated += e.estimated_cents ?? 0;
    actual += e.actual_cents ?? 0;
  }
  return { byCategory, estimated, actual, difference: actual - estimated };
}
