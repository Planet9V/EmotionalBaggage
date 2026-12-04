import { NextResponse } from "next/server";
import { getStripeSettings } from "@/lib/admin/stripe";
import { route, whoIsSignedIn } from "@/lib/api/route";
import { getCreditSummary, getSubscription } from "@/lib/billing/subscriptions";

/**
 * Returns Stripe billing readiness publicly, plus the active workspace subscription and
 * monthly AI credit meter when the caller is signed in.
 */
export const GET = route.open(async (req: Request) => {
  const stripe = await getStripeSettings();
  const user = await whoIsSignedIn(req);
  if (!user) {
    return NextResponse.json({
      stripeConfigured: stripe.configured,
      mode: stripe.configured ? stripe.mode : null,
      subscription: null,
      credits: null,
    });
  }
  const scopeKey = `user:${user.username}`;
  const subscription = await getSubscription(scopeKey);
  const planKey = subscription?.status === "active" || subscription?.status === "trialing" ? subscription.planKey : "maker";
  const credits = await getCreditSummary(scopeKey, planKey);
  return NextResponse.json({
    stripeConfigured: stripe.configured,
    mode: stripe.configured ? stripe.mode : null,
    subscription,
    credits,
  });
});
