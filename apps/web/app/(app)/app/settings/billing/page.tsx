import type { Metadata } from "next";
import Link from "next/link";
import {
  formatEventDate,
  formatPlanPrice,
  isCurrency,
  parseBillingInterval,
  summarizePlan,
  type PlanSummary,
} from "@kims-planner/core";
import { PremiumBadge } from "@/components/premium/premium-badge";
import { UpgradePrompt } from "@/components/premium/upgrade-prompt";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { getMySubscription } from "@/lib/billing/premium";
import { isBillingEnabled } from "@/lib/billing/stripe";
import { openCustomerPortal } from "./actions";

export const metadata: Metadata = { title: "Plan & billing" };

function describe(summary: PlanSummary): { heading: string; detail: string } {
  const on = (d: string | null) => (d ? formatEventDate(d) : "the end of this period");
  switch (summary.plan) {
    case "trial":
      return { heading: "Premium free trial", detail: `Your trial ends on ${on(summary.endsOn)}. Your first payment is taken then unless you cancel.` };
    case "premium":
      return { heading: "Premium", detail: `Your plan renews on ${on(summary.renewsOn)}.` };
    case "canceling":
      return { heading: "Premium (cancelled)", detail: `You keep Premium until ${on(summary.endsOn)}. After that you’re on the free plan and keep all your data.` };
    case "past_due":
      return { heading: "Premium: payment problem", detail: "We couldn’t take your last payment. Update your card to keep Premium." };
    default:
      return { heading: "Free plan", detail: "1 event, with guests, budget, vendors, checklist and calendar." };
  }
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string; billing?: string }> }) {
  const [, subscription, params] = await Promise.all([requireUser(), getMySubscription(), searchParams]);
  const summary = summarizePlan(subscription, new Date());
  const { heading, detail } = describe(summary);
  const billingEnabled = isBillingEnabled();
  const price =
    subscription && isCurrency(subscription.currency) && subscription.price_interval
      ? `${formatPlanPrice(subscription.currency, parseBillingInterval(subscription.price_interval))} / ${subscription.price_interval}`
      : null;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="font-serif text-3xl text-plum md:text-4xl">Plan &amp; billing</h1>

      {params.checkout === "success" && summary.plan === "free" && (
        <p role="status" className="rounded-md border border-rosy/60 bg-ivory px-4 py-3 text-sm text-plum">
          Thank you! Stripe is confirming your subscription. Refresh this page in a few seconds.
        </p>
      )}
      {params.checkout === "success" && summary.plan !== "free" && (
        <p role="status" className="rounded-md border border-rosy/60 bg-ivory px-4 py-3 text-sm text-plum">
          Welcome to Premium! You can now{" "}
          <Link href="/app/events/new" className="font-medium underline underline-offset-4">
            create another event
          </Link>
          .
        </p>
      )}
      {params.billing === "error" && (
        <p role="alert" className="rounded-md border border-rosy/60 bg-ivory px-4 py-3 text-sm text-plum">
          We couldn’t open billing. Please try again in a moment.
        </p>
      )}

      <Card className="flex flex-col items-start gap-3 bg-ivory p-6 sm:p-8" data-testid="current-plan">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-cloak">Your plan</p>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-serif text-2xl text-plum">{heading}</h2>
          {summary.plan !== "free" && <PremiumBadge />}
        </div>
        {price && summary.plan !== "free" && <p className="text-sm text-plum">{price}</p>}
        <p className="text-sm text-cloak">{detail}</p>
        {billingEnabled && subscription?.stripe_customer_id && (
          <form action={openCustomerPortal} className="pt-2">
            <Button type="submit" variant={summary.plan === "past_due" ? "default" : "outline"}>
              {summary.plan === "past_due" ? "Update payment method" : "Manage billing"}
            </Button>
          </form>
        )}
      </Card>

      {summary.plan === "free" && (
        <UpgradePrompt
          title="Get more with Premium"
          description="Unlimited events now, with AI vendor outreach, a vendor reply hub, comparison and a planning assistant on the way."
        />
      )}

      <p className="text-sm text-plum">
        <Link href="/app/settings/account" className="underline underline-offset-4">
          Back to account settings
        </Link>
      </p>
    </div>
  );
}
