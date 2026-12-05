// "What does it cost?": the paid plans as cards, read from the plan catalogue in force (Admin, Pricing and tiers;
// src/lib/admin/plans.ts, publicLevels) and handed in by the page. Only plans that are sold are cards: a tier that
// is not paid or costs nothing is never drawn, whatever the catalogue holds. Keep `paidPlans()` server-safe for RSC.
import type { PublicLevel } from "@/lib/admin/planSchema";
import { PRICING } from "./content";
import { PlanCardsClient } from "./PlanCardsClient";

export type PaidPlan = {
  key: string;
  name: string;
  price: string;
  per: string;
  who: string;
  what: string;
  includes: string[];
  priceMonthly?: number | null;
  priceYearly?: number | null;
};

/** The plans the page sells, with the price each card shows. */
export function paidPlans(levels: PublicLevel[], showPrices: boolean): PaidPlan[] {
  if (!showPrices) return [];
  return levels
    .filter((l) => l.paid && (l.priceMonthly ?? 0) > 0 && l.price !== "")
    .map((l) => ({
      key: l.key,
      name: l.name,
      price: l.price,
      per: l.per || PRICING.per,
      who: l.who,
      what: l.what,
      includes: l.includes,
      priceMonthly: l.priceMonthly,
      priceYearly: l.priceYearly ?? null,
    }));
}

/** `href` is the form the cards' action goes to when Stripe Checkout is not yet configured. */
export function PlanCards({
  plans,
  href,
  stripeConfigured = false,
}: {
  plans: PaidPlan[];
  href: string;
  stripeConfigured?: boolean;
}) {
  return <PlanCardsClient plans={plans} href={href} stripeConfigured={stripeConfigured} />;
}
