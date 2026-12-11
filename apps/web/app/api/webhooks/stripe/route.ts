import type { StripeSubscriptionLike, SubscriptionUpdate } from "@kims-planner/core";
import { stripeClient, stripeSettings } from "@/lib/billing/stripe";
import { handleStripeWebhook, type StripeEventLike, type WebhookDeps } from "@/lib/billing/stripe-webhook";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Stripe → Kim's Planner subscription sync (INT-2, INT-3). Set up in docs/stripe-setup.md. */
export async function POST(request: Request) {
  const settings = stripeSettings();
  const admin = createAdminClient();
  if (!settings?.webhookSecret || !admin) {
    return Response.json({ error: "Billing is not set up" }, { status: 503 });
  }
  const stripe = stripeClient(settings.secretKey);
  const webhookSecret = settings.webhookSecret;

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as unknown;
  };

  const deps: WebhookDeps = {
    verify: async (payload, signature) =>
      (await stripe.webhooks.constructEventAsync(payload, signature, webhookSecret)) as unknown as StripeEventLike,
    retrieveSubscription: async (id) => (await stripe.subscriptions.retrieve(id)) as unknown as StripeSubscriptionLike,
    findUserByCustomer: async (customerId) => {
      const { data } = await admin.from("subscriptions").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
      return (data?.user_id as string | undefined) ?? null;
    },
    applySubscription: async (userId: string, u: SubscriptionUpdate) => {
      await rpc("apply_stripe_subscription", {
        target_user_id: userId,
        customer_id: u.customerId,
        subscription_id: u.subscriptionId,
        new_status: u.status,
        new_interval: u.interval,
        new_currency: u.currency,
        new_trial_end: u.trialEnd,
        new_period_end: u.currentPeriodEnd,
        new_cancel_at_period_end: u.cancelAtPeriodEnd,
      });
    },
    beginEvent: async (id, type) => (await rpc("begin_webhook_event", { event_id: id, event_source: "stripe", event_type: type })) === true,
    finishEvent: async (id, error) => {
      await rpc("finish_webhook_event", { event_id: id, failure: error });
    },
  };

  // The raw body: the signature is computed over the exact bytes Stripe sent.
  return handleStripeWebhook(await request.text(), request.headers.get("stripe-signature"), deps);
}
