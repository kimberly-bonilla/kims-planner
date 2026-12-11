import "server-only";
import { cache } from "react";
import { isPremium, type SubscriptionSnapshot } from "@kims-planner/core";
import { createClient } from "@/lib/supabase/server";

export type MySubscription = SubscriptionSnapshot & { stripe_customer_id: string | null };

/** The signed-in user's subscription row (RLS: their own only), or null. Cached per request. */
export const getMySubscription = cache(async (): Promise<MySubscription | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("subscriptions")
    .select("status, current_period_end, trial_end, cancel_at_period_end, price_interval, currency, has_used_trial, stripe_customer_id")
    .maybeSingle<MySubscription>();
  if (error) return null;
  return data;
});

/**
 * Whether the signed-in user has Premium right now. This decides what to
 * show; the database (public.is_premium) enforces the same rule on writes.
 */
export const getIsPremium = cache(async (): Promise<boolean> => isPremium(await getMySubscription(), new Date()));
