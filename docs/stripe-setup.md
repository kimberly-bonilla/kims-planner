# Setting up Stripe for Premium

Kim's Planner takes Premium payments through Stripe. The code is ready, but it
stays switched off until the settings below are filled in. Until then the
pricing page shows **"Premium is coming soon"** and nothing else changes.

You do these steps yourself: they involve your Stripe account and secret keys.
Start in **test mode** (fake cards, no real money). Do it all again in live mode
only when you're ready to launch.

Time: about 30 minutes.

---

## 1. Create a Stripe account

1. Go to <https://dashboard.stripe.com/register> and sign up.
2. You don't need to activate payments yet. Test mode works straight away.
3. Make sure the **Test mode** switch (top right of the Dashboard) is **on**.
   Everything below happens in test mode.

## 2. Create the product and its four prices

1. Dashboard → **Product catalog** → **Add product**.
2. Name: `Kim's Planner Premium`. Description: `Unlimited events and AI vendor outreach.`
3. Add the first price:
   - Pricing model: **Standard pricing**, **Recurring**
   - Amount: `9.99`, currency **USD**, billing period **Monthly**
4. Save, then open the product and click **Add another price** for each of these:

   | Amount | Currency | Billing period | Setting name |
   |---|---|---|---|
   | 9.99 | USD | Monthly | `STRIPE_PRICE_USD_MONTHLY` |
   | 99.00 | USD | Yearly | `STRIPE_PRICE_USD_YEARLY` |
   | 9.99 | CAD | Monthly | `STRIPE_PRICE_CAD_MONTHLY` |
   | 99.00 | CAD | Yearly | `STRIPE_PRICE_CAD_YEARLY` |

5. Each price has an ID starting with `price_` (click the price to see it).
   Copy all four into a note next to its setting name. These aren't secret.

Don't add a free trial to the prices: the app adds the 3-day trial itself, and
only for people who haven't had one.

## 3. Turn on the Customer Portal

This is the page where subscribers change plan, update their card or cancel.

1. Dashboard → **Settings** → **Billing** → **Customer portal**.
2. Turn on: **Cancel subscriptions** (choose *At the end of the billing
   period*), **Update payment methods**, and **Switch plans**. Add all four
   prices under the product.
3. Under **Business information**, add links to your terms and privacy policy
   when you have them (Slice 26). Save.

## 4. Get your secret key

1. Dashboard → **Developers** → **API keys**.
2. Copy the **Secret key** (`sk_test_...`). **This one is secret.** Never paste it
   into chat, email, GitHub or anywhere public.

## 5. Add the webhook

Stripe tells the app about new subscriptions, renewals and cancellations through
a webhook.

1. Dashboard → **Developers** → **Webhooks** → **Add endpoint**.
2. Endpoint URL: `https://kims-planner-kimberlyb.vercel.app/api/webhooks/stripe`
3. Select these events:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
4. Save, then click **Reveal** under **Signing secret** and copy it (`whsec_...`).
   This is also secret.

## 6. Get the Supabase service role key

The webhook updates subscriptions with this key, which bypasses the database's
security rules. It is used only on the server.

1. Supabase Dashboard → your project → **Project Settings** → **API Keys**.
2. Copy the **service_role** key (or a **secret** key, `sb_secret_...`). Secret.

## 7. Add the settings to Vercel

1. Vercel → the `kims-planner` project → **Settings** → **Environment Variables**.
2. Add each of these, for **Production** and **Preview**:

   | Name | Value |
   |---|---|
   | `SUPABASE_SERVICE_ROLE_KEY` | from step 6 |
   | `STRIPE_SECRET_KEY` | `sk_test_...` from step 4 |
   | `STRIPE_WEBHOOK_SECRET` | `whsec_...` from step 5 |
   | `STRIPE_PRICE_USD_MONTHLY` | `price_...` |
   | `STRIPE_PRICE_USD_YEARLY` | `price_...` |
   | `STRIPE_PRICE_CAD_MONTHLY` | `price_...` |
   | `STRIPE_PRICE_CAD_YEARLY` | `price_...` |

   None of them start with `NEXT_PUBLIC_`. That keeps them out of the browser.
3. **Deployments** → the latest one → **⋯** → **Redeploy**, so the new
   settings take effect.

## 8. Try it

1. Open `/pricing` on the live site. The button now says **Start your 3-day
   free trial**.
2. Log in, pick a plan and use Stripe's test card: `4242 4242 4242 4242`, any
   future date, any CVC, any postcode.
3. You land on **Plan & billing**, which shows **Premium free trial** within a
   few seconds.
4. Create a second event. The event switcher appears above each page.
5. Click **Manage billing** to open the Customer Portal, then cancel. The page
   says when Premium ends.
6. In Stripe → **Developers** → **Webhooks** → your endpoint, every delivery
   should show **200**. A failed one shows the error, and so does the
   `webhook_events` table in Supabase.

Other test cards: `4000 0000 0000 0341` (payment fails after the trial),
`4000 0025 0000 3155` (asks for 3-D Secure).

## Running it on your own computer (optional)

To test checkout locally, add the same seven settings to `apps/web/.env.local`.
Stripe can't reach `localhost`, so forward webhooks with the Stripe CLI:

```
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

`stripe listen` prints its own `whsec_...` secret. Use that one as
`STRIPE_WEBHOOK_SECRET` in `.env.local`, not the Dashboard's.

## Going live (at launch, Slice 26)

1. Activate your Stripe account (business details, bank account).
2. Switch the Dashboard to live mode and repeat steps 2–5. Live mode has its
   own prices, keys (`sk_live_...`) and webhook secret.
3. Put the live values in Vercel for **Production** only. Keep the test values
   for **Preview**.
