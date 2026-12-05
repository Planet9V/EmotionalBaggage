import { NextResponse } from "next/server";
import { adminRoute } from "@/lib/admin/guard";
import { getPlanCatalogue, savePlanCatalogue } from "@/lib/admin/plans";
import { getStripeSettings } from "@/lib/admin/stripe";
import { HttpError } from "@/lib/api/route";
import { syncCatalogueToStripe } from "@/lib/billing/stripeSync";

/**
 * Platform-admin endpoint that creates/updates Maker & Studio Stripe Products and recurring Monthly/Annual
 * Prices using the configured Stripe key, and persists the linked `price_...` IDs back into `plans.catalogue`.
 */
export const POST = adminRoute(
  async () => {
    const stripe = await getStripeSettings();
    if (!stripe.configured) {
      throw new HttpError(400, stripe.reason);
    }
    const current = await getPlanCatalogue();
    const { catalogue, synced } = await syncCatalogueToStripe(stripe, current.catalogue);
    await savePlanCatalogue(catalogue);
    return NextResponse.json({
      ok: true,
      mode: stripe.mode,
      synced,
      catalogue,
    });
  },
  { platformAdmin: true }
);
