import { NextResponse } from "next/server";
import { getStripeSettings } from "@/lib/admin/stripe";
import { HttpError, route } from "@/lib/api/route";
import { sendLifecycleEmail } from "@/lib/billing/lifecycleEmail";
import { verifyStripeWebhookSignature } from "@/lib/billing/stripeClient";
import { claimStripeWebhookEvent, grantBonusCredits, updateSubscriptionByStripeId, upsertSubscription } from "@/lib/billing/subscriptions";

type StripeEventPayload = {
  id?: string;
  type?: string;
  data?: {
    object?: {
      id?: string;
      customer?: string | null;
      customer_email?: string | null;
      customer_details?: { email?: string | null } | null;
      subscription?: string | null;
      status?: string;
      cancel_at_period_end?: boolean;
      current_period_end?: number | null;
      metadata?: Record<string, string> | null;
    };
  };
};

/**
 * Verified, idempotent Stripe webhook receiver syncing subscriptions, credit top-ups, and lifecycle emails.
 */
export const POST = route.open(async (req: Request) => {
  const stripe = await getStripeSettings();
  if (!stripe.configured || !stripe.webhookSecret) {
    throw new HttpError(400, "Stripe webhook secret is not configured in Admin -> Payments.");
  }
  const rawBody = await req.text();
  const sig = req.headers.get("stripe-signature");
  if (!verifyStripeWebhookSignature(rawBody, sig, stripe.webhookSecret)) {
    throw new HttpError(400, "Invalid Stripe-Signature header.");
  }

  let event: StripeEventPayload;
  try {
    event = JSON.parse(rawBody) as StripeEventPayload;
  } catch {
    throw new HttpError(400, "Webhook payload must be valid JSON.");
  }
  const eventId = event.id?.trim();
  const eventType = event.type?.trim();
  if (!eventId || !eventType) {
    throw new HttpError(400, "Stripe event id and type are required.");
  }

  const claimed = await claimStripeWebhookEvent(eventId, eventType, event);
  if (!claimed) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  const obj = event.data?.object ?? {};
  const email = obj.customer_details?.email ?? obj.customer_email ?? null;
  const planKey = obj.metadata?.planKey === "studio" ? "studio" : "maker";
  const interval = obj.metadata?.interval === "year" ? "year" : "month";

  if (eventType === "checkout.session.completed") {
    const scopeKey = obj.metadata?.scopeKey || (email ? `email:${email.toLowerCase()}` : `stripe:${obj.id ?? eventId}`);
    if (obj.metadata?.kind === "credit_topup") {
      const credits = Number(obj.metadata.credits || 500);
      const topupClaimKey = obj.id ? `topup:${obj.id}` : `topup:${eventId}`;
      if (await claimStripeWebhookEvent(topupClaimKey, "credit_topup.granted", { scopeKey, credits })) {
        await grantBonusCredits(scopeKey, credits, `Stripe AI Credit Top-Up (+${credits})`);
      }
      return NextResponse.json({ ok: true, credited: credits });
    }

    await upsertSubscription({
      scopeKey,
      email,
      stripeCustomerId: obj.customer ?? null,
      stripeSubscriptionId: obj.subscription ?? null,
      planKey,
      billingInterval: interval,
      status: "active",
    });
    if (email) {
      await sendLifecycleEmail(email, "subscription_welcome", {
        planName: planKey === "studio" ? "Studio" : "Maker",
        intervalLabel: interval === "year" ? "annual" : "monthly",
      });
    }
  } else if (eventType === "customer.subscription.updated" || eventType === "customer.subscription.deleted") {
    if (obj.id) {
      const nextStatus = eventType === "customer.subscription.deleted" ? "canceled" : (obj.status ?? "active");
      await updateSubscriptionByStripeId(obj.id, {
        status: nextStatus,
        cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
        currentPeriodEnd: obj.current_period_end ? new Date(obj.current_period_end * 1000) : null,
      });
    }
  } else if (eventType === "invoice.payment_failed") {
    if (obj.subscription) {
      await updateSubscriptionByStripeId(obj.subscription, { status: "past_due" });
    }
    if (email) {
      await sendLifecycleEmail(email, "payment_failed_dunning");
    }
  }

  return NextResponse.json({ ok: true });
});
