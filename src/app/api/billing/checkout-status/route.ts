import { NextResponse } from "next/server";
import { getStripeSettings } from "@/lib/admin/stripe";
import { HttpError, route } from "@/lib/api/route";
import { retrieveStripeCheckoutSession } from "@/lib/billing/stripeClient";
import { upsertSubscription } from "@/lib/billing/subscriptions";

/**
 * Optimistically verifies a completed Stripe Checkout Session on redirect return so a new
 * subscriber does not get blocked while waiting for asynchronous webhook delivery.
 */
export const GET = route.open(async (req: Request) => {
  const sessionId = new URL(req.url).searchParams.get("session_id")?.trim() ?? "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    throw new HttpError(400, "A valid Checkout session_id is required.");
  }
  const stripe = await getStripeSettings();
  if (!stripe.configured) {
    return NextResponse.json({ ok: false, configured: false, reason: stripe.reason }, { status: 503 });
  }
  const session = await retrieveStripeCheckoutSession(stripe, sessionId);
  const planKey = session.metadata?.planKey === "studio" ? "studio" : "maker";
  const interval = session.metadata?.interval === "year" ? "year" : "month";
  const email = session.customer_details?.email ?? session.customer_email ?? null;
  const scopeKey = session.metadata?.scopeKey || (email ? `email:${email.toLowerCase()}` : `stripe:${session.id}`);
  const active = session.status === "complete" || session.payment_status === "paid";

  const record = await upsertSubscription({
    scopeKey,
    email,
    stripeCustomerId: typeof session.customer === "string" ? session.customer : null,
    stripeSubscriptionId: typeof session.subscription === "string" ? session.subscription : null,
    planKey,
    billingInterval: interval,
    status: active ? "active" : session.status ?? "pending",
  });

  return NextResponse.json({ ok: true, subscription: record });
});
