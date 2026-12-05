# Stripe Billing, Plans & Subscriptions

Shipwright integrates **Stripe** (`stripe@^23.2.0` in `package.json:78`) for recurring workspace subscriptions, one-time AI credit top-ups, self-service billing management, and idempotent webhook synchronization. Zero card numbers or payment credentials ever touch Shipwright's servers or PostgreSQL database (`src/lib/legal/policies.ts:105`).

---

## 1. Plans, Pricing & Allowances

Built-in tiers are defined in `BUILT_IN_TIERS` (`src/lib/admin/planSchema.ts:72-93`) and stored as a validated JSON document under `settings.key = 'plans.catalogue'` (`src/lib/admin/plans.ts:15-26`):

| Tier (`planKey`) | Monthly Price | Annual Price (20% off) | Seats (`members`) | Active Concepts | Monthly AI Credits | Storage | Print Jobs / mo |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Maker** (`maker`) | `$20/mo` | `$192/yr` | `1` | `5` | `500` | `1,000 MB` | `50` |
| **Studio** (`studio`) | `$40/mo` | `$384/yr` | `5` | `25` | `2,000` | `10,000 MB` | `250` |

- **Enforcement:** `assertConceptQuota()` (`src/lib/billing/subscriptions.ts:391-408`) blocks non-admin concept creation with HTTP `402` once non-archived concepts reach the tier cap. `consumeCredits()` (`src/lib/billing/subscriptions.ts:286-339`) acquires a `pg_advisory_xact_lock` on `credits:<scopeKey>:<YYYY-MM>` and atomically debits `ai_credit_ledger` before any Dual-Fleet agent runs.
- **Fallback when Stripe is unconfigured:** `getStripeSettings()` (`src/lib/admin/stripe.ts:34-50`) never throws when keys are absent. Instead, `POST /api/billing/checkout` returns HTTP `503` with `{ fallback: "early-access" }` (`src/app/api/billing/checkout/route.ts:33-38`), and `PlanCardsClient` (`src/components/welcome/PlanCardsClient.tsx:72-75`) routes the visitor cleanly to the Founding-50 early-access form.

---

## 2. 1-Click Sync Plans to Stripe

Rather than manually copying Stripe Price IDs across dashboards, platform administrators use **Sync Plans to Stripe** inside **Admin -> Pricing and tiers** (`src/components/admin/PricingTab.tsx:261-278`):

1. Clicking **Sync Plans to Stripe** calls `POST /api/admin/plans/sync-stripe` (`src/app/api/admin/plans/sync-stripe/route.ts:12-29`), guarded by `{ platformAdmin: true }`.
2. `syncCatalogueToStripe()` (`src/lib/billing/stripeSync.ts:45-161`) lists active Stripe Products and Prices, matches or creates one Stripe Product per paid tier tagged with `metadata.shipwright_plan_key`, and ensures matching recurring Monthly (`interval: "month"`) and Annual (`interval: "year"`) Prices exist in USD cents (`$20 -> 2000`, `$192 -> 19200`, `$40 -> 4000`, `$384 -> 38400`).
3. The returned `price_...` IDs are persisted back into `plans.catalogue` via `savePlanCatalogue()`, so `resolveTierPriceInput()` (`src/lib/billing/stripeClient.ts:232-259`) uses canonical Stripe Price IDs at checkout (falling back to inline `price_data` if a tier has not yet been synced).

---

## 3. Checkout, Top-Ups & Customer Portal Endpoints

| Capability | Endpoint & Source | Client Helper & Behaviour |
| :--- | :--- | :--- |
| **Start subscription** | `POST /api/billing/checkout` (`src/app/api/billing/checkout/route.ts:30-52`) | `createStripeCheckoutSession()` (`src/lib/billing/stripeClient.ts:271-298`) creates a `mode: "subscription"` session with `allow_promotion_codes: true` and `metadata: { planKey, interval, scopeKey }`. |
| **Buy +500 AI Credits ($10)** | `POST /api/billing/topup` (`src/app/api/billing/topup/route.ts:23-41`) | `createCreditTopupCheckoutSession()` (`src/lib/billing/stripeClient.ts:353-390`) creates a `mode: "payment"` session for `1000` cents (`$10`) with `metadata: { kind: "credit_topup", credits: "500", scopeKey }`. |
| **Optimistic return sync** | `GET /api/billing/checkout-status` (`src/app/api/billing/checkout-status/route.ts:11-46`) | Retrieves `cs_...` on redirect return so subscriptions activate and top-ups grant `+500` credits immediately without waiting for webhook latency. |
| **Manage / cancel billing** | `POST /api/billing/portal` (`src/app/api/billing/portal/route.ts:11-26`) | `createStripePortalSession()` (`src/lib/billing/stripeClient.ts:332-341`) opens Stripe's hosted Customer Portal (`return_url` -> `/agents`). Surfaced in `BillingCard` (`src/app/account/BillingCard.tsx:81-86`) and `/agents`. |
| **Check readiness & balance** | `GET /api/billing/status` (`src/app/api/billing/status/route.ts:10-31`) | Returns `{ stripeConfigured, mode, subscription, credits }` for the signed-in `scopeKey = user:<username>`. |

---

## 4. Official SDK, Bounded Retries & Webhook Idempotency

Shipwright pairs the official **`stripe@^23.2.0`** Node SDK (`createStripeSdkClient` in `src/lib/billing/stripeClient.ts:47-61`) with `stripeApiRequest()` (`src/lib/billing/stripeClient.ts:170-220`), which executes form-encoded `/v1/...` calls with a 15-second `AbortSignal.timeout` and up to **3 retry attempts** (`MAX_ATTEMPTS = 3`) on HTTP `429` or `5xx` responses, logging failures to `stderr`.

### Verified Webhook Flow (`/api/billing/stripe/webhook`)

1. **Signature verification:** `POST /api/billing/stripe/webhook` (`src/app/api/billing/stripe/webhook/route.ts:29-38`) reads the exact raw request body (`await req.text()`) and calls `verifyStripeWebhookSignature()` (`src/lib/billing/stripeClient.ts:80-125`), which delegates to `Stripe.webhooks.signature.verifyHeader` (300-second skew tolerance) and rejects invalid signatures with HTTP `400`.
2. **Idempotent event claim:** `claimStripeWebhookEvent(eventId, eventType, event)` (`src/lib/billing/subscriptions.ts:223-236`) runs `INSERT INTO stripe_webhook_events (event_id, event_type, payload) VALUES (...) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`. Duplicate deliveries return `{ ok: true, duplicate: true }` immediately.
3. **Top-up double-claim protection:** Both `/api/billing/checkout-status` and the webhook claim `topup:<session_id>` before calling `grantBonusCredits()` (`src/lib/billing/subscriptions.ts:352-360`), guaranteeing a `$10 (+500 Credits)` purchase never credits twice even when redirect return and webhook race.
4. **Lifecycle transitions & dunning emails:**
   - `checkout.session.completed`: Grants `+500` credits (for `kind === "credit_topup"`) or upserts `billing_subscriptions` (`status = 'active'`) and dispatches `subscription_welcome` via `sendLifecycleEmail()` (`src/lib/billing/lifecycleEmail.ts:111-129`), catching SMTP failures so webhooks never retry due to mail outages.
   - `customer.subscription.updated` / `customer.subscription.deleted`: Syncs `status`, `cancel_at_period_end`, and `current_period_end` via `updateSubscriptionByStripeId()`.
   - `invoice.payment_failed`: Marks subscription `past_due` and dispatches `payment_failed_dunning`.

### Checkout & Webhook Activation Sequence

```mermaid
sequenceDiagram
  participant User as Browser (/welcome or /account)
  participant API as Shipwright API (/api/billing/*)
  participant Stripe as Stripe Checkout & Webhooks
  participant DB as PostgreSQL (billing_subscriptions & ai_credit_ledger)
  participant Mail as SMTP MailSender

  User->>API: POST /api/billing/checkout or /api/billing/topup
  API->>Stripe: POST /v1/checkout/sessions (3x bounded retry)
  Stripe-->>API: Checkout Session (cs_..., hosted url)
  API-->>User: { ok: true, url }
  User->>Stripe: Completes payment on hosted Checkout
  Stripe-->>User: Redirects to success_url (?session_id=cs_...)
  User->>API: GET /api/billing/checkout-status?session_id=cs_...
  API->>Stripe: GET /v1/checkout/sessions/cs_...
  API->>DB: upsertSubscription() or claim topup + grantBonusCredits()
  Stripe->>API: POST /api/billing/stripe/webhook (Stripe-Signature)
  API->>API: verifyStripeWebhookSignature(rawBody, sig, whsec)
  API->>DB: claimStripeWebhookEvent(evt_...) ON CONFLICT DO NOTHING
  API->>DB: Sync subscription or grant bonus credits idempotently
  API->>Mail: sendLifecycleEmail(subscription_welcome)
  API-->>Stripe: HTTP 200 { ok: true }
```

---

## 5. Test-Mode Verification

Before switching to live keys, run an end-to-end sandbox check:

1. In **Admin -> Payments** (`src/components/admin/PaymentsTab.tsx:70-126`), save Stripe **test** keys (`pk_test_...`, `sk_test_...`). Confirm the status badge reads **`Test mode: no real money`**.
2. Copy the displayed **Webhook address** (`https://<your-host>/api/billing/stripe/webhook`), create a Sandbox webhook endpoint in the Stripe Dashboard listening to `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed`, and save the signing secret (`whsec_...`) in **Admin -> Payments**.
3. Open **Admin -> Pricing and tiers** and click **Sync Plans to Stripe**. Verify `stripePriceMonthly` and `stripePriceYearly` populate with `price_...` IDs for both Maker and Studio.
4. Visit `/welcome#pricing`, toggle Monthly / Annual, click **Subscribe** on Maker or Studio, and complete Checkout using Stripe test card **`4242 4242 4242 4242`** (any future expiry, any 3-digit CVC).
5. Confirm:
   - Redirect back shows active subscription status.
   - `GET /api/billing/status` returns `status: "active"` and `credits.limit: 500` (Maker) or `2000` (Studio).
   - **Admin -> Payments -> Subscribers** lists the new `sub_...` record.
   - From `/account` (`BillingCard`), purchase a `$10 (+500 Credits)` top-up with `4242...` and verify `credits.limit` increases by `500`, then test **Manage Billing Portal**.

---

## 6. Test-to-Live Cutover Checklist

- [ ] **Platform Admin & Auth2:** Confirm `AUTH2=1` is active and the default `demo/demo` password is retired before accepting real cards (`src/lib/admin/guard.ts`).
- [ ] **Matching Live Keys:** Replace both `pk_test_...` and `sk_test_...` with **`pk_live_...`** and **`sk_live_...`** in **Admin -> Payments** (`getStripeSettings()` rejects mixed test/live keys at `src/lib/admin/stripe.ts:48`). Verify the badge switches to **`Live mode: real payments`**.
- [ ] **Live Webhook Endpoint:** Register `https://<production-domain>/api/billing/stripe/webhook` in Stripe **Live mode**, subscribe to `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed`, and paste the live `whsec_...` secret.
- [ ] **Re-Sync Live Products & Prices:** Click **Sync Plans to Stripe** in **Admin -> Pricing and tiers** while live keys are active so `plans.catalogue` overwrites sandbox `price_...` IDs with live Stripe Price IDs.
- [ ] **Customer Portal Configuration:** Enable cancellations and payment-method updates in the Stripe Dashboard **Live mode -> Billing -> Customer Portal** settings.
- [ ] **Legal & Lifecycle Mail:** Verify `/legal/terms`, `/legal/privacy`, and `/legal/refunds` render cleanly, and verify SMTP settings in **Admin -> Email** so `subscription_welcome` and `payment_failed_dunning` emails deliver cleanly.
