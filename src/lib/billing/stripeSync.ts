/**
 * 1-click idempotent synchronization of Shipwright's `plans.catalogue` into Stripe Products and Prices.
 */
import type { PlanCatalogue } from "@/lib/admin/planSchema";
import { stripeApiRequest, type ActiveStripeSettings } from "./stripeClient";

type StripeProductItem = {
  id: string;
  name: string;
  active: boolean;
  metadata?: Record<string, string>;
};

type StripePriceItem = {
  id: string;
  product: string;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  recurring?: { interval?: string } | null;
};

export type SyncedTierResult = {
  key: string;
  name: string;
  productId: string;
  stripePriceMonthly: string;
  stripePriceYearly: string;
  created: boolean;
};

/**
 * Ensures each paid tier in `catalogue` has an active Stripe Product and matching recurring Monthly
 * and Annual Prices in the configured Stripe account (Sandbox or Live), writing `price_...` IDs back
 * onto a cloned PlanCatalogue.
 *
 * Args:
 *   settings: Active Stripe settings containing `secretKey`, `mode`, and `apiBase`.
 *   catalogue: Current Shipwright `PlanCatalogue` from Admin -> Pricing and tiers.
 *   fetchImpl: Optional fetch implementation for deterministic unit tests.
 *
 * Returns:
 *   Updated catalogue with linked `stripePriceMonthly` / `stripePriceYearly` IDs and sync summary.
 */
export async function syncCatalogueToStripe(
  settings: ActiveStripeSettings,
  catalogue: PlanCatalogue,
  fetchImpl: typeof fetch = fetch
): Promise<{ catalogue: PlanCatalogue; synced: SyncedTierResult[] }> {
  const [productsRes, pricesRes] = await Promise.all([
    stripeApiRequest<{ data: StripeProductItem[] }>(settings, "GET", "/products?active=true&limit=100", undefined, fetchImpl),
    stripeApiRequest<{ data: StripePriceItem[] }>(settings, "GET", "/prices?active=true&limit=100", undefined, fetchImpl),
  ]);

  const products = [...(productsRes.data ?? [])];
  const prices = [...(pricesRes.data ?? [])];
  const synced: SyncedTierResult[] = [];
  const nextTiers = [];

  for (const tier of catalogue.tiers) {
    if (!tier.paid || !tier.priceMonthly || tier.priceMonthly <= 0) {
      nextTiers.push(tier);
      continue;
    }

    let created = false;
    let product = products.find((p) => p.active && p.metadata?.shipwright_plan_key === tier.key);
    if (!product) {
      product = await stripeApiRequest<StripeProductItem>(
        settings,
        "POST",
        "/products",
        {
          name: `Shipwright ${tier.name}`,
          description: tier.what || `Shipwright ${tier.name} hardware SaaS subscription`,
          metadata: { shipwright_plan_key: tier.key },
        },
        fetchImpl
      );
      products.push(product);
      created = true;
    }

    const currency = tier.currency.toLowerCase();
    const monthlyCents = Math.round(tier.priceMonthly * 100);
    const yearlyDollars = tier.priceYearly && tier.priceYearly > 0 ? tier.priceYearly : Math.round(tier.priceMonthly * 12 * 0.8);
    const yearlyCents = Math.round(yearlyDollars * 100);

    let monthlyPrice = prices.find(
      (p) =>
        p.active &&
        p.product === product!.id &&
        p.currency.toLowerCase() === currency &&
        p.unit_amount === monthlyCents &&
        p.recurring?.interval === "month"
    );
    if (!monthlyPrice) {
      monthlyPrice = await stripeApiRequest<StripePriceItem>(
        settings,
        "POST",
        "/prices",
        {
          product: product.id,
          currency,
          unit_amount: monthlyCents,
          recurring: { interval: "month" },
          metadata: { shipwright_plan_key: tier.key, interval: "month" },
        },
        fetchImpl
      );
      prices.push(monthlyPrice);
      created = true;
    }

    let yearlyPrice = prices.find(
      (p) =>
        p.active &&
        p.product === product!.id &&
        p.currency.toLowerCase() === currency &&
        p.unit_amount === yearlyCents &&
        p.recurring?.interval === "year"
    );
    if (!yearlyPrice) {
      yearlyPrice = await stripeApiRequest<StripePriceItem>(
        settings,
        "POST",
        "/prices",
        {
          product: product.id,
          currency,
          unit_amount: yearlyCents,
          recurring: { interval: "year" },
          metadata: { shipwright_plan_key: tier.key, interval: "year" },
        },
        fetchImpl
      );
      prices.push(yearlyPrice);
      created = true;
    }

    nextTiers.push({
      ...tier,
      priceYearly: yearlyDollars,
      stripePriceMonthly: monthlyPrice.id,
      stripePriceYearly: yearlyPrice.id,
    });
    synced.push({
      key: tier.key,
      name: tier.name,
      productId: product.id,
      stripePriceMonthly: monthlyPrice.id,
      stripePriceYearly: yearlyPrice.id,
      created,
    });
  }

  return {
    catalogue: { ...catalogue, tiers: nextTiers },
    synced,
  };
}
