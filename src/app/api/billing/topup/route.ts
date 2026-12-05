import { NextResponse } from "next/server";
import { getStripeSettings } from "@/lib/admin/stripe";
import { HttpError, route, sessionOf } from "@/lib/api/route";
import { createCreditTopupCheckoutSession } from "@/lib/billing/stripeClient";

const TOPUP_CREDITS = 500;
const TOPUP_AMOUNT_CENTS = 1000;

function publicOrigin(req: Request): string {
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("host");
  if (host) return `${proto}://${host}`;
  try {
    return new URL(req.url).origin;
  } catch {
    return "https://emotionalbaggage-production.up.railway.app";
  }
}

/**
 * Authenticated endpoint that creates a one-time $10 Stripe Checkout Session for +500 monthly AI credits.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const stripe = await getStripeSettings();
  if (!stripe.configured) {
    throw new HttpError(503, stripe.reason);
  }
  const origin = publicOrigin(req);
  const scopeKey = `user:${session.username}`;
  const checkout = await createCreditTopupCheckoutSession(stripe, {
    credits: TOPUP_CREDITS,
    amountCents: TOPUP_AMOUNT_CENTS,
    scopeKey,
    customerEmail: session.username.includes("@") ? session.username : null,
    successUrl: `${origin}/agents?topup=success&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/agents?topup=cancelled`,
  });
  if (!checkout.url) throw new HttpError(502, "Stripe did not return a top-up checkout URL.");
  return NextResponse.json({ ok: true, sessionId: checkout.id, url: checkout.url });
});
