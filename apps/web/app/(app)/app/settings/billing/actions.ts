"use server";

import { redirect } from "next/navigation";
import { TRIAL_DAYS, isCurrency, isPremium, parseBillingInterval } from "@kims-planner/core";
import { requireUser } from "@/lib/auth";
import { getMySubscription } from "@/lib/billing/premium";
import { stripeClient, stripeSettings } from "@/lib/billing/stripe";
import { siteOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Sends the user to Stripe Checkout for Premium (PRM-2). The 3-day trial is
 * offered once per person. Prices come from the server's settings; the form
 * only says which one.
 */
export async function startCheckout(formData: FormData) {
  const user = await requireUser();
  const settings = stripeSettings();
  const admin = createAdminClient();
  if (!settings || !admin) redirect("/pricing?billing=unavailable");

  const interval = parseBillingInterval(formData.get("interval"));
  const rawCurrency = formData.get("currency");
  const currency = isCurrency(rawCurrency) ? rawCurrency : user.defaultCurrency;

  const subscription = await getMySubscription();
  if (isPremium(subscription, new Date())) redirect("/app/settings/billing");

  const stripe = stripeClient(settings.secretKey);
  const origin = await siteOrigin();

  let url: string | null = null;
  try {
    let customerId = subscription?.stripe_customer_id ?? null;
    if (!customerId) {
      const customer = await stripe.customers.create(
        { email: user.email, name: user.name || undefined, metadata: { user_id: user.id } },
        // A double click reuses the same customer instead of making two.
        { idempotencyKey: `customer-${user.id}` },
      );
      customerId = customer.id;
      const { error } = await admin.rpc("set_stripe_customer", { target_user_id: user.id, customer_id: customerId });
      if (error) throw new Error(error.message);
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: settings.prices[currency][interval], quantity: 1 }],
      subscription_data: {
        metadata: { user_id: user.id },
        ...(subscription?.has_used_trial ? {} : { trial_period_days: TRIAL_DAYS }),
      },
      success_url: `${origin}/app/settings/billing?checkout=success`,
      cancel_url: `${origin}/pricing?checkout=cancelled&currency=${currency}&interval=${interval}`,
    });
    url = session.url;
  } catch (error) {
    console.error("startCheckout failed", error);
  }

  // redirect() works by throwing, so it stays outside the try block.
  redirect(url ?? "/pricing?billing=error");
}

/** Stripe's Customer Portal: change plan, update the card, cancel (INT-4). */
export async function openCustomerPortal() {
  await requireUser();
  const settings = stripeSettings();
  const subscription = await getMySubscription();
  const customerId = subscription?.stripe_customer_id;
  if (!settings || !customerId) redirect("/app/settings/billing");

  let url: string | null = null;
  try {
    const session = await stripeClient(settings.secretKey).billingPortal.sessions.create({
      customer: customerId,
      return_url: `${await siteOrigin()}/app/settings/billing`,
    });
    url = session.url;
  } catch (error) {
    console.error("openCustomerPortal failed", error);
  }
  redirect(url ?? "/app/settings/billing?billing=error");
}
