"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bot, Check, CreditCard, Cpu, ExternalLink, Megaphone, Play, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorLine, LoadingBlocks, NoConcept } from "@/components/ui/states";
import type { AgentDefinition } from "@/lib/agents/registry";
import type { AgentRunRecord } from "@/lib/agents/runner";
import type { CreditSummary, SubscriptionRecord } from "@/lib/billing/subscriptions";
import { useProject } from "@/lib/client";
import { api } from "@/lib/http";

type RunsPayload = {
  agents: AgentDefinition[];
  runs: AgentRunRecord[];
  credits: CreditSummary;
  subscription: SubscriptionRecord | null;
};

function badgeTone(status: AgentRunRecord["status"]) {
  if (status === "approved" || status === "executed") return "success";
  if (status === "rejected") return "danger";
  return "warning";
}

/**
 * Command center for Shipwright's Dual-Fleet Agents (Fleet B Internal DIY Maker agents +
 * Fleet A Growth & Promotion HITL agents) alongside monthly AI credit metering & Stripe billing portal.
 */
export function AgentStudioView() {
  const { project, loading: projectLoading } = useProject();
  const qc = useQueryClient();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [portalBusy, setPortalBusy] = useState(false);
  const [topupBusy, setTopupBusy] = useState(false);

  const queryKey = ["agent-runs", project?.id ?? ""];
  const runsQuery = useQuery({
    queryKey,
    enabled: Boolean(project?.id),
    queryFn: () => api<RunsPayload>(`/api/agents/runs?projectId=${encodeURIComponent(project!.id)}`),
  });
  const data = runsQuery.data ?? null;
  const loading = runsQuery.isLoading;
  const queryError = runsQuery.error instanceof Error ? runsQuery.error.message : "";

  const runAgent = async (agentKey: string) => {
    if (!project?.id) return;
    setBusyKey(agentKey);
    setError("");
    try {
      const res = await api<{ ok: boolean; run: AgentRunRecord; credits: CreditSummary }>("/api/agents/runs", {
        method: "POST",
        body: JSON.stringify({ projectId: project.id, agentKey }),
      });
      qc.setQueryData<RunsPayload>(queryKey, (prev) =>
        prev
          ? { ...prev, runs: [res.run, ...prev.runs], credits: res.credits }
          : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Agent run failed.");
    } finally {
      setBusyKey(null);
    }
  };

  const reviewRun = async (runId: number, status: "approved" | "rejected") => {
    setBusyKey(`review-${runId}`);
    setError("");
    try {
      const res = await api<{ ok: boolean; run: AgentRunRecord }>(`/api/agents/runs/${runId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      qc.setQueryData<RunsPayload>(queryKey, (prev) =>
        prev
          ? { ...prev, runs: prev.runs.map((r) => (r.id === runId ? res.run : r)) }
          : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update agent draft status.");
    } finally {
      setBusyKey(null);
    }
  };

  const openPortal = async () => {
    setPortalBusy(true);
    setError("");
    try {
      const res = await api<{ ok: boolean; url: string }>("/api/billing/portal", { method: "POST" });
      if (res.url) window.location.assign(res.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Billing portal unavailable until Stripe customer exists.");
    } finally {
      setPortalBusy(false);
    }
  };

  const buyTopup = async () => {
    setTopupBusy(true);
    setError("");
    try {
      const res = await api<{ ok: boolean; url: string }>("/api/billing/topup", { method: "POST" });
      if (res.url) window.location.assign(res.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start credit top-up checkout right now.");
    } finally {
      setTopupBusy(false);
    }
  };

  const internalAgents = (data?.agents ?? []).filter((a) => a.fleet === "internal");
  const growthAgents = (data?.agents ?? []).filter((a) => a.fleet === "growth");

  return (
    <>
      <PageHeader
        eyebrow={`Whole concept${project ? ` · ${project.name}` : ""}`}
        title="Dual-Fleet Agent Studio"
        blurb="Run Internal DIY Maker agents across BOM, wiring, DFM, and compliance, or stage Acquisition & Promotion drafts for human-in-the-loop approval."
      />

      <div className="space-y-6 px-8 py-6">
        {!project ? (
          <NoConcept loading={projectLoading} />
        ) : loading && !data ? (
          <LoadingBlocks rows={3} label="Loading Dual-Fleet Agent Studio" />
        ) : (
          <>
            {error || queryError ? <ErrorLine>{error || queryError}</ErrorLine> : null}

            {/* Subscription & Monthly Credit Meter */}
            <Card variant="flat" className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex items-start gap-3">
                <Bot className="mt-0.5 h-5 w-5 text-dutchOrange" aria-hidden />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-primary">
                      Plan & Monthly AI Credits ({data?.credits.periodYm ?? "Current Month"})
                    </h2>
                    <StatusBadge tone={data?.subscription?.status === "active" ? "success" : "neutral"}>
                      {data?.subscription?.status === "active"
                        ? `${data.subscription.planKey.toUpperCase()} ACTIVE`
                        : `${(data?.credits.planKey ?? "maker").toUpperCase()} TIER`}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 text-xs text-secondary">
                    Used <span className="font-mono font-semibold text-primary">{data?.credits.used ?? 0}</span> /{" "}
                    <span className="font-mono">{data?.credits.limit ?? 500}</span> credits · Remaining{" "}
                    <span className="font-mono font-semibold text-primary">{data?.credits.remaining ?? 500}</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href="/builds/baggage-claims-pro-duo">
                    View public teardown <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </Button>
                <Button variant="outline" size="sm" disabled={topupBusy} onClick={() => void buyTopup()}>
                  {topupBusy ? "Opening checkout..." : "Buy +500 Credits ($10)"}
                </Button>
                {data?.subscription?.stripeCustomerId ? (
                  <Button variant="outline" size="sm" disabled={portalBusy} onClick={() => void openPortal()}>
                    <CreditCard className="h-3.5 w-3.5" aria-hidden />
                    {portalBusy ? "Opening..." : "Manage Billing Portal"}
                  </Button>
                ) : (
                  <Button asChild size="sm">
                    <Link href="/welcome#pricing">
                      Upgrade Plan <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </Button>
                )}
              </div>
            </Card>

            {/* Fleet B: Internal DIY Maker Agents */}
            <section aria-labelledby="fleet-b-heading" className="space-y-3">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-dutchOrange" aria-hidden />
                <h2 id="fleet-b-heading" className="text-sm font-semibold uppercase tracking-wider text-primary">
                  Fleet B · Internal DIY Maker Agents
                </h2>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {internalAgents.map((agent) => (
                  <Card key={agent.key} variant="flat" className="flex flex-col justify-between p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-primary">{agent.name}</h3>
                        <span className="rounded-md border border-hairline bg-subtle px-2 py-0.5 font-mono text-[11px] text-secondary">
                          {agent.credits} cr
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-secondary">{agent.tagline}</p>
                      <ul className="mt-3 space-y-1 text-xs text-muted">
                        {agent.outputs.map((o) => (
                          <li key={o} className="flex items-center gap-1.5">
                            <Check className="h-3 w-3 text-dutchOrange" aria-hidden /> {o}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="mt-4 pt-3 border-t border-hairline">
                      <Button
                        size="sm"
                        disabled={busyKey === agent.key}
                        onClick={() => void runAgent(agent.key)}
                        className="w-full"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden />
                        {busyKey === agent.key ? "Running agent..." : `Run ${agent.name}`}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>

            {/* Fleet A: External Acquisition & Promotion Agents */}
            <section aria-labelledby="fleet-a-heading" className="space-y-3">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-dutchOrange" aria-hidden />
                <h2 id="fleet-a-heading" className="text-sm font-semibold uppercase tracking-wider text-primary">
                  Fleet A · Acquisition, Teardown & Lifecycle Agents
                </h2>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {growthAgents.map((agent) => (
                  <Card key={agent.key} variant="flat" className="flex flex-col justify-between p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-primary">{agent.name}</h3>
                        <span className="rounded-md border border-hairline bg-subtle px-2 py-0.5 font-mono text-[11px] text-secondary">
                          {agent.credits} cr
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-secondary">{agent.tagline}</p>
                      <ul className="mt-3 space-y-1 text-xs text-muted">
                        {agent.outputs.map((o) => (
                          <li key={o} className="flex items-center gap-1.5">
                            <Check className="h-3 w-3 text-dutchOrange" aria-hidden /> {o}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="mt-4 pt-3 border-t border-hairline">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyKey === agent.key}
                        onClick={() => void runAgent(agent.key)}
                        className="w-full"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden />
                        {busyKey === agent.key ? "Drafting..." : `Stage ${agent.name} Draft`}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>

            {/* Human-in-the-Loop Approval Queue */}
            <section aria-labelledby="hitl-heading" className="space-y-3">
              <h2 id="hitl-heading" className="text-sm font-semibold uppercase tracking-wider text-primary">
                Agent Output & HITL Approval Queue ({data?.runs.length ?? 0})
              </h2>
              {data && data.runs.length === 0 ? (
                <Card variant="flat" className="p-5 text-sm text-secondary">
                  No agent runs yet for this concept. Launch any Internal DIY or Growth agent above to generate a reviewable draft.
                </Card>
              ) : (
                <ul className="space-y-3">
                  {(data?.runs ?? []).map((run) => (
                    <li key={run.id}>
                      <Card variant="flat" className="p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge tone={badgeTone(run.status)}>{run.status.toUpperCase()}</StatusBadge>
                              <span className="rounded border border-hairline bg-subtle px-2 py-0.5 text-[11px] font-medium text-secondary">
                                {run.fleet === "internal" ? "Fleet B · Internal DIY" : "Fleet A · Growth"}
                              </span>
                              <span className="font-mono text-[11px] text-muted">{run.creditsUsed} credits</span>
                            </div>
                            <h3 className="mt-2 text-sm font-semibold text-primary">{run.title}</h3>
                            <p className="mt-1 text-xs leading-relaxed text-secondary">{run.summary}</p>
                          </div>

                          {run.status === "draft" ? (
                            <div className="flex shrink-0 items-center gap-2">
                              <Button
                                size="sm"
                                disabled={busyKey === `review-${run.id}`}
                                onClick={() => void reviewRun(run.id, "approved")}
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey === `review-${run.id}`}
                                onClick={() => void reviewRun(run.id, "rejected")}
                              >
                                <X className="h-3.5 w-3.5" aria-hidden /> Reject
                              </Button>
                            </div>
                          ) : null}
                        </div>
                        <pre className="mt-3 max-h-44 overflow-auto rounded-lg border border-hairline bg-subtle p-3 font-mono text-[11px] text-secondary">
                          {JSON.stringify(run.payload, null, 2)}
                        </pre>
                      </Card>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
