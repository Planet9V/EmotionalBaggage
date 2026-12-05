/**
 * Stripe client and webhook signature verifier backed by the official `stripe` Node SDK.
 *
 * Uses `Stripe` and `Stripe.webhooks.signature.verifyHeader` alongside bounded-retry
 * `fetch` helpers (up to 3 attempts) against `settings.apiBase` for Stripe Checkout,
 * Customer Portal, and webhook handling.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import type { StripeSettings } from "@/lib/admin/stripe";
import { getPlanCatalogue } from "@/lib/admin/plans";

export type BillingInterval = "month" | "year";
export type ActiveStripeSettings = Extract<StripeSettings, { configured: true }>;

export type StripeCheckoutSession = {
  id: string;
  url: string | null;
  status: string | null;
  payment_status?: string | null;
  customer?: string | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  subscription?: string | null;
  metadata?: Record<string, string> | null;
};

export type StripePortalSession = {
  id: string;
  url: string;
};

const MAX_ATTEMPTS = 3;

/**
 * Instantiates an official `Stripe` Node SDK client configured for the active settings.
 *
 * Overrides `host`, `protocol`, and `port` when `settings.apiBase` differs from
 * `https://api.stripe.com` (for example local test stand-ins or custom endpoints).
 *
 * Args:
 *   settings: Active Stripe settings containing `secretKey` and `apiBase`.
 *
 * Returns:
 *   Configured `Stripe` SDK client instance.
 */
export function createStripeSdkClient(settings: ActiveStripeSettings): Stripe {
  const normalizedBase = settings.apiBase.replace(/\/+$/, "");
  const config: Stripe.StripeConfig = {
    maxNetworkRetries: MAX_ATTEMPTS - 1,
    timeout: 15_000,
  };
  if (normalizedBase && normalizedBase !== "https://api.stripe.com") {
    const parsed = new URL(normalizedBase);
    const protocol: "http" | "https" = parsed.protocol === "http:" ? "http" : "https";
    config.host = parsed.hostname;
    config.protocol = protocol;
    config.port = parsed.port ? Number(parsed.port) : protocol === "http" ? 80 : 443;
  }
  return new Stripe(settings.secretKey, config);
}

/**
 * Verifies a Stripe `Stripe-Signature` header (`t=...,v1=...`) against `rawBody`.
 *
 * Delegates to `Stripe.webhooks.signature.verifyHeader` when `nowSeconds` is omitted,
 * and uses deterministic HMAC-SHA256 verification when `nowSeconds` is explicitly passed
 * for clock-controlled tests.
 *
 * Args:
 *   rawBody: Exact raw UTF-8 request body string received from Stripe.
 *   signatureHeader: Value of the `stripe-signature` HTTP header.
 *   webhookSecret: Signing secret (`whsec_...`) from `getStripeSettings()`.
 *   toleranceSeconds: Maximum timestamp skew in seconds (default 300).
 *   nowSeconds: Optional Unix epoch timestamp override for deterministic tests.
 *
 * Returns:
 *   True when a matching v1 HMAC-SHA256 signature within tolerance is found.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
  toleranceSeconds = 300,
  nowSeconds?: number
): boolean {
  if (!signatureHeader || !webhookSecret) return false;

  if (nowSeconds === undefined) {
    try {
      return (
        Stripe.webhooks.signature?.verifyHeader(
          rawBody,
          signatureHeader,
          webhookSecret,
          toleranceSeconds
        ) ?? false
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[stripe] webhook signature verification failed: ${msg}`);
      return false;
    }
  }

  const parts = signatureHeader.split(",").map((part) => part.trim());
  let timestamp = 0;
  const signatures: string[] = [];
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t") timestamp = Number(val);
    if (key === "v1" && /^[0-9a-f]{64}$/i.test(val)) signatures.push(val.toLowerCase());
  }
  if (!Number.isFinite(timestamp) || timestamp <= 0 || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  const expected = createHmac("sha256", webhookSecret).update(`${timestamp}.${rawBody}`).digest();
  return signatures.some((hex) => {
    const actual = Buffer.from(hex, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

function appendFormEntries(out: URLSearchParams, prefix: string, value: unknown): void {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => appendFormEntries(out, `${prefix}[${index}]`, item));
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      appendFormEntries(out, prefix ? `${prefix}[${k}]` : k, v);
    }
    return;
  }
  out.append(prefix, String(value));
}

/**
 * Serializes nested objects and arrays into Stripe's bracketed `application/x-www-form-urlencoded` format.
 *
 * Args:
 *   obj: Nested Stripe API request parameters.
 *
 * Returns:
 *   Encoded URLSearchParams ready for POST requests to Stripe.
 */
export function encodeStripeForm(obj: Record<string, unknown>): URLSearchParams {
  const out = new URLSearchParams();
  appendFormEntries(out, "", obj);
  return out;
}

/**
 * Executes an authenticated Stripe REST API call with up to 3 retry attempts on transient errors.
 *
 * Args:
 *   settings: Active Stripe settings containing `secretKey` and `apiBase`.
 *   method: HTTP method (`GET` or `POST`).
 *   path: API path beginning with `/` (for example `/checkout/sessions`).
 *   params: Optional nested form payload for `POST` requests.
 *   fetchImpl: Optional fetch override for deterministic tests.
 *
 * Returns:
 *   Parsed JSON response from Stripe.
 */
export async function stripeApiRequest<T>(
  settings: ActiveStripeSettings,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  const url = `${settings.apiBase.replace(/\/+$/, "")}/v1${path}`;
  const body = method === "POST" && params ? encodeStripeForm(params).toString() : undefined;
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${settings.secretKey}`,
          ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = { raw: text };
      }
      if (res.ok) return parsed as T;

      const msg =
        (parsed.error as { message?: string } | undefined)?.message ??
        `Stripe HTTP ${res.status}`;
      const transient = res.status === 429 || res.status >= 500;
      console.error(`[stripe] ${method} ${path} attempt ${attempt}/${MAX_ATTEMPTS} failed (${res.status}): ${msg}`);
      if (!transient || attempt === MAX_ATTEMPTS) {
        throw new Error(msg);
      }
      lastError = new Error(msg);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[stripe] ${method} ${path} attempt ${attempt}/${MAX_ATTEMPTS} error: ${msg}`);
      if (attempt === MAX_ATTEMPTS) break;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 150));
  }

  throw lastError instanceof Error ? lastError : new Error("Stripe request failed after 3 attempts.");
}

/**
 * Resolves the recurring price configuration for a tier and billing interval.
 *
 * Args:
 *   planKey: Plan slug (`maker` or `studio`).
 *   interval: Billing interval (`month` or `year`).
 *
 * Returns:
 *   Stripe price ID when saved in the catalogue, otherwise inline `price_data` cents & label.
 */
export async function resolveTierPriceInput(planKey: string, interval: BillingInterval) {
  const { catalogue } = await getPlanCatalogue();
  const tier = catalogue.tiers.find((t) => t.key === planKey && t.paid) ?? catalogue.tiers.find((t) => t.key === "maker");
  const key = tier?.key ?? (planKey === "studio" ? "studio" : "maker");
  const stripePrice = interval === "year" ? tier?.stripePriceYearly : tier?.stripePriceMonthly;
  if (stripePrice) {
    return { planKey: key, lineItem: { price: stripePrice, quantity: 1 } };
  }
  const monthlyDollars = tier?.priceMonthly ?? (key === "studio" ? 40 : 20);
  const annualDollars = tier?.priceYearly ?? Math.round(monthlyDollars * 12 * 0.8);
  const unitAmountCents = Math.round((interval === "year" ? annualDollars : monthlyDollars) * 100);
  const currency = (tier?.currency ?? "USD").toLowerCase();
  return {
    planKey: key,
    lineItem: {
      quantity: 1,
      price_data: {
        currency,
        unit_amount: unitAmountCents,
        recurring: { interval },
        product_data: {
          name: `Shipwright ${tier?.name ?? key} (${interval === "year" ? "Annual" : "Monthly"})`,
          description: tier?.what ?? "Hardware concept-to-realization workspace",
        },
      },
    },
  };
}

/**
 * Creates a Stripe Checkout Session for a recurring Maker or Studio subscription.
 *
 * Args:
 *   settings: Active Stripe settings.
 *   args: Checkout session arguments including tier key, interval, return URLs, and optional email/scope.
 *
 * Returns:
 *   Created Stripe Checkout Session containing `id` and hosted `url`.
 */
export async function createStripeCheckoutSession(
  settings: ActiveStripeSettings,
  args: {
    planKey: string;
    interval: BillingInterval;
    successUrl: string;
    cancelUrl: string;
    scopeKey: string;
    customerEmail?: string | null;
  }
): Promise<StripeCheckoutSession> {
  const { planKey, lineItem } = await resolveTierPriceInput(args.planKey, args.interval);
  const metadata = {
    planKey,
    interval: args.interval,
    scopeKey: args.scopeKey,
  };
  return stripeApiRequest<StripeCheckoutSession>(settings, "POST", "/checkout/sessions", {
    mode: "subscription",
    success_url: args.successUrl,
    cancel_url: args.cancelUrl,
    allow_promotion_codes: true,
    ...(args.customerEmail ? { customer_email: args.customerEmail } : {}),
    line_items: [lineItem],
    metadata,
    subscription_data: { metadata },
  });
}

/**
 * Retrieves an existing Stripe Checkout Session by ID.
 *
 * Args:
 *   settings: Active Stripe settings.
 *   sessionId: Stripe Checkout Session ID (`cs_...`).
 *
 * Returns:
 *   Stripe Checkout Session details.
 */
export async function retrieveStripeCheckoutSession(
  settings: ActiveStripeSettings,
  sessionId: string
): Promise<StripeCheckoutSession> {
  return stripeApiRequest<StripeCheckoutSession>(
    settings,
    "GET",
    `/checkout/sessions/${encodeURIComponent(sessionId)}`
  );
}

/**
 * Creates a hosted Stripe Customer Portal session so subscribers can manage cards or cancel in one click.
 *
 * Args:
 *   settings: Active Stripe settings.
 *   customerId: Stripe Customer ID (`cus_...`).
 *   returnUrl: URL to return to after leaving the Customer Portal.
 *
 * Returns:
 *   Created Customer Portal Session with hosted `url`.
 */
export async function createStripePortalSession(
  settings: ActiveStripeSettings,
  customerId: string,
  returnUrl: string
): Promise<StripePortalSession> {
  return stripeApiRequest<StripePortalSession>(settings, "POST", "/billing_portal/sessions", {
    customer: customerId,
    return_url: returnUrl,
  });
}

/**
 * Creates a one-time Stripe Checkout Session (`mode=payment`) to top up monthly AI credits.
 *
 * Args:
 *   settings: Active Stripe settings.
 *   args: Top-up session parameters (`credits`, `amountCents`, `scopeKey`, URLs, optional `customerEmail`).
 *
 * Returns:
 *   Created Stripe Checkout Session containing hosted `url` and `id`.
 */
export async function createCreditTopupCheckoutSession(
  settings: ActiveStripeSettings,
  args: {
    credits: number;
    amountCents: number;
    scopeKey: string;
    successUrl: string;
    cancelUrl: string;
    customerEmail?: string | null;
  }
): Promise<StripeCheckoutSession> {
  const credits = Math.max(1, Math.round(args.credits));
  const amountCents = Math.max(50, Math.round(args.amountCents));
  return stripeApiRequest<StripeCheckoutSession>(settings, "POST", "/checkout/sessions", {
    mode: "payment",
    success_url: args.successUrl,
    cancel_url: args.cancelUrl,
    ...(args.customerEmail ? { customer_email: args.customerEmail } : {}),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountCents,
          product_data: {
            name: `Shipwright AI Credit Top-Up (+${credits} credits)`,
            description: `Adds ${credits} bonus AI agent credits for the current billing month.`,
          },
        },
      },
    ],
    metadata: {
      kind: "credit_topup",
      credits: String(credits),
      scopeKey: args.scopeKey,
    },
  });
}
