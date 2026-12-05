"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackOnce } from "@/components/welcome/early/track";

export const CHECKOUT_RETURN_COPY = {
  successTitle: "Subscription confirmed",
  successBody: "Your workspace plan is active in Shipwright. Sign in or open Dual-Fleet Agent Studio to build.",
  cancelledNotice: "Checkout was cancelled — no charge was made.",
  verifying: "Confirming your Stripe checkout session...",
} as const;

type CheckoutStatusResponse = {
  ok: boolean;
  kind?: "subscription" | "credit_topup";
  subscription?: { planKey?: string; billingInterval?: string; status?: string };
  credits?: number;
};

function subscribeEmpty() {
  return () => {};
}

/**
 * Displays post-Checkout confirmation or cancellation feedback on `/welcome#pricing`
 * and eagerly activates completed sessions via `/api/billing/checkout-status`.
 */
export function CheckoutReturnBanner() {
  const search = useSyncExternalStore(
    subscribeEmpty,
    () => window.location.search,
    () => ""
  );
  const params = new URLSearchParams(search);
  const statusParam = params.get("checkout");
  const sessionId = params.get("session_id") ?? "";
  const isSuccess = statusParam === "success" && /^cs_[A-Za-z0-9_]+$/.test(sessionId);
  const isCancelled = statusParam === "cancelled";

  const statusQuery = useQuery({
    queryKey: ["checkout-return-status", sessionId],
    enabled: isSuccess,
    retry: 2,
    queryFn: async () => {
      const res = await fetch(`/api/billing/checkout-status?session_id=${encodeURIComponent(sessionId)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as CheckoutStatusResponse;
    },
  });

  useEffect(() => {
    if (isSuccess && statusQuery.data?.ok) {
      trackOnce(
        `checkout:complete:${sessionId}`,
        "checkout_complete",
        {
          kind: statusQuery.data?.kind ?? "subscription",
          plan: statusQuery.data?.subscription?.planKey ?? "",
        },
        "pricing"
      );
    } else if (isCancelled) {
      trackOnce("checkout:cancelled", "checkout_cancel", { kind: "subscription" }, "pricing");
    }
  }, [isCancelled, isSuccess, sessionId, statusQuery.data?.kind, statusQuery.data?.ok, statusQuery.data?.subscription?.planKey]);

  if (!isSuccess && !isCancelled) return null;

  if (isCancelled) {
    return (
      <div
        role="status"
        className="mt-6 flex items-center gap-2.5 rounded-xl border border-hairline bg-subtle px-4 py-3 text-sm text-secondary"
      >
        <Info className="h-4 w-4 shrink-0 text-dutchOrange" aria-hidden />
        <span>{CHECKOUT_RETURN_COPY.cancelledNotice}</span>
      </div>
    );
  }

  const sub = statusQuery.data?.subscription;
  return (
    <div
      role="status"
      className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dutchOrange/40 bg-subtle px-5 py-4"
    >
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-dutchOrange" aria-hidden />
        <div>
          <p className="text-sm font-semibold text-primary">
            {statusQuery.isPending
              ? CHECKOUT_RETURN_COPY.verifying
              : `${CHECKOUT_RETURN_COPY.successTitle}${sub?.planKey ? ` · ${sub.planKey.toUpperCase()} (${sub.billingInterval ?? "month"})` : ""}`}
          </p>
          <p className="mt-0.5 text-xs text-secondary">{CHECKOUT_RETURN_COPY.successBody}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href="/sign-in">Sign in</Link>
        </Button>
        <Button asChild size="sm">
          <Link href="/agents?p=baggage-claims">
            Open Agent Studio <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
}
