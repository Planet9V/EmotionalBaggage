"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { track } from "@/components/welcome/early/track";
import type { PaidPlan } from "./Pricing";

export const PLAN_LEGAL_DISCLOSURE = {
  prefix: "Subscriptions renew automatically until cancelled. By starting checkout, you agree to our ",
  links: [
    { label: "Terms", href: "/legal/terms", track: "cta:pricing-terms" },
    { label: "Privacy Policy", href: "/legal/privacy", track: "cta:pricing-privacy" },
    { label: "Refund Policy", href: "/legal/refunds", track: "cta:pricing-refunds" },
  ],
  suffix: ".",
} as const;

export function annualAmountFor(monthlyPrice: number | null, yearlyPrice?: number | null): number | null {
  if (yearlyPrice !== undefined && yearlyPrice !== null && yearlyPrice > 0) {
    return Math.round(yearlyPrice);
  }
  if (monthlyPrice === null || monthlyPrice <= 0) return null;
  return Math.round(monthlyPrice * 12 * 0.8);
}

/**
 * Interactive Paid Plan cards with Monthly / Annual toggle, "Recommended for DIY Builders" badge,
 * and Stripe Checkout redirect when Stripe keys are configured.
 */
export function PlanCardsClient({
  plans,
  href,
  stripeConfigured = false,
}: {
  plans: PaidPlan[];
  href: string;
  stripeConfigured?: boolean;
}) {
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState("");

  const handleIntervalChange = (next: "month" | "year") => {
    setInterval(next);
    track("billing_toggle", { interval: next }, "pricing");
  };

  const startCheckout = async (planKey: string) => {
    setBusyKey(planKey);
    setCheckoutError("");
    track(
      "checkout_start",
      { plan: planKey === "studio" ? "studio" : "maker", interval, kind: "subscription" },
      "pricing"
    );
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planKey: planKey === "studio" ? "studio" : "maker",
          interval,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string; fallback?: string };
      if (res.ok && json.url) {
        window.location.assign(json.url);
        return;
      }
      if (json.fallback === "early-access") {
        window.location.assign(href);
        return;
      }
      setCheckoutError(json.error ?? "Unable to start Stripe Checkout right now.");
    } catch {
      setCheckoutError("Network issue starting Stripe Checkout. Try again or reserve a place above.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Billing interval"
          className="inline-flex rounded-lg border border-hairline bg-subtle p-1 text-xs font-medium"
        >
          <button
            type="button"
            onClick={() => handleIntervalChange("month")}
            className={`rounded-md px-3 py-1.5 transition ${
              interval === "month" ? "bg-surface text-primary shadow-sm" : "text-secondary hover:text-primary"
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => handleIntervalChange("year")}
            className={`rounded-md px-3 py-1.5 transition ${
              interval === "year" ? "bg-surface text-primary shadow-sm" : "text-secondary hover:text-primary"
            }`}
          >
            Annual (Save 20%)
          </button>
        </div>
        {checkoutError ? <p className="text-xs font-medium text-warning">{checkoutError}</p> : null}
      </div>

      <ul className="mt-4 grid gap-5 md:grid-cols-2">
        {plans.map((p) => {
          const isMaker = p.key === "maker";
          const annualTotal = annualAmountFor(p.priceMonthly ?? null, p.priceYearly ?? null);
          const displayedPrice =
            interval === "year" && annualTotal !== null ? `$${annualTotal}` : p.price;
          const displayedPer = interval === "year" && annualTotal !== null ? "per year" : p.per;
          const ctaText = stripeConfigured
            ? `Start ${p.name} (${interval === "year" ? "Annual" : "Monthly"})`
            : "Claim an early-access place";

          return (
            <li
              key={p.key}
              className={`relative flex flex-col rounded-2xl border p-6 shadow-[var(--shadow-card)] sm:p-8 ${
                isMaker ? "border-dutchOrange bg-surface" : "border-hairline bg-surface"
              }`}
            >
              {isMaker ? (
                <span className="mb-3 inline-flex w-fit rounded-full bg-dutchOrange px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  Recommended for DIY Builders
                </span>
              ) : null}

              <div className="flex items-start justify-between gap-4">
                <div>
                  <h4 className="text-xl font-semibold tracking-tight text-primary">{p.name}</h4>
                  <p className="mt-0.5 text-[13px] font-medium text-link">{p.who}</p>
                </div>
                <div className="text-right">
                  <p className="flex items-baseline justify-end gap-1.5 whitespace-nowrap">
                    <span className="text-[2.5rem] font-semibold leading-none tracking-[-0.03em] tabular-nums text-primary">
                      {displayedPrice}
                    </span>
                    <span className="text-[15px] text-secondary">{displayedPer}</span>
                  </p>
                  {interval === "year" && annualTotal !== null ? (
                    <p className="mt-1 text-xs text-muted">
                      Billed ${annualTotal} yearly upfront (${Math.round(annualTotal / 12)}/mo equiv.)
                    </p>
                  ) : null}
                </div>
              </div>

              <p className="mt-4 text-base leading-snug text-secondary">{p.what}</p>

              {p.includes.length ? (
                <>
                  <p className="mt-5 border-t border-hairline pt-4 text-[13px] font-medium text-muted">Included</p>
                  <ul className="mt-2.5 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
                    {p.includes.map((t) => (
                      <li key={t} className="flex gap-2.5 text-[15px] leading-snug text-secondary">
                        <Check className="mt-[3px] h-4 w-4 shrink-0 text-link" aria-hidden />
                        {t}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}

              <div className="mt-auto pt-6">
                {stripeConfigured ? (
                  <Button
                    type="button"
                    variant={isMaker ? "default" : "outline"}
                    disabled={busyKey === p.key}
                    onClick={() => void startCheckout(p.key)}
                    data-track={`plan:${p.key}`}
                    className="h-11 w-full rounded-lg text-[15px]"
                  >
                    {busyKey === p.key ? "Opening checkout..." : ctaText} <ArrowRight className="h-4 w-4" aria-hidden />
                  </Button>
                ) : (
                  <Button asChild variant={isMaker ? "default" : "outline"} className="h-11 w-full rounded-lg text-[15px]">
                    <a href={href} data-track={`plan:${p.key}`}>
                      {ctaText} <ArrowRight className="h-4 w-4" aria-hidden />
                    </a>
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs leading-relaxed text-muted">
        {PLAN_LEGAL_DISCLOSURE.prefix}
        <Link
          href={PLAN_LEGAL_DISCLOSURE.links[0].href}
          data-track={PLAN_LEGAL_DISCLOSURE.links[0].track}
          className="text-secondary underline underline-offset-4 hover:text-primary"
        >
          {PLAN_LEGAL_DISCLOSURE.links[0].label}
        </Link>
        {", "}
        <Link
          href={PLAN_LEGAL_DISCLOSURE.links[1].href}
          data-track={PLAN_LEGAL_DISCLOSURE.links[1].track}
          className="text-secondary underline underline-offset-4 hover:text-primary"
        >
          {PLAN_LEGAL_DISCLOSURE.links[1].label}
        </Link>
        {", and "}
        <Link
          href={PLAN_LEGAL_DISCLOSURE.links[2].href}
          data-track={PLAN_LEGAL_DISCLOSURE.links[2].track}
          className="text-secondary underline underline-offset-4 hover:text-primary"
        >
          {PLAN_LEGAL_DISCLOSURE.links[2].label}
        </Link>
        {PLAN_LEGAL_DISCLOSURE.suffix}
      </p>
    </div>
  );
}
