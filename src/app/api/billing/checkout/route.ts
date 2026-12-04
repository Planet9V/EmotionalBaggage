import { NextResponse } from "next/server";
import { z } from "zod";
import { getStripeSettings } from "@/lib/admin/stripe";
import { body, HttpError, route, whoIsSignedIn } from "@/lib/api/route";
import { createStripeCheckoutSession } from "@/lib/billing/stripeClient";

const CheckoutSchema = z
  .object({
    planKey: z.enum(["maker", "studio"]),
    interval: z.enum(["month", "year"]).default("month"),
    email: z.string().trim().email("Enter a valid email address.").optional(),
  })
  .strict();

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
 * Starts a recurring Stripe Checkout Session for Maker ($20/mo) or Studio ($40/mo).
 * Falls back cleanly with HTTP 503 + `fallback: "early-access"` when Stripe keys are not yet configured.
 */
export const POST = route.open(async (req: Request) => {
  const input = await body(req, CheckoutSchema);
  const stripe = await getStripeSettings();
  if (!stripe.configured) {
    return NextResponse.json(
      { ok: false, configured: false, fallback: "early-access", reason: stripe.reason },
      { status: 503 }
    );
  }
  const user = await whoIsSignedIn(req);
  const scopeKey = user ? `user:${user.username}` : input.email ? `email:${input.email.toLowerCase()}` : "guest:pending";
  const origin = publicOrigin(req);
  const session = await createStripeCheckoutSession(stripe, {
    planKey: input.planKey,
    interval: input.interval,
    scopeKey,
    customerEmail: input.email ?? null,
    successUrl: `${origin}/welcome?checkout=success&session_id={CHECKOUT_SESSION_ID}#pricing`,
    cancelUrl: `${origin}/welcome?checkout=cancelled#pricing`,
  });
  if (!session.url) throw new HttpError(502, "Stripe did not return a checkout address.");
  return NextResponse.json({ ok: true, sessionId: session.id, url: session.url });
});
