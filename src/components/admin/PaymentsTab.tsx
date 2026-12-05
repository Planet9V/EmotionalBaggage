"use client";

// Admin, Payments: the Stripe keys (the shared key card, provider "stripe"), the mode the keys are in, and the
// webhook address to paste into Stripe. No billing happens here: the billing code reads getStripeSettings().
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { LoadError, LoadingBlocks } from "@/components/ui/states";
import { messageOf } from "@/lib/queries";
import { usePayments, useSubscribers } from "@/lib/admin/client";
import { CredentialsTab } from "./CredentialsTab";

function SubscribersPanel({ enabled }: { enabled: boolean }) {
  const subs = useSubscribers(enabled);
  if (!enabled) return null;
  const rows = subs.data ?? [];
  return (
    <Panel
      title="Subscribers"
      description="Stripe subscriptions and checkout activations synced from Checkout and verified webhooks."
      actions={<StatusBadge tone={rows.some((r) => r.status === "active") ? "success" : "neutral"}>{rows.length} record{rows.length === 1 ? "" : "s"}</StatusBadge>}
    >
      {subs.isPending ? (
        <LoadingBlocks rows={2} label="Loading Stripe subscribers" />
      ) : subs.isError ? (
        <LoadError what="Subscribers" message={messageOf(subs.error)} onRetry={() => void subs.refetch()} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-secondary">No subscriptions recorded yet. Complete a Sandbox or Live Checkout on /welcome to see subscribers appear here.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Subscriber / Scope</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Interval</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Stripe Sub</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-xs font-medium text-primary">{s.email ?? s.scopeKey}</TableCell>
                  <TableCell className="text-xs uppercase text-secondary">{s.planKey}</TableCell>
                  <TableCell className="text-xs text-secondary">{s.billingInterval}</TableCell>
                  <TableCell>
                    <StatusBadge tone={s.status === "active" || s.status === "trialing" ? "success" : s.status === "past_due" ? "warning" : "neutral"}>
                      {s.status}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted">{s.stripeSubscriptionId ?? "—"}</TableCell>
                  <TableCell className="text-xs text-muted">{new Date(s.updatedAt).toLocaleDateString()}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}

export function PaymentsTab() {
  const pay = usePayments();
  if (pay.isPending) return <LoadingBlocks rows={2} label="Reading the payment settings" />;
  if (pay.isError) return <LoadError what="The payment settings" message={messageOf(pay.error)} onRetry={() => void pay.refetch()} />;
  const p = pay.data;
  // read after the data arrives, so only in the browser (the server renders the loading state)
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const webhook = `${origin}${p.webhookPath}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(webhook);
      toast.success("The webhook address is copied.");
    } catch {
      toast.error("Copying is not allowed here. Select the address and copy it by hand.");
    }
  };
  return (
    <div className="space-y-4">
      <Panel
        title="Payments"
        description="Stripe takes the payments; no card details ever reach this app. Until the keys are saved, nothing can be bought and the public page asks for access instead."
        actions={
          p.hidden ? (
            <StatusBadge tone={p.configured ? "success" : "neutral"} data-testid="stripe-mode">{p.configured ? "Set up" : "Not configured"}</StatusBadge>
          ) : p.configured ? (
            <StatusBadge tone={p.mode === "live" ? "warning" : "info"} data-testid="stripe-mode">{p.mode === "live" ? "Live mode: real payments" : "Test mode: no real money"}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral" data-testid="stripe-mode">Not configured</StatusBadge>
          )
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-secondary" role="status">
            {p.hidden
              ? p.configured
                ? "Payments are set up. Their details are shown to the platform administrator only."
                : "Payments are not set up."
              : p.configured
                ? `The keys are ${p.mode} keys (read from their prefix).${p.webhookSecret ? " A webhook signing secret is saved." : " No webhook signing secret is saved yet, so Stripe's events cannot be checked; add it once the webhook exists."}`
                : p.reason}
          </p>
          <Field id="stripe-webhook" label="Webhook address" hint="In the Stripe Dashboard, Developers, Webhooks: add an endpoint with this address, then paste its signing secret below.">
            <div className="flex flex-wrap gap-2">
              <Input id="stripe-webhook" readOnly value={webhook} className="min-w-0 flex-1 font-mono text-xs" aria-describedby="stripe-webhook-hint" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
                <Copy className="h-3.5 w-3.5" aria-hidden /> Copy
              </Button>
            </div>
          </Field>
          <p className="text-xs text-muted">Shipwright verifies Stripe webhook signatures at this address for subscriptions and AI credit top-ups.</p>
        </div>
      </Panel>
      <CredentialsTab only={["stripe"]} intro={false} />
      <SubscribersPanel enabled={!p.hidden} />
    </div>
  );
}
