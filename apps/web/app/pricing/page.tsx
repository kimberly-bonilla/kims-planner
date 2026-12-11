import type { Metadata } from "next";
import Link from "next/link";
import {
  CURRENCIES,
  TRIAL_DAYS,
  formatPlanPrice,
  isCurrency,
  isPremium,
  parseBillingInterval,
  yearlySavingsPercent,
  type BillingInterval,
  type Currency,
} from "@kims-planner/core";
import { LaceBorder } from "@/components/brand/lace-border";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isBillingEnabled } from "@/lib/billing/stripe";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { startCheckout } from "../(app)/app/settings/billing/actions";

export const metadata: Metadata = { title: "Pricing" };
export const dynamic = "force-dynamic";

const FREE_FEATURES = ["1 event", "Guest list and RSVPs", "Budget tracker", "Vendor directory and favourites", "Checklist and calendar"];
const PREMIUM_FEATURES: { text: string; soon?: boolean }[] = [
  { text: "Everything in Free" },
  { text: "Unlimited events, with an event switcher" },
  { text: "AI vendor outreach: one inquiry to many vendors", soon: true },
  { text: "Every vendor reply in one hub", soon: true },
  { text: "Side-by-side vendor comparison", soon: true },
  { text: "AI planning assistant", soon: true },
];

const MESSAGES: Record<string, string> = {
  cancelled: "Checkout was cancelled. You haven’t been charged.",
  error: "We couldn’t open checkout. Please try again in a moment.",
  unavailable: "Premium is coming soon. You can’t subscribe just yet.",
};

/** Signed-in user (or null) without requiring a session: this page is public. */
async function optionalViewer() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const [{ data: profile }, { data: sub }] = await Promise.all([
      supabase.from("profiles").select("default_currency").eq("id", user.id).maybeSingle(),
      supabase.from("subscriptions").select("status, current_period_end, has_used_trial").maybeSingle(),
    ]);
    return {
      currency: isCurrency(profile?.default_currency) ? profile.default_currency : null,
      premium: isPremium(sub, new Date()),
      hasUsedTrial: Boolean(sub?.has_used_trial),
    };
  } catch {
    return null;
  }
}

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ currency?: string; interval?: string; checkout?: string; billing?: string }>;
}) {
  const params = await searchParams;
  const viewer = await optionalViewer();
  const currency: Currency = isCurrency(params.currency) ? params.currency : (viewer?.currency ?? "usd");
  const interval = parseBillingInterval(params.interval);
  const billingEnabled = isBillingEnabled();
  const message = MESSAGES[params.checkout ?? ""] ?? MESSAGES[params.billing ?? ""];
  const href = (c: Currency, i: BillingInterval) => `/pricing?currency=${c}&interval=${i}`;
  const savings = yearlySavingsPercent(currency);

  return (
    <main className="flex min-h-dvh flex-col items-center bg-chablis px-4 py-10">
      <Link href="/" aria-label="Kim's Planner home" className="mb-8 rounded-md">
        <Wordmark size="sm" />
      </Link>

      <div className="flex w-full max-w-4xl flex-col items-center gap-6">
        <div className="text-center">
          <h1 className="font-serif text-4xl text-plum md:text-5xl">Plan every detail, together</h1>
          <p className="mt-3 text-plum">
            Start free. Try Premium free for {TRIAL_DAYS} days, then pick monthly or yearly.
          </p>
        </div>

        {message && (
          <p role="status" className="rounded-md border border-rosy/60 bg-ivory px-4 py-3 text-sm text-plum">
            {message}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-4">
          <nav aria-label="Billing period" className="flex rounded-full border border-plum/30 bg-ivory p-1">
            {(["month", "year"] as const).map((i) => (
              <Link
                key={i}
                href={href(currency, i)}
                aria-current={i === interval ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center rounded-full px-4 text-sm font-medium",
                  i === interval ? "bg-plum text-white" : "text-plum hover:bg-chablis",
                )}
              >
                {i === "month" ? "Monthly" : `Yearly (save ${savings}%)`}
              </Link>
            ))}
          </nav>
          <nav aria-label="Currency" className="flex rounded-full border border-plum/30 bg-ivory p-1">
            {CURRENCIES.map((c) => (
              <Link
                key={c}
                href={href(c, interval)}
                aria-current={c === currency ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center rounded-full px-4 text-sm font-medium uppercase",
                  c === currency ? "bg-plum text-white" : "text-plum hover:bg-chablis",
                )}
              >
                {c}
              </Link>
            ))}
          </nav>
        </div>

        <div className="grid w-full gap-6 md:grid-cols-2">
          <Card className="flex flex-col gap-4 bg-ivory p-6 sm:p-8">
            <h2 className="font-serif text-2xl text-plum">Free</h2>
            <p>
              <span className="font-serif text-4xl text-plum">{currency === "cad" ? "CA$0" : "US$0"}</span>
            </p>
            <ul className="flex flex-col gap-2 text-sm text-cloak">
              {FREE_FEATURES.map((f) => (
                <li key={f}>✓ {f}</li>
              ))}
            </ul>
            <div className="mt-auto pt-2">
              <Button asChild variant="outline">
                <Link href={viewer ? "/app" : "/signup"}>{viewer ? "Go to your planner" : "Start free"}</Link>
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col gap-4 overflow-hidden bg-ivory" data-testid="premium-plan">
            <LaceBorder />
            <div className="flex flex-col gap-4 px-6 pb-6 sm:px-8 sm:pb-8">
              <h2 className="font-serif text-2xl text-plum">Premium</h2>
              <p>
                <span className="font-serif text-4xl text-plum" data-testid="premium-price">
                  {formatPlanPrice(currency, interval)}
                </span>
                <span className="text-sm text-cloak"> / {interval === "month" ? "month" : "year"}</span>
              </p>
              <ul className="flex flex-col gap-2 text-sm text-cloak">
                {PREMIUM_FEATURES.map((f) => (
                  <li key={f.text}>
                    ✓ {f.text}
                    {f.soon && <span className="ml-2 text-xs italic">(coming soon)</span>}
                  </li>
                ))}
              </ul>
              <div className="mt-auto flex flex-col items-start gap-2 pt-2">
                <PremiumAction
                  billingEnabled={billingEnabled}
                  viewer={viewer}
                  currency={currency}
                  interval={interval}
                />
              </div>
            </div>
          </Card>
        </div>

        <p className="max-w-xl text-center text-xs text-plum">
          Prices in {currency === "cad" ? "Canadian" : "US"} dollars. Cancel any time in Plan &amp; billing; you keep
          Premium until the end of the period you paid for.
        </p>
      </div>
    </main>
  );
}

function PremiumAction({
  billingEnabled,
  viewer,
  currency,
  interval,
}: {
  billingEnabled: boolean;
  viewer: Awaited<ReturnType<typeof optionalViewer>>;
  currency: Currency;
  interval: BillingInterval;
}) {
  if (viewer?.premium) {
    return (
      <Button asChild>
        <Link href="/app/settings/billing">You have Premium: manage billing</Link>
      </Button>
    );
  }
  if (!billingEnabled) {
    return (
      <>
        <Button disabled>Premium is coming soon</Button>
        <p className="text-xs text-cloak">Subscriptions open shortly. Everything in Free works today.</p>
      </>
    );
  }
  const label = viewer?.hasUsedTrial ? "Subscribe to Premium" : `Start your ${TRIAL_DAYS}-day free trial`;
  if (!viewer) {
    return (
      <Button asChild>
        <Link href={`/login?next=${encodeURIComponent(`/pricing?currency=${currency}&interval=${interval}`)}`}>{label}</Link>
      </Button>
    );
  }
  return (
    <form action={startCheckout}>
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="interval" value={interval} />
      <Button type="submit">{label}</Button>
      {!viewer.hasUsedTrial && (
        <p className="mt-2 text-xs text-cloak">You won’t be charged until the trial ends. Cancel before then and you pay nothing.</p>
      )}
    </form>
  );
}
