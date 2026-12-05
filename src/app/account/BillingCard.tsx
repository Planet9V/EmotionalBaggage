"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { track } from "@/components/welcome/early/track";
import type { CreditSummary, SubscriptionRecord } from "@/lib/billing/subscriptions";
import { api } from "@/lib/http";

type BillingStatus = {
  stripeConfigured: boolean;
  mode: "test" | "live" | null;
  subscription: SubscriptionRecord | null;
  credits: CreditSummary | null;
};

/**
 * Compact subscription & AI credit self-service panel shown on the user's Account page.
 */
export function BillingCard() {
  const statusQuery = useQuery({
    queryKey: ["account", "billing-status"],
    queryFn: () => api<BillingStatus>("/api/billing/status"),
  });
  const [busyAction, setBusyAction] = useState<"portal" | "topup" | null>(null);
  const [err, setErr] = useState("");

  const sub = statusQuery.data?.subscription ?? null;
  const credits = statusQuery.data?.credits ?? null;

  const startAction = async (kind: "portal" | "topup") => {
    setBusyAction(kind);
    setErr("");
    if (kind === "topup") {
      track("checkout_start", { kind: "credit_topup" }, "account");
    }
    try {
      const endpoint = kind === "portal" ? "/api/billing/portal" : "/api/billing/topup";
      const res = await api<{ ok: boolean; url: string }>(endpoint, { method: "POST" });
      if (res.url) window.location.assign(res.url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not open Stripe right now.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-8 pb-10">
      <Card variant="flat" className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-primary">Subscription & AI Credits</h2>
              <StatusBadge tone={sub?.status === "active" || sub?.status === "trialing" ? "success" : "neutral"}>
                {sub?.status === "active" ? `${sub.planKey.toUpperCase()} (${sub.billingInterval})` : "MAKER TIER"}
              </StatusBadge>
            </div>
            <p className="mt-1 text-xs text-secondary">
              {credits
                ? `${credits.remaining} of ${credits.limit} AI credits remaining this month (${credits.periodYm}).`
                : "Monthly AI agent credits refresh automatically on your billing cycle."}
            </p>
            {err ? <p className="mt-2 text-xs text-warning">{err}</p> : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyAction !== null || !statusQuery.data?.stripeConfigured}
              onClick={() => void startAction("topup")}
            >
              {busyAction === "topup" ? "Opening..." : "Buy +500 Credits ($10)"}
            </Button>
            {sub?.stripeCustomerId ? (
              <Button type="button" size="sm" disabled={busyAction !== null} onClick={() => void startAction("portal")}>
                <CreditCard className="h-3.5 w-3.5" aria-hidden />
                {busyAction === "portal" ? "Opening..." : "Manage Billing Portal"}
              </Button>
            ) : (
              <Button asChild size="sm">
                <Link href="/welcome#pricing">
                  Upgrade Plan <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </Button>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-hairline pt-3 text-xs text-muted">
          <span>Billing policies:</span>
          <Link href="/legal/terms" className="underline underline-offset-4 hover:text-primary">
            Terms
          </Link>
          <Link href="/legal/privacy" className="underline underline-offset-4 hover:text-primary">
            Privacy
          </Link>
          <Link href="/legal/refunds" className="underline underline-offset-4 hover:text-primary">
            Refunds
          </Link>
        </div>
      </Card>
    </div>
  );
}
