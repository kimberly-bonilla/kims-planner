import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { isCurrency, type Currency } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user and their profile, or a redirect to /login.
 * Cached per request so layouts and pages can both call it.
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, default_currency, active_event_id, kept_event_chosen_at")
    .eq("id", user.id)
    .maybeSingle();

  const defaultCurrency: Currency = isCurrency(profile?.default_currency) ? profile.default_currency : "usd";

  return {
    id: user.id,
    email: user.email ?? "",
    name: profile?.display_name ?? (user.user_metadata?.display_name as string | undefined) ?? "",
    defaultCurrency,
    /** The event the app opens (event switcher). May point at nothing; see pickCurrentEvent. */
    activeEventId: (profile?.active_event_id as string | null | undefined) ?? null,
    /** When the user last chose their kept event (Slice 13b); null if never. */
    keptEventChosenAt: (profile?.kept_event_chosen_at as string | null | undefined) ?? null,
  };
});

/**
 * True when the signed-in user is a vendor admin (profiles.is_admin, set by
 * hand in SQL). Cached per request. Row Level Security enforces the same rule
 * in the database, so this only decides what to show and what to attempt.
 */
export const isAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true;
});

/**
 * For admin pages: signed in (or a redirect to /login), and an admin, or a 404.
 * A 404 (not "forbidden") so the admin area's existence isn't revealed.
 * Call it in every admin page, not only the layout: layouts don't re-run on
 * every navigation.
 */
export async function requireAdmin() {
  const user = await requireUser();
  if (!(await isAdmin())) notFound();
  return user;
}
