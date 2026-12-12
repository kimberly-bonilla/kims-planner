"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  SUGGESTED_CATEGORIES,
  categorySchema,
  centsToDecimalString,
  expenseSchema,
  firstFieldErrors,
} from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { READ_ONLY_EVENT_MESSAGE, isEventReadOnly } from "@/lib/event-access";
import type { FormState, SimpleResult } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";

export type CategoryFormValues = { name: string };
export type ExpenseFormValues = { description: string; estimatedCost: string; actualCost: string };

const uuid = z.uuid();
const validIds = (...ids: string[]) => ids.every((id) => uuid.safeParse(id).success);
const GENERIC = "Something went wrong saving your budget. Please try again.";
const UNIQUE_VIOLATION = "23505";

/** Refresh the budget page and the dashboard's budget card. */
function refresh(eventId: string) {
  revalidatePath(`/app/events/${eventId}`, "layout");
}

const money = (cents: number | null) => (cents === null ? null : centsToDecimalString(cents));

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

/** Adds any suggested categories (BUD-1) the event doesn't have yet. */
export async function addSuggestedCategories(eventId: string): Promise<SimpleResult> {
  await requireUser();
  if (!validIds(eventId)) return { ok: false, message: GENERIC };
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("budget_categories")
    .select("name, sort_order")
    .eq("event_id", eventId);
  if (readError) return { ok: false, message: GENERIC };

  const have = new Set((existing ?? []).map((c) => c.name.toLowerCase()));
  let order = Math.max(-1, ...(existing ?? []).map((c) => c.sort_order));
  const rows = SUGGESTED_CATEGORIES.filter((name) => !have.has(name.toLowerCase())).map((name) => ({
    event_id: eventId,
    name,
    sort_order: ++order,
  }));
  if (rows.length === 0) return { ok: true, message: "You already have all the suggested categories." };

  const { error } = await supabase.from("budget_categories").insert(rows);
  if (error) return { ok: false, message: GENERIC };
  refresh(eventId);
  return { ok: true, message: `Added ${rows.length} categories.` };
}

export async function createCategory(
  eventId: string,
  _prev: FormState<CategoryFormValues>,
  formData: FormData,
): Promise<FormState<CategoryFormValues>> {
  await requireUser();
  const values = { name: String(formData.get("name") ?? "") };
  if (!validIds(eventId)) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("budget_categories")
    .select("sort_order")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase
    .from("budget_categories")
    .insert({ event_id: eventId, name: parsed.data.name, sort_order: (last?.sort_order ?? -1) + 1 });
  if (error?.code === UNIQUE_VIOLATION) {
    return { status: "error", fieldErrors: { name: `You already have a category called “${parsed.data.name}”.` }, values };
  }
  if (error) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `${parsed.data.name} was added.` };
}

export async function renameCategory(
  eventId: string,
  categoryId: string,
  _prev: FormState<CategoryFormValues>,
  formData: FormData,
): Promise<FormState<CategoryFormValues>> {
  await requireUser();
  const values = { name: String(formData.get("name") ?? "") };
  if (!validIds(eventId, categoryId)) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("budget_categories")
    .update({ name: parsed.data.name })
    .eq("id", categoryId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error?.code === UNIQUE_VIOLATION) {
    return { status: "error", fieldErrors: { name: `You already have a category called “${parsed.data.name}”.` }, values };
  }
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `Renamed to ${parsed.data.name}.` };
}

/** Deletes a category and (by cascade) its expenses. */
export async function deleteCategory(eventId: string, categoryId: string): Promise<SimpleResult> {
  await requireUser();
  if (!validIds(eventId, categoryId)) return { ok: false, message: GENERIC };
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("budget_categories")
    .delete()
    .eq("id", categoryId)
    .eq("event_id", eventId)
    .select("name")
    .maybeSingle();
  if (error || !data) return { ok: false, message: "That category couldn't be deleted. Please try again." };

  refresh(eventId);
  return { ok: true, message: `${data.name} was deleted.` };
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

function readExpense(formData: FormData): ExpenseFormValues {
  return {
    description: String(formData.get("description") ?? ""),
    estimatedCost: String(formData.get("estimatedCost") ?? ""),
    actualCost: String(formData.get("actualCost") ?? ""),
  };
}

export async function addExpense(
  eventId: string,
  categoryId: string,
  _prev: FormState<ExpenseFormValues>,
  formData: FormData,
): Promise<FormState<ExpenseFormValues>> {
  await requireUser();
  const values = readExpense(formData);
  if (!validIds(eventId, categoryId)) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = expenseSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // The composite foreign key rejects a category from another event.
  const { error } = await supabase.from("expenses").insert({
    event_id: eventId,
    category_id: categoryId,
    description: parsed.data.description,
    estimated_cost: money(parsed.data.estimatedCost),
    actual_cost: money(parsed.data.actualCost),
  });
  if (error) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `${parsed.data.description} was added.` };
}

export async function updateExpense(
  eventId: string,
  expenseId: string,
  _prev: FormState<ExpenseFormValues>,
  formData: FormData,
): Promise<FormState<ExpenseFormValues>> {
  await requireUser();
  const values = readExpense(formData);
  if (!validIds(eventId, expenseId)) return { status: "error", message: GENERIC, values };
  if (await isEventReadOnly(eventId)) return { status: "error", message: READ_ONLY_EVENT_MESSAGE, values };

  const parsed = expenseSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .update({
      description: parsed.data.description,
      estimated_cost: money(parsed.data.estimatedCost),
      actual_cost: money(parsed.data.actualCost),
    })
    .eq("id", expenseId)
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error || !data) return { status: "error", message: GENERIC, values };

  refresh(eventId);
  return { status: "saved", message: `${parsed.data.description} was updated.` };
}

export async function deleteExpense(eventId: string, expenseId: string): Promise<SimpleResult> {
  await requireUser();
  if (!validIds(eventId, expenseId)) return { ok: false, message: GENERIC };
  if (await isEventReadOnly(eventId)) return { ok: false, message: READ_ONLY_EVENT_MESSAGE };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .delete()
    .eq("id", expenseId)
    .eq("event_id", eventId)
    .select("description")
    .maybeSingle();
  if (error || !data) return { ok: false, message: "That expense couldn't be deleted. Please try again." };

  refresh(eventId);
  return { ok: true, message: `${data.description} was deleted.` };
}
