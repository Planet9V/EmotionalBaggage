"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/client";
import { formatMoney, formatPercent } from "@/lib/economics/money";
import type { TwinscanEnvelopeResult, TwinscanHealthResult } from "@/lib/twinscan/client";
import type { HardwareConceptLink } from "@/lib/twinscan/link";
import {
  readLinkedTwinscanProjectId,
  summarizeTwinscanEnvelope,
  writeLinkedTwinscanProjectId,
} from "@/lib/twinscan/economics";

interface TwinscanEconomicsCardProps {
  /** Active Shipwright concept ID. */
  projectId: string;
  /** Currency code active on Stage 5 Unit economics (e.g. `"USD"`). */
  currency: string;
}

/**
 * Surfaces live TwinScan Studio `hardware.envelope/v2` prototype BOM and Snapmaker U1
 * filament cost rollups inside Shipwright's Stage 5 Economics view.
 *
 * Returns `null` when `TWINSCAN_API_URL` is unset so existing Stage 5 static/DB economics
 * views remain completely unchanged.
 */
export function TwinscanEconomicsCard({ projectId, currency }: TwinscanEconomicsCardProps) {
  const qc = useQueryClient();
  const [manualId, setManualId] = useState<string>("");
  const [draftId, setDraftId] = useState<string>("");

  const hardwareLinkQuery = useQuery({
    queryKey: ["hardware-link", projectId],
    queryFn: () =>
      api<{ link: HardwareConceptLink | null }>(
        `/api/projects/${encodeURIComponent(projectId)}/hardware-link`
      ),
    retry: false,
    staleTime: 30_000,
  });

  const linkedId =
    manualId ||
    hardwareLinkQuery.data?.link?.twinscanProjectId ||
    readLinkedTwinscanProjectId(projectId);

  const health = useQuery({
    queryKey: ["twinscan-health"],
    queryFn: () => api<TwinscanHealthResult>("/api/integrations/twinscan/health"),
    retry: false,
    staleTime: 60_000,
  });

  const configured = Boolean(health.data?.configured);

  const envelopeQuery = useQuery({
    queryKey: ["twinscan-envelope", linkedId],
    queryFn: () =>
      api<TwinscanEnvelopeResult>(
        `/api/integrations/twinscan/envelope?projectId=${encodeURIComponent(linkedId)}&includeSiblings=true`
      ),
    enabled: configured && linkedId.length > 0,
    retry: false,
    staleTime: 30_000,
  });

  if (!configured) {
    return null;
  }

  const envelope = envelopeQuery.data?.envelope ?? null;
  const summary = envelope ? summarizeTwinscanEnvelope(envelope) : null;
  const fm = (amount: number) => formatMoney(amount, currency);

  const applyLink = async () => {
    const next = (draftId || linkedId).trim();
    if (!next) return;
    setManualId(next);
    setDraftId(next);
    writeLinkedTwinscanProjectId(projectId, next);
    try {
      await api(`/api/projects/${encodeURIComponent(projectId)}/hardware-link`, {
        method: "PUT",
        body: JSON.stringify({ twinscanProjectId: next }),
      });
      await qc.invalidateQueries({ queryKey: ["hardware-link", projectId] });
    } catch {
      // keep UI responsive
    }
  };

  const primaryToolheads = summary?.units[0]?.toolheadMap ?? {};
  const toolheadEntries = Object.entries(primaryToolheads);

  return (
    <Panel
      compact
      id="twinscan-economics"
      title="TwinScan Studio prototype BOM & Snapmaker U1 filament rollup"
      description="Live hardware.envelope/v2 cost rollup pulled from TwinScan Studio alongside Shipwright's unit economics."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={draftId || linkedId}
            onChange={(e) => setDraftId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void applyLink();
            }}
            aria-label="Linked TwinScan project ID"
            className="h-8 w-36 font-mono text-xs"
            placeholder="mb_9a04d116"
          />
          <Button size="sm" variant="outline" className="h-8" onClick={() => void applyLink()}>
            Load
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8"
            aria-label="Refresh TwinScan envelope"
            onClick={() => void envelopeQuery.refetch()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${envelopeQuery.isFetching ? "animate-spin" : ""}`} aria-hidden />
          </Button>
          {summary ? (
            <StatusBadge tone={summary.allErcOk ? "success" : "warning"}>
              rev #{summary.revisionSeq} · {summary.allErcOk ? "ERC pass" : "ERC conflict"}
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">Unlinked</StatusBadge>
          )}
        </div>
      }
    >
      {envelopeQuery.isLoading ? (
        <p className="text-xs text-secondary">Loading live TwinScan hardware.envelope/v2 rollup…</p>
      ) : !summary ? (
        <p className="text-xs text-secondary">
          No TwinScan envelope found for <span className="font-mono text-primary">{linkedId}</span>. Enter a TwinScan
          project ID above to overlay live prototype BOM and Snapmaker U1 filament costs; Shipwright&apos;s tables below
          continue using local project data.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-hairline bg-subtle p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Prototype BOM</p>
              <p className="mt-1 font-mono text-base font-semibold text-primary">
                {fm(summary.totalPrototypeBomUsd)}
              </p>
              <p className="text-xs text-secondary">
                Across {summary.units.length} linked unit{summary.units.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="rounded-lg border border-hairline bg-subtle p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Snapmaker U1 filament</p>
              <p className="mt-1 font-mono text-base font-semibold text-primary">
                {summary.totalFilamentGrams.toFixed(1)} g
              </p>
              <p className="font-mono text-xs text-secondary">
                {fm(summary.totalFilamentCostUsd)} material rollup
              </p>
            </div>
            <div className="rounded-lg border border-hairline bg-subtle p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Total prototype cost</p>
              <p className="mt-1 font-mono text-base font-semibold text-primary">
                {fm(summary.totalPrototypeCostUsd)}
              </p>
              <p className="text-xs text-secondary">{summary.familyName}</p>
            </div>
            <div className="rounded-lg border border-hairline bg-subtle p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">DFM / Collisions</p>
              <p className="mt-1 font-mono text-base font-semibold text-primary">
                {summary.totalCollisions} collision{summary.totalCollisions === 1 ? "" : "s"}
              </p>
              <p className="text-xs text-secondary">Printer: {summary.recommendedPrinter}</p>
            </div>
          </div>

          <Table>
            <caption className="sr-only">TwinScan Studio per-unit prototype BOM and filament cost rollup</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Unit</TableHead>
                <TableHead scope="col">MCU</TableHead>
                <TableHead scope="col" className="text-right">Outer dims (mm)</TableHead>
                <TableHead scope="col" className="text-right">Prototype BOM</TableHead>
                <TableHead scope="col" className="text-right">Filament</TableHead>
                <TableHead scope="col" className="text-right">Unit total</TableHead>
                <TableHead scope="col" className="text-right">FBA Small Std</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.units.map((u) => (
                <TableRow key={u.projectId || u.unitId}>
                  <TableCell className="text-primary">
                    <span className="font-medium">{u.name || u.unitId}</span>
                    <span className="ml-2 font-mono text-[11px] text-muted">{u.bomItemCount} parts</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-secondary">{u.boardId}</TableCell>
                  <TableCell className="text-right font-mono text-xs text-secondary">
                    {u.outerDimsMm.length === 3 ? u.outerDimsMm.map((d) => d.toFixed(1)).join(" × ") : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono">{fm(u.prototypeBomUsd)}</TableCell>
                  <TableCell className="text-right font-mono text-secondary">
                    {u.filamentGrams.toFixed(1)} g ({fm(u.filamentCostUsd)})
                  </TableCell>
                  <TableCell className="text-right font-mono font-medium text-primary">
                    {fm(u.totalPrototypeUnitUsd)}
                  </TableCell>
                  <TableCell className="text-right">
                    <StatusBadge tone={u.fbaSmallStandardCompliant ? "success" : "warning"}>
                      {u.fbaSmallStandardCompliant ? "Compliant" : "> 19 mm"}
                    </StatusBadge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {toolheadEntries.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                Snapmaker U1 4-Toolhead recipe
              </p>
              <div className="flex flex-wrap gap-2">
                {toolheadEntries.map(([head, material]) => (
                  <span
                    key={head}
                    className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-subtle px-2.5 py-1 text-xs text-secondary"
                  >
                    <span className="font-mono font-semibold text-primary">{head}</span>
                    <span>{material}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {summary.skuLadder.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                TwinScan SKU margin ladder (1K volume reference)
              </p>
              <Table>
                <caption className="sr-only">TwinScan Studio 1K volume SKU margin ladder</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">SKU</TableHead>
                    <TableHead scope="col" className="text-right">Retail</TableHead>
                    <TableHead scope="col" className="text-right">1K COGS</TableHead>
                    <TableHead scope="col" className="text-right">DTC Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.skuLadder.map((tier) => (
                    <TableRow key={tier.sku}>
                      <TableCell className="text-primary">{tier.sku}</TableCell>
                      <TableCell className="text-right font-mono">{fm(tier.retail_usd)}</TableCell>
                      <TableCell className="text-right font-mono">{fm(tier.cogs_1k_usd)}</TableCell>
                      <TableCell className="text-right font-mono font-medium text-primary">
                        {formatPercent(tier.dtc_margin_pct)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
