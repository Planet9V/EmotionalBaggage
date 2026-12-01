"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Download, ExternalLink, Layers, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorLine } from "@/components/ui/states";
import { api } from "@/lib/client";
import { downloadFile } from "@/lib/download";
import type {
  TwinscanEnvelopeResult,
  TwinscanHealthResult,
  TwinscanJobResult,
  TwinscanSyncResult,
} from "@/lib/twinscan/client";
import {
  readLinkedTwinscanProjectId,
  summarizeTwinscanEnvelope,
  writeLinkedTwinscanProjectId,
} from "@/lib/twinscan/economics";

type LensMode = "showcase" | "paired_duo";

interface TwinscanWorkbenchPanelProps {
  /** Current Shipwright concept ID. */
  projectId: string;
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Collapsible TwinScan Dual-Lens Workbench bar for Shipwright's Stage 3 3D Model view.
 *
 * Supports embedding TwinScan Studio (`showcase` / `paired_duo` lens), checking and pushing
 * `hardware.envelope/v2` sync state, and triggering one-click Snapmaker U1 4-Toolhead `.3MF`
 * generation. Degrades cleanly without errors when `TWINSCAN_API_URL` is unset.
 */
export function TwinscanWorkbenchPanel({ projectId }: TwinscanWorkbenchPanelProps) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [lens, setLens] = useState<LensMode>("showcase");
  const [linkedId, setLinkedId] = useState<string>(() => readLinkedTwinscanProjectId(projectId));
  const [draftId, setDraftId] = useState<string>(() => readLinkedTwinscanProjectId(projectId));
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [jobBusy, setJobBusy] = useState(false);
  const [jobNotice, setJobNotice] = useState("");
  const [jobError, setJobError] = useState("");

  const health = useQuery({
    queryKey: ["twinscan-health"],
    queryFn: () => api<TwinscanHealthResult>("/api/integrations/twinscan/health"),
    retry: false,
    staleTime: 60_000,
  });

  const configured = Boolean(health.data?.configured);
  const online = Boolean(health.data?.configured && health.data?.ok);
  const studioUrl = health.data?.studioUrl ?? (process.env.NEXT_PUBLIC_TWINSCAN_STUDIO_URL?.trim() || null);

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

  const envelope = envelopeQuery.data?.envelope ?? null;
  const summary = envelope ? summarizeTwinscanEnvelope(envelope) : null;

  const applyProjectLink = () => {
    const next = draftId.trim();
    if (!next) return;
    setLinkedId(next);
    writeLinkedTwinscanProjectId(projectId, next);
    setSyncNotice("");
    setSyncError("");
    setJobNotice("");
    setJobError("");
  };

  const handleSyncEnvelope = async () => {
    setSyncError("");
    setSyncNotice("");
    if (!envelope) {
      await envelopeQuery.refetch();
      return;
    }
    setSyncBusy(true);
    try {
      const nextPayload = {
        ...envelope,
        revision: {
          ...envelope.revision,
          seq: (envelope.revision?.seq ?? 1) + 1,
          source: "shipwright",
        },
      };
      const res = await api<TwinscanSyncResult>("/api/integrations/twinscan/envelope", {
        method: "POST",
        body: JSON.stringify({
          envelope: nextPayload,
          force: false,
          projectId,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["twinscan-envelope", linkedId] });
      const rev = res.envelope?.revision?.seq ?? nextPayload.revision.seq;
      const count = res.updated_project_ids?.length ?? envelope.units.length;
      setSyncNotice(`Synced hardware.envelope/v2 rev #${rev} (${count} unit${count === 1 ? "" : "s"}).`);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Could not sync envelope.");
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSnapmaker3mf = async () => {
    setJobError("");
    setJobNotice("");
    setJobBusy(true);
    try {
      const res = await api<TwinscanJobResult>("/api/integrations/twinscan/jobs/snapmaker_3mf", {
        method: "POST",
        body: JSON.stringify({
          project_id: linkedId,
          include_artifact_b64: true,
          fmt: "3mf",
          shipwright_project_id: projectId,
        }),
      });
      if (!res.ok) {
        setJobError(res.error ?? "Snapmaker U1 3MF job failed.");
        return;
      }
      if (res.artifact_b64) {
        const bytes = decodeBase64ToBytes(res.artifact_b64);
        const filename = res.artifact_filename ?? `${linkedId}-snapmaker-u1.3mf`;
        downloadFile(filename, bytes, "model/3mf");
        const kb = Math.max(1, Math.round(bytes.byteLength / 1024));
        const shaShort = res.artifact_sha256 ? ` · sha256 ${res.artifact_sha256.slice(0, 10)}` : "";
        setJobNotice(`Downloaded ${filename} (${kb} KB${shaShort}).`);
      } else {
        setJobNotice(`Snapmaker U1 job completed for ${linkedId}.`);
      }
    } catch (err) {
      setJobError(err instanceof Error ? err.message : "Snapmaker U1 3MF job failed.");
    } finally {
      setJobBusy(false);
    }
  };

  const statusTone = !configured
    ? "neutral"
    : !online
      ? "danger"
      : summary
        ? "success"
        : "warning";

  const statusLabel = !configured
    ? "Not configured"
    : !online
      ? "Bridge offline"
      : summary
        ? `Envelope v2 · rev #${summary.revisionSeq}`
        : envelopeQuery.isLoading
          ? "Checking envelope…"
          : "Project unlinked";

  const iframeUrl = studioUrl
    ? `${studioUrl.replace(/\/+$/, "")}/microbit?embed=shipwright&lens=${lens}${linkedId ? `&project=${encodeURIComponent(linkedId)}` : ""}`
    : null;

  return (
    <Card variant="flat" className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-hairline bg-subtle text-link">
            <Layers className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-primary">
                TwinScan Dual-Lens Workbench
              </h2>
              <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
              {summary && (
                <span className="font-mono text-xs text-secondary">
                  {summary.units.length} unit{summary.units.length === 1 ? "" : "s"} · $
                  {summary.totalPrototypeCostUsd.toFixed(2)} proto · {summary.totalFilamentGrams.toFixed(1)} g
                </span>
              )}
            </div>
            <p className="text-xs text-secondary">
              {configured
                ? "Live hardware.envelope/v2 bridge, Dual-Lens CAD preview, and Snapmaker U1 4-toolhead .3MF export."
                : "Set TWINSCAN_API_URL (and optional NEXT_PUBLIC_TWINSCAN_STUDIO_URL) to enable live TwinScan Studio sync."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {configured && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleSyncEnvelope()}
                disabled={syncBusy || !online}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? "animate-spin" : ""}`} aria-hidden />
                {syncBusy ? "Syncing…" : "Sync Envelope v2"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleSnapmaker3mf()}
                disabled={jobBusy || !online || !linkedId}
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                {jobBusy ? "Building .3MF…" : "Snapmaker U1 4-Toolhead .3MF"}
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant={open ? "subtle" : "outline"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <Box className="h-3.5 w-3.5" aria-hidden />
            {open ? "Hide workbench" : "Open workbench"}
          </Button>
        </div>
      </div>

      {syncNotice && <p className="mt-2 text-xs text-secondary">{syncNotice}</p>}
      {jobNotice && <p className="mt-2 font-mono text-xs text-primary">{jobNotice}</p>}
      {syncError && (
        <div className="mt-2">
          <ErrorLine>{syncError}</ErrorLine>
        </div>
      )}
      {jobError && (
        <div className="mt-2">
          <ErrorLine>{jobError}</ErrorLine>
        </div>
      )}

      {open && (
        <div className="mt-4 space-y-4 border-t border-hairline pt-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                  TwinScan project ID
                </span>
                <Input
                  value={draftId}
                  onChange={(e) => setDraftId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyProjectLink();
                  }}
                  placeholder="mb_6aba1e9c"
                  className="h-8 w-44 font-mono text-xs"
                  aria-label="TwinScan project ID"
                />
              </label>
              <Button size="sm" variant="outline" className="h-8" onClick={applyProjectLink}>
                Link
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-md border border-hairline bg-subtle p-0.5"
                role="group"
                aria-label="TwinScan lens mode"
              >
                <Button
                  size="sm"
                  variant={lens === "showcase" ? "subtle" : "ghost"}
                  className="h-7 text-xs"
                  aria-pressed={lens === "showcase"}
                  onClick={() => setLens("showcase")}
                >
                  Showcase lens
                </Button>
                <Button
                  size="sm"
                  variant={lens === "paired_duo" ? "subtle" : "ghost"}
                  className="h-7 text-xs"
                  aria-pressed={lens === "paired_duo"}
                  onClick={() => setLens("paired_duo")}
                >
                  Paired Duo lens
                </Button>
              </div>
              {iframeUrl && (
                <Button asChild size="sm" variant="ghost" className="h-8 text-xs">
                  <a href={iframeUrl} target="_blank" rel="noreferrer">
                    Open in tab <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </a>
                </Button>
              )}
            </div>
          </div>

          {summary && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-hairline bg-subtle p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Family</p>
                <p className="mt-1 truncate text-sm font-medium text-primary">{summary.familyName}</p>
                <p className="font-mono text-[11px] text-secondary">
                  rev #{summary.revisionSeq} · {summary.revisionSource}
                </p>
              </div>
              <div className="rounded-lg border border-hairline bg-subtle p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Prototype BOM</p>
                <p className="mt-1 font-mono text-sm font-semibold text-primary">
                  ${summary.totalPrototypeBomUsd.toFixed(2)}
                </p>
                <p className="font-mono text-[11px] text-secondary">
                  Total w/ filament: ${summary.totalPrototypeCostUsd.toFixed(2)}
                </p>
              </div>
              <div className="rounded-lg border border-hairline bg-subtle p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Snapmaker U1</p>
                <p className="mt-1 font-mono text-sm font-semibold text-primary">
                  {summary.totalFilamentGrams.toFixed(1)} g
                </p>
                <p className="font-mono text-[11px] text-secondary">
                  ${summary.totalFilamentCostUsd.toFixed(2)} filament · 4 toolheads
                </p>
              </div>
              <div className="rounded-lg border border-hairline bg-subtle p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">ERC & Fit</p>
                <p className="mt-1 text-sm font-medium text-primary">
                  {summary.allErcOk ? "ERC pass" : "ERC conflict"}
                </p>
                <p className="font-mono text-[11px] text-secondary">
                  {summary.totalCollisions} CAD collision{summary.totalCollisions === 1 ? "" : "s"}
                </p>
              </div>
            </div>
          )}

          {iframeUrl ? (
            <div className="overflow-hidden rounded-xl border border-hairline bg-subtle">
              <iframe
                title="TwinScan Dual-Lens Workbench"
                src={iframeUrl}
                className="h-[620px] w-full border-0 bg-surface"
                allow="fullscreen"
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-hairline bg-subtle px-5 py-8 text-center">
              <p className="text-sm font-medium text-primary">TwinScan Studio iframe URL not configured</p>
              <p className="mt-1 text-xs text-secondary">
                Set <span className="font-mono text-primary">NEXT_PUBLIC_TWINSCAN_STUDIO_URL</span> (for example{" "}
                <span className="font-mono text-primary">http://localhost:3000</span>) to embed the Dual-Lens CAD
                workbench here.
              </p>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
