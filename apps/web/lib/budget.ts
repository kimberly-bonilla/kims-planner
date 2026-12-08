import "server-only";
import { cache } from "react";
import { budgetTotals, dbMoneyToCents, type BudgetTotals } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type BudgetCategory = { id: string; name: string; sort_order: number };

export type Expense = {
  id: string;
  category_id: string;
  description: string;
  /** Whole cents; null when not set. */
  estimated_cents: number | null;
  actual_cents: number | null;
  /**
   * The confirmed vendor whose agreed price should go here (Slice 9). Set
   * only while the line still needs its price and the vendor is still
   * Confirmed; the row is highlighted until the actual cost is entered.
   */
  needs_price_from: string | null;
};

type ExpenseRow = {
  id: string;
  category_id: string;
  description: string;
  estimated_cost: number | string | null;
  actual_cost: number | string | null;
  needs_price: boolean;
  source: { status: string; confirmed_snapshot: { business_name?: string } | null } | null;
};

function toExpense(row: ExpenseRow): Expense {
  const vendorName = row.source?.status === "confirmed" ? row.source.confirmed_snapshot?.business_name : undefined;
  return {
    id: row.id,
    category_id: row.category_id,
    description: row.description,
    estimated_cents: dbMoneyToCents(row.estimated_cost),
    actual_cents: dbMoneyToCents(row.actual_cost),
    needs_price_from: row.needs_price && vendorName ? vendorName : null,
  };
}

/** Categories (in order) and expenses for an event. RLS returns nothing for other users' events. */
export const getBudget = cache(async (eventId: string): Promise<{ categories: BudgetCategory[]; expenses: Expense[] }> => {
  const supabase = await createClient();
  const [categories, expenses] = await Promise.all([
    supabase
      .from("budget_categories")
      .select("id, name, sort_order")
      .eq("event_id", eventId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .returns<BudgetCategory[]>(),
    supabase
      .from("expenses")
      .select(
        "id, category_id, description, estimated_cost, actual_cost, needs_price, source:saved_vendors!expenses_source_saved_vendor_fkey(status, confirmed_snapshot)",
      )
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .returns<ExpenseRow[]>(),
  ]);
  if (categories.error) throw new Error(`Could not load budget categories: ${categories.error.message}`);
  if (expenses.error) throw new Error(`Could not load expenses: ${expenses.error.message}`);
  return { categories: categories.data ?? [], expenses: (expenses.data ?? []).map(toExpense) };
});

/** Event-wide totals for the dashboard (only fetches the two cost columns). */
export const getBudgetSummary = cache(async (eventId: string): Promise<BudgetTotals & { expenseCount: number }> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .select("category_id, estimated_cost, actual_cost")
    .eq("event_id", eventId)
    .returns<Pick<ExpenseRow, "category_id" | "estimated_cost" | "actual_cost">[]>();
  if (error) throw new Error(`Could not load budget summary: ${error.message}`);
  const rows = (data ?? []).map((r) => ({
    category_id: r.category_id,
    estimated_cents: dbMoneyToCents(r.estimated_cost),
    actual_cents: dbMoneyToCents(r.actual_cost),
  }));
  return { ...budgetTotals([], rows), expenseCount: rows.length };
});
