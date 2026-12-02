"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Download, Layers, Radio, RefreshCw } from "lucide-react";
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
import { NativeHardwareWorkbench } from "./NativeHardwareWorkbench";
import { DeviceLinkFieldTestPanel } from "./DeviceLinkFieldTestPanel";

type WorkbenchTab = "workbench" | "field-tests";

interface TwinscanWorkbenchPanelProps {
  /** Current Shipwright concept ID. */
  projectId: string;
  /** Optional initial tab when opened (defaults to `"workbench"`). */
  defaultTab?: WorkbenchTab;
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
 * Native authenticated Hardware Engine (TwinScan) Workbench & Multi-Device Field-Test bar
 * for Shipwright Stage 3 (3D Model) and Stage 4 (Prototype Builds).
 *
 * Eliminates the external `twinscan-web` iframe: all 3D previews, part library lookups,
 * design imports, Snapmaker U1 `.3MF` / STL / Gerber / PlatformIO downloads, WebSerial
 * captures, and field-test launch gates run natively inside Shipwright's authenticated shell.
 */
export function TwinscanWorkbenchPanel({ projectId, defaultTab = "workbench" }: TwinscanWorkbenchPanelProps) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<WorkbenchTab>(defaultTab);
  const [linkedId, setLinkedId] = useState<string>(() => readLinkedTwinscanProjectId(projectId));
  const [draftId, setDraftId] = useState<string>(() => readLinkedTwinscanProjectId(projectId));
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [jobBusy, setJobBusy] = useState(false);
  const [jobNotice, setJobNotice] = useState("");
  const [jobError, setJobError] = useState("");
  const [incomingTelemetry, setIncomingTelemetry] = useState("");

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

  const selectProject = (nextId: string) => {
    const next = nextId.trim();
    if (!next) return;
    setLinkedId(next);
    setDraftId(next);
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
                Native 3D Hardware Workbench &amp; Field-Test Studio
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
                ? "Native authenticated Three.js CAD, Snapmaker U1 multi-body .3MF, PlatformIO firmware, WebSerial monitor, and multi-device field tests."
                : "Configure TWINSCAN_API_URL or PLANNER_URL (or save the Planner address in Admin) to enable the native Hardware Engine."}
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
            <Box className="h-3.5 w-3.5" aria-hidden />
            {open ? "Hide workbench" : "Open native workbench"}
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
                  Linked engine project ID
                </span>
                <Input
                  value={draftId}
                  onChange={(e) => setDraftId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") selectProject(draftId);
                  }}
                  placeholder="mb_c54f4053"
                  className="h-8 w-44 font-mono text-xs"
                  aria-label="Linked engine project ID"
                />
              </label>
              <Button size="sm" variant="outline" className="h-8" onClick={() => selectProject(draftId)}>
                Link
              </Button>
            </div>

            <div
              className="inline-flex rounded-md border border-hairline bg-subtle p-0.5"
              role="tablist"
              aria-label="Native Hardware Workbench views"
            >
              <Button
                size="sm"
                role="tab"
                aria-selected={tab === "workbench"}
                variant={tab === "workbench" ? "subtle" : "ghost"}
                className="h-7 text-xs"
                onClick={() => setTab("workbench")}
              >
                <Box className="h-3.5 w-3.5" aria-hidden />
                3D Workbench
              </Button>
              <Button
                size="sm"
                role="tab"
                aria-selected={tab === "field-tests"}
                variant={tab === "field-tests" ? "subtle" : "ghost"}
                className="h-7 text-xs"
                onClick={() => setTab("field-tests")}
              >
                <Radio className="h-3.5 w-3.5" aria-hidden />
                Device Link &amp; Field Tests
              </Button>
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
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">ERC &amp; Fit</p>
                <p className="mt-1 text-sm font-medium text-primary">
                  {summary.allErcOk ? "ERC pass" : "ERC conflict"}
                </p>
                <p className="font-mono text-[11px] text-secondary">
                  {summary.totalCollisions} CAD collision{summary.totalCollisions === 1 ? "" : "s"}
                </p>
              </div>
            </div>
          )}

          {!configured ? (
            <div className="rounded-xl border border-dashed border-hairline bg-subtle px-5 py-8 text-center">
              <p className="text-sm font-medium text-primary">Hardware Engine address not configured</p>
              <p className="mt-1 text-xs text-secondary">
                Set <span className="font-mono text-primary">TWINSCAN_API_URL</span> or{" "}
                <span className="font-mono text-primary">PLANNER_URL</span> (for example{" "}
                <span className="font-mono text-primary">http://planner:8000</span>) to activate the native 3D
                workbench and field-test studio.
              </p>
            </div>
          ) : tab === "workbench" ? (
            <NativeHardwareWorkbench
              linkedProjectId={linkedId}
              onSelectProjectId={selectProject}
              envelope={envelope}
              onSendTelemetryToFieldTest={(captured) => {
                setIncomingTelemetry(captured);
                setTab("field-tests");
              }}
            />
          ) : (
            <DeviceLinkFieldTestPanel
              key={`ft-${linkedId}-${incomingTelemetry.length}`}
              shipwrightProjectId={projectId}
              twinscanProjectId={linkedId}
              envelope={envelope}
              incomingTelemetry={incomingTelemetry}
            />
          )}
        </div>
      )}
    </Card>
  );
}
