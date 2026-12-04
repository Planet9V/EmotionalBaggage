import { NextResponse } from "next/server";
import { getStripeSettings } from "@/lib/admin/stripe";
import { HttpError, route, sessionOf } from "@/lib/api/route";
import { createStripePortalSession } from "@/lib/billing/stripeClient";
import { getSubscription } from "@/lib/billing/subscriptions";

/**
 * Authenticated endpoint that creates a hosted Stripe Billing Portal session for 1-click cancellation
 * or payment method updates.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const stripe = await getStripeSettings();
  if (!stripe.configured) {
    throw new HttpError(503, stripe.reason);
  }
  const sub = await getSubscription(`user:${session.username}`);
  if (!sub?.stripeCustomerId) {
    throw new HttpError(404, "No Stripe customer record is linked to this account yet.");
  }
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("host");
  const origin = host ? `${proto}://${host}` : new URL(req.url).origin;
  const portal = await createStripePortalSession(stripe, sub.stripeCustomerId, `${origin}/agents`);
  return NextResponse.json({ ok: true, url: portal.url });
});
