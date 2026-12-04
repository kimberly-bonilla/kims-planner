import type { Metadata } from "next";
import { BudgetManager } from "@/components/budget/budget-manager";
import { getBudget } from "@/lib/budget";
import { getEventOr404 } from "@/lib/events";

type Params = { params: Promise<{ eventId: string }> };

export const metadata: Metadata = { title: "Budget" };

export default async function BudgetPage({ params }: Params) {
  const event = await getEventOr404((await params).eventId);
  const { categories, expenses } = await getBudget(event.id);
  const currencyName = event.currency === "cad" ? "Canadian dollars (CA$)" : "US dollars (US$)";

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-serif text-3xl text-plum md:text-4xl">Budget</h1>
        {/* Plum, not cloak: this sits on the pink app background (contrast rule in globals.css). */}
        <p className="text-sm text-plum">
          Estimated and actual costs for {event.name}, in {currencyName}.
        </p>
      </div>
      <BudgetManager eventId={event.id} currency={event.currency} categories={categories} expenses={expenses} />
    </div>
  );
}
