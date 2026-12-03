"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Layers, Radio, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorLine } from "@/components/ui/states";
import { api } from "@/lib/client";
import { downloadFile } from "@/lib/download";
import { keys } from "@/lib/queries";
import type { HardwareConceptLink } from "@/lib/twinscan/link";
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
import { DeviceLinkFieldTestPanel } from "./DeviceLinkFieldTestPanel";

interface TwinscanWorkbenchPanelProps {
  /** Current Shipwright concept ID. */
  projectId: string;
  /** Retained for BuildsView compatibility. */
  defaultTab?: "field-tests";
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
 * Authenticated Hardware Engine Stage 4 Panel: links the active Shipwright concept
 * to TwinScan's Hardware Studio project, syncs `hardware.envelope/v2`, builds Snapmaker U1
 * multi-body `.3MF` packages, and executes multi-device field tests that write Acceptance gates.
 */
export function TwinscanWorkbenchPanel({ projectId }: TwinscanWorkbenchPanelProps) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [manualId, setManualId] = useState<string>("");
  const [draftId, setDraftId] = useState<string>("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [jobBusy, setJobBusy] = useState(false);
  const [jobNotice, setJobNotice] = useState("");
  const [jobError, setJobError] = useState("");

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
  const online = Boolean(health.data?.configured && health.data?.ok);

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

  const selectProject = async (nextId: string) => {
    const next = nextId.trim();
    if (!next) return;
    setManualId(next);
    setDraftId(next);
    writeLinkedTwinscanProjectId(projectId, next);
    setSyncNotice("");
    setSyncError("");
    setJobNotice("");
    setJobError("");
    try {
      await api(`/api/projects/${encodeURIComponent(projectId)}/hardware-link`, {
        method: "PUT",
        body: JSON.stringify({ twinscanProjectId: next }),
      });
      await qc.invalidateQueries({ queryKey: ["hardware-link", projectId] });
    } catch {
      // Non-fatal UI fallback
    }
  };

  const handleSyncEnvelope = async () => {
    setSyncError("");
    setSyncNotice("");
    if (!linkedId) {
      setSyncError("Open Hardware Studio or link a Hardware Studio project ID first.");
      return;
    }
    setSyncBusy(true);
    try {
      const mat = await api<{
        ok: boolean;
        summary: { bomCount: number; wireCount: number; revisionSeq: number };
      }>("/api/integrations/twinscan/materialize", {
        method: "POST",
        body: JSON.stringify({
          shipwrightProjectId: projectId,
          twinscanProjectId: linkedId,
          replaceExisting: true,
        }),
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["twinscan-envelope", linkedId] }),
        qc.invalidateQueries({ queryKey: ["hardware-link", projectId] }),
        qc.invalidateQueries({ queryKey: keys.itemsOf(projectId) }),
        qc.invalidateQueries({ queryKey: keys.files(projectId) }),
      ]);
      setSyncNotice(
        `Synced rev #${mat.summary.revisionSeq} (${mat.summary.bomCount} parts, ${mat.summary.wireCount} wires materialized into Shipwright).`
      );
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
      ? "Engine offline"
      : summary
        ? `Envelope v2 · rev #${summary.revisionSeq}`
        : envelopeQuery.isLoading
          ? "Checking envelope…"
          : "Project unlinked";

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
                Device Link &amp; Field-Test Studio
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
              Validate BLE / multi-device bench telemetry against Hardware Studio Envelope v2 and record Acceptance test gates.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/s/design/studio">Open Hardware Studio</Link>
          </Button>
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
                {jobBusy ? "Building .3MF…" : "Snapmaker U1 .3MF"}
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant={open ? "subtle" : "outline"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <Radio className="h-3.5 w-3.5" aria-hidden />
            {open ? "Hide field tests" : "Run field tests"}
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
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                Linked engine project ID
              </span>
              <Input
                value={draftId || linkedId}
                onChange={(e) => setDraftId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void selectProject(draftId || linkedId);
                }}
                placeholder="mb_9a04d116"
                className="h-8 w-44 font-mono text-xs"
                aria-label="Linked engine project ID"
              />
            </label>
            <Button size="sm" variant="outline" className="h-8" onClick={() => void selectProject(draftId || linkedId)}>
              Link
            </Button>
          </div>

          {!configured ? (
            <div className="rounded-xl border border-dashed border-hairline bg-subtle px-5 py-8 text-center">
              <p className="text-sm font-medium text-primary">Hardware Engine address not configured</p>
              <p className="mt-1 text-xs text-secondary">
                Set <span className="font-mono text-primary">TWINSCAN_API_URL</span> or{" "}
                <span className="font-mono text-primary">PLANNER_URL</span> to activate field-test verification.
              </p>
            </div>
          ) : (
            <DeviceLinkFieldTestPanel
              key={`ft-${linkedId}`}
              shipwrightProjectId={projectId}
              twinscanProjectId={linkedId}
              envelope={envelope}
            />
          )}
        </div>
      )}
    </Card>
  );
}
