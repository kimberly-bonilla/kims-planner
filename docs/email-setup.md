# Setting up email sending (Resend)

Kim's Planner sends each vendor inquiry from your own domain through
[Resend](https://resend.com). The code is ready, but sending stays switched
off until the settings below are filled in. Until then, approved inquiries
show **"Sending from the app is coming soon"** and nothing is sent.

You do these steps yourself: they involve your domain, your Resend account
and a secret API key. Never paste the key into chat or a file in the
repository.

Time: about 30 minutes, plus waiting for DNS (usually minutes, up to a day).

**Cost:** Resend's free plan covers 3,000 emails a month (sent and received
together), at most 100 a day. That's enough for testing and early users; the
next plan is $20/month.

---

## 1. Your domain

You bought `kimsplanner.com` in Vercel. You'll use two addresses on it:

| Setting | Value | What it's for |
|---|---|---|
| Sending address | `outreach@kimsplanner.com` | The **From** address on every inquiry. Vendors see `"Jordan Reyes via Kim's Planner" <outreach@kimsplanner.com>`. |
| Reply domain | `reply.kimsplanner.com` | Vendors reply to `reply+<token>@reply.kimsplanner.com`; the token tells the app which conversation it belongs to (Slice 17). |

DNS records go in Vercel → **Settings** → **Domains** → `kimsplanner.com`
→ **DNS Records** (or the **Domains** tab of your Vercel account). For each
record, copy the **type**, **name** and **value** exactly as Resend shows them.
Vercel adds `.kimsplanner.com` to names for you: if Resend says
`resend._domainkey`, enter just that.

## 2. Create a Resend account

Sign up at <https://resend.com/signup>. Your usual email (Gmail is fine) is
the login; vendors never see it.

## 3. Verify the sending domain

1. Resend → **Domains** → **Add Domain** → `kimsplanner.com`.
2. Resend shows the records to add in Vercel, typically:
   - **DKIM**: a `TXT` record named `resend._domainkey`.
   - **SPF**: an `MX` record and a `TXT` record named `send`.
3. Also add a **DMARC** record, which helps delivery:
   `TXT`, name `_dmarc`, value `v=DMARC1; p=none;`
4. Back in Resend, click **Verify DNS Records** and wait until the domain
   shows **Verified**.

Until the domain is verified, Resend only lets you send to your own address.

## 4. Set up replies (receiving)

Do this now, even though the app reads replies from Slice 17: without it,
vendors' replies would bounce.

1. Resend → **Domains** → **Add Domain** → `reply.kimsplanner.com`
   (the free plan allows three domains).
2. Turn on **Receiving** for it, and add the `MX` record Resend shows in
   Vercel (name `reply`).
3. Click **Verify** and wait for it to show as verified.

Replies are kept in Resend's dashboard (received emails) as well as being
sent to the app (step 8). Received emails count toward the 3,000 a month.

## 5. Create an API key

Resend → **API Keys** → **Create API Key**:
- Name: `Kim's Planner`
- Permission: **Sending access**
- Domain: `kimsplanner.com`

Copy the key (it starts with `re_`); Resend shows it only once.

## 6. Add the settings to Vercel

Vercel → your project → **Settings** → **Environment Variables**. Tick
**Production** and **Preview** for each:

| Name | Value |
|---|---|
| `RESEND_API_KEY` | the API key |
| `EMAIL_FROM_ADDRESS` | `outreach@kimsplanner.com` |
| `EMAIL_REPLY_DOMAIN` | `reply.kimsplanner.com` |

`SUPABASE_SERVICE_ROLE_KEY` must also be set (it already is, for Stripe):
the app uses it to record each send.

Then **redeploy**, because Vercel reads settings when it builds.

## 7. Test it

1. On the preview (or live) site, sign in with a Premium account.
2. As the admin, add a test vendor in **Admin → Vendors** whose email is
   **your own address**, save it to your event, start an inquiry to it,
   write and approve the email, then **Send to 1 vendor**.
3. Check your inbox (and spam, the first time): the email should come from
   *"Your name via Kim's Planner"*, and **Reply** should go to
   `reply+…@reply.kimsplanner.com`.
4. In Resend → **Emails**, it shows as **Delivered**.
5. Reply to it, and check the reply appears in Resend's received emails.

## 8. Bring replies into the app (Slice 17)

Resend tells the app about each reply through a **webhook**, and the app then
reads the reply with a second API key.

1. **A key that can read received emails.** Resend → **API Keys** →
   **Create API Key**: name `Kim's Planner receiving`, permission
   **Full access** (sending-only keys can't read received emails). Copy it.
2. **The webhook.** Resend → **Webhooks** → **Add Webhook**:
   - Endpoint URL: `https://www.kimsplanner.com/api/webhooks/resend`
     (with `www`: the address without it redirects, and webhooks don't
     follow redirects).
   - Events: **email.received** only.
   - Create it, open it, and copy the **Signing Secret** (starts with
     `whsec_`).
3. **Vercel** → **Settings** → **Environment Variables**, ticking
   **Production** and **Preview**:

   | Name | Value |
   |---|---|
   | `RESEND_RECEIVING_API_KEY` | the Full access key |
   | `RESEND_WEBHOOK_SECRET` | the signing secret |

   Then **redeploy**.
4. **Test it on the live site** (the webhook points there; preview sites
   are behind Vercel's sign-in, so Resend can't reach them). Send an inquiry
   to a test vendor with your own address, reply to it from your inbox
   with a small attachment, and within a minute:
   - **Messages** shows the reply (without your quoted email) and the file;
   - the vendor is **Replied** in **My vendors**;
   - the bell has "… replied to your inquiry", and the same arrives by
     email from Kim's Planner.

The links in that email use the site's production address. To use another,
set `SITE_URL` (for example `https://www.kimsplanner.com`).

## Limits

Each user can email **25 vendors a day** and send **5 inquiries an hour**.
These protect your domain's reputation. They're in the database
(`public.send_limit`) and in `SEND_LIMITS` in `packages/core`. Resend's free
plan adds its own limit of 100 emails a day across all users. Replies and
reply notifications count toward it too.

From each reply, the app keeps up to **10 files**, each up to **10 MB**.

## If something goes wrong

- **"Sending from the app is coming soon"**: one of the three settings (or
  the service-role key) is missing, or the site wasn't redeployed.
- **A vendor shows "Failed"**: Vercel's logs have a line starting
  `Inquiry send failed:` with Resend's reason. Common ones:
  - `401`/`403` with `invalid_api_key` or `restricted_api_key`: the key is
    wrong, or limited to another domain.
  - `403` with `validation_error` about the domain: `kimsplanner.com` isn't
    verified yet, or `EMAIL_FROM_ADDRESS` uses a different domain.
  - `429` with `daily_quota_exceeded`: the free plan's 100 a day is used up.
- **A reply doesn't show up in Messages**: in Resend → **Webhooks**, open
  the webhook and look at its recent deliveries.
  - `401`: `RESEND_WEBHOOK_SECRET` doesn't match the webhook's signing
    secret (or the site wasn't redeployed).
  - `503`: a receiving setting is missing in Vercel.
  - `500`: Vercel's logs have a line starting `Inbound email failed:`.
    `restricted_api_key` means `RESEND_RECEIVING_API_KEY` isn't a Full
    access key. Resend retries these automatically.
  - `200` but nothing shows: the email didn't go to a `reply+…` address
    the app knows. It's kept in the `inbound_failures` table with the
    reason (Supabase → Table Editor).
- **No email about a reply**: Vercel's logs have
  `Reply notification email failed:` with the reason. The reply itself is
  still in Messages.
