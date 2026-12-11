import { subscriptionUpdateFromStripe, type StripeSubscriptionLike, type SubscriptionUpdate } from "@kims-planner/core";

/** What the webhook needs from Stripe and the database (fakes in tests). */
export type WebhookDeps = {
  /** Checks the signature and parses the event; throws if it's not genuinely from Stripe. */
  verify: (payload: string, signature: string) => Promise<StripeEventLike>;
  /** Always fetch the subscription fresh, so events arriving out of order can't apply stale data. */
  retrieveSubscription: (id: string) => Promise<StripeSubscriptionLike>;
  findUserByCustomer: (customerId: string) => Promise<string | null>;
  applySubscription: (userId: string, update: SubscriptionUpdate) => Promise<void>;
  /** True to process; false if this delivery was already handled (or is being handled). */
  beginEvent: (id: string, type: string) => Promise<boolean>;
  finishEvent: (id: string, error: string | null) => Promise<void>;
};

export type StripeEventLike = { id: string; type: string; data: { object: Record<string, unknown> } };

export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
] as const;

const idOf = (value: unknown): string | null => {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string") return (value as { id: string }).id;
  return null;
};

/** The subscription an event is about, and a user id hint if the event carries one. */
function subscriptionRef(event: StripeEventLike): { subscriptionId: string | null; userHint: string | null } {
  const obj = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
      return {
        subscriptionId: obj.mode === "subscription" ? idOf(obj.subscription) : null,
        userHint: typeof obj.client_reference_id === "string" ? obj.client_reference_id : null,
      };
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return { subscriptionId: idOf(obj.id), userHint: null };
    case "invoice.payment_failed": {
      // Newer API versions keep it under parent.subscription_details.
      const parent = obj.parent as { subscription_details?: { subscription?: unknown } } | null | undefined;
      return { subscriptionId: idOf(parent?.subscription_details?.subscription) ?? idOf(obj.subscription), userHint: null };
    }
    default:
      return { subscriptionId: null, userHint: null };
  }
}

export async function processStripeEvent(event: StripeEventLike, deps: WebhookDeps): Promise<"applied" | "ignored"> {
  const { subscriptionId, userHint } = subscriptionRef(event);
  if (!subscriptionId) return "ignored";

  const subscription = await deps.retrieveSubscription(subscriptionId);
  const update = subscriptionUpdateFromStripe(subscription);
  const userId = update.userId ?? userHint ?? (await deps.findUserByCustomer(update.customerId));
  if (!userId) throw new Error(`No user found for Stripe customer ${update.customerId}`);

  await deps.applySubscription(userId, update);
  return "applied";
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * The whole webhook request: verify, skip duplicates, process, record the
 * outcome. A failure returns 500 so Stripe retries it, and the error is kept
 * in webhook_events (NFR-7).
 */
export async function handleStripeWebhook(payload: string, signature: string | null, deps: WebhookDeps): Promise<Response> {
  if (!signature) return json({ error: "Missing signature" }, 400);

  let event: StripeEventLike;
  try {
    event = await deps.verify(payload, signature);
  } catch {
    return json({ error: "Invalid signature" }, 400);
  }

  if (!(HANDLED_EVENTS as readonly string[]).includes(event.type)) return json({ received: true, ignored: true });

  if (!(await deps.beginEvent(event.id, event.type))) return json({ received: true, duplicate: true });

  try {
    const result = await processStripeEvent(event, deps);
    await deps.finishEvent(event.id, null);
    return json({ received: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await deps.finishEvent(event.id, message);
    return json({ error: "Processing failed" }, 500);
  }
}
