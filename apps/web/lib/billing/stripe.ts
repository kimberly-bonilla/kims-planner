import "server-only";
import Stripe from "stripe";
import type { BillingInterval, Currency } from "@kims-planner/core";

export type StripeSettings = {
  secretKey: string;
  webhookSecret: string | null;
  prices: Record<Currency, Record<BillingInterval, string>>;
};

/**
 * Stripe settings from the environment, or null until they're all set (see
 * docs/stripe-setup.md). While null, the app shows "Premium is coming soon"
 * instead of an Upgrade button, and nothing else changes.
 */
export function stripeSettings(): StripeSettings | null {
  const env = process.env;
  const secretKey = env.STRIPE_SECRET_KEY;
  const prices = {
    usd: { month: env.STRIPE_PRICE_USD_MONTHLY, year: env.STRIPE_PRICE_USD_YEARLY },
    cad: { month: env.STRIPE_PRICE_CAD_MONTHLY, year: env.STRIPE_PRICE_CAD_YEARLY },
  };
  const all = [prices.usd.month, prices.usd.year, prices.cad.month, prices.cad.year];
  if (!secretKey || !env.SUPABASE_SERVICE_ROLE_KEY || all.some((p) => !p)) return null;
  return {
    secretKey,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || null,
    prices: prices as StripeSettings["prices"],
  };
}

export function isBillingEnabled() {
  return stripeSettings() !== null;
}

let client: { key: string; stripe: Stripe } | null = null;

export function stripeClient(secretKey: string): Stripe {
  if (client?.key !== secretKey) {
    client = { key: secretKey, stripe: new Stripe(secretKey, { appInfo: { name: "Kim's Planner" } }) };
  }
  return client.stripe;
}
