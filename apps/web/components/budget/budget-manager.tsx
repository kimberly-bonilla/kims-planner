"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { SUGGESTED_CATEGORIES, budgetTotals, centsToInput, formatMoney, type Currency } from "@kims-planner/core";
import {
  addExpense,
  addSuggestedCategories,
  createCategory,
  deleteCategory,
  deleteExpense,
  renameCategory,
  updateExpense,
} from "@/app/(app)/app/events/[eventId]/budget/actions";
import { useEventReadOnly } from "@/components/events/event-read-only";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { Dialog } from "@/components/ui/dialog";
import type { BudgetCategory, Expense } from "@/lib/budget";
import { cn } from "@/lib/utils";
import { CategoryForm, ExpenseForm } from "./budget-forms";

type DialogState =
  | { kind: "add-category" }
  | { kind: "rename-category"; category: BudgetCategory }
  | { kind: "delete-category"; category: BudgetCategory; count: number }
  | { kind: "add-expense"; category: BudgetCategory }
  | { kind: "edit-expense"; expense: Expense }
  | { kind: "delete-expense"; expense: Expense }
  | null;

/** An amount, or an em dash (read as "not set") when there's no value. */
function Amount({ cents, currency }: { cents: number | null; currency: Currency }) {
  if (cents === null) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Not set</span>
      </>
    );
  }
  return <span className="tabular-nums lining-nums">{formatMoney(cents, currency)}</span>;
}

function IconButton({ label, onClick, path }: { label: string; onClick: () => void; path: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-md text-plum hover:bg-chablis"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6">
        {path}
      </svg>
    </button>
  );
}

const pencil = <path d="M4 20h4L19 9l-4-4L4 16v4Z" strokeLinejoin="round" />;
const trash = <path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" strokeLinecap="round" strokeLinejoin="round" />;

/** Estimated, actual and the difference for the whole event (BUD-4 roll-up). */
function BudgetSummary({ estimated, actual, difference, currency }: { estimated: number; actual: number; difference: number; currency: Currency }) {
  const diffLabel = difference > 0 ? "Over budget" : difference < 0 ? "Under budget" : "On budget";
  return (
    <dl className="grid gap-3 sm:grid-cols-3" aria-label="Budget totals">
      {[
        { label: "Estimated", value: formatMoney(estimated, currency), id: "estimated" },
        { label: "Actual", value: formatMoney(actual, currency), id: "actual" },
        { label: diffLabel, value: formatMoney(Math.abs(difference), currency), id: "difference" },
      ].map((s) => (
        <div key={s.id} className="rounded-lg border border-rosy/40 bg-white px-4 py-3">
          <dt className="text-xs font-medium uppercase tracking-[0.2em] text-cloak">{s.label}</dt>
          <dd className="mt-1 font-serif text-3xl font-medium leading-none text-plum tabular-nums lining-nums" data-testid={`budget-${s.id}`}>
            {s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Confirmed vendors whose agreed price hasn't been entered yet (BUD-4). The
 * price is never filled in for the user; each button opens that line.
 */
function NeedsPriceBanner({
  items,
  categoryName,
  onAddPrice,
}: {
  items: Expense[];
  categoryName: (id: string) => string;
  onAddPrice: (expense: Expense) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="needs-price-heading"
      className="flex flex-col gap-3 rounded-lg border border-rosewater border-l-4 bg-white px-4 py-4"
      data-testid="needs-price-banner"
    >
      <h2 id="needs-price-heading" className="font-serif text-xl font-medium text-plum">
        {items.length === 1 ? "Add the price you agreed" : `Add the prices you agreed (${items.length})`}
      </h2>
      <ul className="flex flex-col gap-2">
        {items.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-sm text-plum">
              <span className="font-medium">{e.needs_price_from}</span> is confirmed · {categoryName(e.category_id)}
            </p>
            <Button type="button" variant="outline" size="sm" className="h-11" onClick={() => onAddPrice(e)}>
              Add price<span className="sr-only"> for {e.needs_price_from}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BudgetManager({
  eventId,
  currency,
  categories,
  expenses,
}: {
  eventId: string;
  currency: Currency;
  categories: BudgetCategory[];
  expenses: Expense[];
}) {
  const readOnly = useEventReadOnly();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggesting, startSuggesting] = useTransition();

  const totals = useMemo(() => budgetTotals(categories, expenses), [categories, expenses]);
  const expensesByCategory = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const e of expenses) map.set(e.category_id, [...(map.get(e.category_id) ?? []), e]);
    return map;
  }, [expenses]);

  const needsPrice = useMemo(() => expenses.filter((e) => e.needs_price_from !== null), [expenses]);
  const categoryName = useCallback((id: string) => categories.find((c) => c.id === id)?.name ?? "", [categories]);

  const close = useCallback(() => setDialog(null), []);
  const onSaved = useCallback((message: string) => {
    setAnnouncement(message);
    setDialog(null);
  }, []);

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addSuggested = () => {
    setError(null);
    startSuggesting(async () => {
      const result = await addSuggestedCategories(eventId);
      if (result.ok) setAnnouncement(result.message ?? "Categories added.");
      else setError(result.message);
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <BudgetSummary estimated={totals.estimated} actual={totals.actual} difference={totals.difference} currency={currency} />

      <NeedsPriceBanner
        items={readOnly ? [] : needsPrice}
        categoryName={categoryName}
        onAddPrice={(expense) => setDialog({ kind: "edit-expense", expense })}
      />

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {error && <FormMessage tone="error">{error}</FormMessage>}

      {categories.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-rosy/40 bg-white px-6 py-12 text-center">
          <p className="font-script text-4xl text-plum">Plan your spending</p>
          <p className="max-w-md text-sm text-cloak">
            {readOnly
              ? "This event has no budget categories."
              : `Start with the usual categories (${SUGGESTED_CATEGORIES.join(", ")}) or add your own.`}
          </p>
          {!readOnly && (
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <Button onClick={addSuggested} disabled={suggesting}>
                {suggesting ? "Adding…" : "Add suggested categories"}
              </Button>
              <Button variant="outline" onClick={() => setDialog({ kind: "add-category" })}>
                Add your own category
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          {!readOnly && (
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setDialog({ kind: "add-category" })}>
                Add category
              </Button>
            </div>
          )}

          {categories.map((category) => {
            const items = expensesByCategory.get(category.id) ?? [];
            const sub = totals.byCategory[category.id] ?? { estimated: 0, actual: 0, count: 0 };
            const isOpen = !collapsed.has(category.id);
            const panelId = `category-${category.id}`;
            const headingId = `${panelId}-heading`;
            return (
              <section key={category.id} aria-labelledby={headingId} className="rounded-lg border border-rosy/40 bg-white">
                {/*
                  Phones: name + buttons on the first row, subtotal on its own row below
                  (otherwise the name gets squeezed to one letter). Laptops: one row.
                  CSS `order` keeps a single subtotal element in the DOM.
                */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0 px-3 py-2 sm:px-4">
                  {/* Accordion pattern: a button inside the heading shows/hides the expenses. */}
                  <h2 id={headingId} className="order-1 min-w-0 flex-1 font-serif text-xl font-medium text-plum">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => toggle(category.id)}
                      className="flex min-h-11 w-full items-center gap-2 rounded-md text-left"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 20 20"
                        className={cn("size-4 shrink-0 transition-transform", isOpen ? "rotate-90" : "")}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="m8 5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className="truncate">{category.name}</span>
                    </button>
                  </h2>
                  <p
                    className="order-3 w-full pb-1 pl-6 text-sm text-plum sm:order-2 sm:w-auto sm:pb-0 sm:pl-0"
                    data-testid={`subtotal-${category.name}`}
                  >
                    <span className="text-cloak">Est.</span> {formatMoney(sub.estimated, currency)}
                    <span className="mx-1.5 text-cloak" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-cloak">Actual</span> {formatMoney(sub.actual, currency)}
                  </p>
                  {!readOnly && (
                    <div className="order-2 flex shrink-0 items-center sm:order-3">
                      <IconButton label={`Rename ${category.name}`} onClick={() => setDialog({ kind: "rename-category", category })} path={pencil} />
                      <IconButton
                        label={`Delete ${category.name} category`}
                        onClick={() => setDialog({ kind: "delete-category", category, count: items.length })}
                        path={trash}
                      />
                    </div>
                  )}
                </div>

                <div id={panelId} hidden={!isOpen} className="border-t border-rosy/30">
                  {items.length === 0 ? (
                    <p className="px-4 py-4 text-sm text-cloak">No expenses yet.</p>
                  ) : (
                    // relative: keeps screen-reader-only text inside the scroll box (see Slice 4 notes).
                    <div className="relative overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <caption className="sr-only">{category.name} expenses</caption>
                        <thead className="bg-ivory text-xs uppercase tracking-[0.15em] text-cloak">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-medium sm:px-4">
                              Expense
                            </th>
                            <th scope="col" className="hidden px-4 py-2 text-right font-medium sm:table-cell">
                              Estimated
                            </th>
                            <th scope="col" className="hidden px-4 py-2 text-right font-medium sm:table-cell">
                              Actual
                            </th>
                            <th scope="col" className="px-2 py-2">
                              <span className="sr-only">Actions</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-rosy/30">
                          {items.map((e) => (
                            <tr
                              key={e.id}
                              // Highlighted until the agreed price is entered (Plum on Chablis: 5.7:1).
                              className={cn(e.needs_price_from && "bg-chablis shadow-[inset_4px_0_0_var(--color-rosewater)]")}
                              data-needs-price={e.needs_price_from ? "true" : undefined}
                            >
                              <th scope="row" className="px-3 py-2 align-middle font-normal sm:px-4">
                                <span className="block text-plum">{e.description}</span>
                                {e.needs_price_from && !readOnly && (
                                  <span className="block text-sm font-medium text-plum">
                                    Add the price you agreed with {e.needs_price_from}
                                  </span>
                                )}
                                {/* Phones: amounts under the description instead of in columns. */}
                                {/* Cloak only on white; Plum on the highlighted (Chablis) row. */}
                                <span className={cn("block text-xs sm:hidden", e.needs_price_from ? "text-plum" : "text-cloak")}>
                                  Est. <Amount cents={e.estimated_cents} currency={currency} /> · Actual{" "}
                                  <Amount cents={e.actual_cents} currency={currency} />
                                </span>
                              </th>
                              <td className="hidden whitespace-nowrap px-4 py-2 text-right align-middle text-plum sm:table-cell">
                                <Amount cents={e.estimated_cents} currency={currency} />
                              </td>
                              <td className="hidden whitespace-nowrap px-4 py-2 text-right align-middle text-plum sm:table-cell">
                                <Amount cents={e.actual_cents} currency={currency} />
                              </td>
                              <td className="px-2 py-2 align-middle">
                                <div className="flex justify-end">
                                  {!readOnly && (
                                    <IconButton label={`Edit ${e.description}`} onClick={() => setDialog({ kind: "edit-expense", expense: e })} path={pencil} />
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {!readOnly && (
                    <div className="border-t border-rosy/30 px-3 py-2 sm:px-4">
                      <Button variant="ghost" size="sm" className="h-11" onClick={() => setDialog({ kind: "add-expense", category })}>
                        + Add expense
                        <span className="sr-only"> to {category.name}</span>
                      </Button>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </>
      )}

      <Dialog open={dialog?.kind === "add-category"} onClose={close} title="Add a category">
        {dialog?.kind === "add-category" && (
          <CategoryForm
            action={createCategory.bind(null, eventId)}
            initialValues={{ name: "" }}
            submitLabel="Add category"
            onCancel={close}
            onSaved={onSaved}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.kind === "rename-category"} onClose={close} title="Rename category">
        {dialog?.kind === "rename-category" && (
          <CategoryForm
            key={dialog.category.id}
            action={renameCategory.bind(null, eventId, dialog.category.id)}
            initialValues={{ name: dialog.category.name }}
            submitLabel="Save name"
            onCancel={close}
            onSaved={onSaved}
          />
        )}
      </Dialog>

      <Dialog
        open={dialog?.kind === "add-expense"}
        onClose={close}
        title={dialog?.kind === "add-expense" ? `Add an expense to ${dialog.category.name}` : "Add an expense"}
      >
        {dialog?.kind === "add-expense" && (
          <ExpenseForm
            key={dialog.category.id}
            action={addExpense.bind(null, eventId, dialog.category.id)}
            initialValues={{ description: "", estimatedCost: "", actualCost: "" }}
            currency={currency}
            submitLabel="Add expense"
            onCancel={close}
            onSaved={onSaved}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.kind === "edit-expense"} onClose={close} title="Edit expense">
        {dialog?.kind === "edit-expense" && (
          <ExpenseForm
            key={dialog.expense.id}
            action={updateExpense.bind(null, eventId, dialog.expense.id)}
            initialValues={{
              description: dialog.expense.description,
              estimatedCost: centsToInput(dialog.expense.estimated_cents),
              actualCost: centsToInput(dialog.expense.actual_cents),
            }}
            currency={currency}
            submitLabel="Save expense"
            onCancel={close}
            onSaved={onSaved}
            onDelete={() => setDialog({ kind: "delete-expense", expense: dialog.expense })}
          />
        )}
      </Dialog>

      <ConfirmDeleteDialog
        open={dialog?.kind === "delete-category"}
        title={dialog?.kind === "delete-category" ? `Delete ${dialog.category.name}?` : "Delete category?"}
        description={
          dialog?.kind === "delete-category" && dialog.count > 0
            ? `This also deletes its ${dialog.count} ${dialog.count === 1 ? "expense" : "expenses"}. It can't be undone.`
            : "It can't be undone."
        }
        confirmLabel="Delete category"
        onClose={close}
        onConfirm={async () => {
          if (dialog?.kind !== "delete-category") return { ok: true };
          const result = await deleteCategory(eventId, dialog.category.id);
          if (result.ok) setAnnouncement(result.message ?? "Category deleted.");
          return result;
        }}
      />

      <ConfirmDeleteDialog
        open={dialog?.kind === "delete-expense"}
        title={dialog?.kind === "delete-expense" ? `Delete ${dialog.expense.description}?` : "Delete expense?"}
        description="It can't be undone."
        confirmLabel="Delete expense"
        onClose={close}
        onConfirm={async () => {
          if (dialog?.kind !== "delete-expense") return { ok: true };
          const result = await deleteExpense(eventId, dialog.expense.id);
          if (result.ok) setAnnouncement(result.message ?? "Expense deleted.");
          return result;
        }}
      />
    </div>
  );
}
