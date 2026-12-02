"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  CheckCircle2,
  Cpu,
  Download,
  FileUp,
  Layers,
  Plug,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Unplug,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorLine } from "@/components/ui/states";
import { downloadFile } from "@/lib/download";
import type { HardwareEnvelopeV2 } from "@/lib/twinscan/client";
import { normalizeCatalogList } from "@/lib/twinscan/fieldTest";
import type { PreviewPartBox, PreviewRenderMode } from "./NativeThreePreview";

const NativeThreePreview = dynamic(
  () => import("./NativeThreePreview").then((m) => m.NativeThreePreview),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-72 items-center justify-center rounded-xl border border-hairline bg-subtle text-xs text-muted">
        Loading native 3D hardware preview…
      </div>
    ),
  }
);

interface EngineProject {
  id: string;
  name: string;
  board_id?: string;
  attachments?: Array<{ id?: string; accessory_id?: string; pin?: string }>;
  enclosure_config?: {
    outer_dims_mm?: number[];
    width_mm?: number;
    depth_mm?: number;
    height_mm?: number;
    printer_id?: string;
  };
  product_family?: Record<string, unknown>;
}

interface CatalogBoard {
  id: string;
  name: string;
  dims_mm?: number[];
  cost_usd?: number;
  in_stock?: boolean;
}

interface CatalogAccessory {
  id: string;
  name: string;
  category?: string;
  dims_mm?: number[];
  cost_usd?: number;
  in_stock?: boolean;
  on_hand?: boolean;
  custom?: boolean;
}

interface CatalogResponse {
  boards?: CatalogBoard[] | Record<string, CatalogBoard>;
  accessories?: CatalogAccessory[] | Record<string, CatalogAccessory>;
}

interface ParsedDesignBlueprint {
  family_name?: string;
  units?: Array<{
    unit_id?: string;
    name?: string;
    board_id?: string;
    parts?: unknown[];
  }>;
  [key: string]: unknown;
}

interface CollisionReport {
  has_enclosure?: boolean;
  collision_count: number;
  clear_count?: number;
  total_overlap_mm3?: number;
  colliding_ids?: string[];
}

interface PrototypeSummaryReport {
  readiness?: { overall_pct?: number; gates_passed?: number; gates_total?: number; summary?: string };
  power_budget?: {
    rail_3v3_ma?: number;
    rail_5v_ma?: number;
    estimated_runtime_h?: number;
    warnings?: string[];
  };
  bom?: { total_cost_usd?: number; item_count?: number };
  wire_cut_list?: Array<{ wire_id?: string; from?: string; to?: string; cut_mm?: number; awg?: string }>;
  bringup_checklist?: string[];
}

interface ResearchReportResponse {
  report?: {
    provider?: string;
    model_used?: string;
    summary?: string;
    schematic_notes?: string[];
    discovered_components?: Array<{ name?: string; category?: string; unit_cost_usd?: number }>;
    citations?: Array<{ title?: string; url?: string } | string>;
  };
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array> | null;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

interface NativeHardwareWorkbenchProps {
  /** Linked Hardware Engine project ID (e.g. `mb_c54f4053`). */
  linkedProjectId: string;
  /** Callback when the user switches or builds an engine project. */
  onSelectProjectId: (projectId: string) => void;
  /** Loaded `hardware.envelope/v2` payload (if available). */
  envelope: HardwareEnvelopeV2 | null;
  /** Optional callback to pass captured WebSerial lines to the Field-Test Studio. */
  onSendTelemetryToFieldTest?: (capturedText: string) => void;
}

const PROXY_BASE = "/api/integrations/twinscan/proxy/api/microbit";

async function proxyJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${PROXY_BASE}${path}`, {
    ...init,
    credentials: "same-origin",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = `Request failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string; detail?: string };
      message = parsed.error || parsed.detail || message;
    } catch {
      if (text.trim()) message = text.trim().slice(0, 200);
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function dimsFromAny(raw: unknown, fallback: [number, number, number]): [number, number, number] {
  if (Array.isArray(raw) && raw.length >= 3) {
    const [a, b, c] = raw.map((v) => Number(v));
    if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && a > 0 && b > 0 && c > 0) {
      return [a, b, c];
    }
  }
  return fallback;
}

/**
 * Native authenticated 3D Hardware Workbench rendered directly inside Shipwright's shell.
 *
 * Talks exclusively to same-origin `/api/integrations/twinscan/proxy/api/microbit/...`
 * behind Shipwright's Better Auth + 2FA session guard (zero external iframes).
 */
export function NativeHardwareWorkbench({
  linkedProjectId,
  onSelectProjectId,
  envelope,
  onSendTelemetryToFieldTest,
}: NativeHardwareWorkbenchProps) {
  const qc = useQueryClient();
  const [renderMode, setRenderMode] = useState<PreviewRenderMode>("seethrough");
  const [partSearch, setPartSearch] = useState("");
  const [onHandOnly, setOnHandOnly] = useState(false);
  const [selectedBoardId, setSelectedBoardId] = useState("");
  const [downloadBusy, setDownloadBusy] = useState<string | null>(null);
  const [downloadNotice, setDownloadNotice] = useState("");
  const [downloadError, setDownloadError] = useState("");

  // Design File Importer state
  const [importBusy, setImportBusy] = useState(false);
  const [buildBusy, setBuildBusy] = useState(false);
  const [parsedBlueprint, setParsedBlueprint] = useState<ParsedDesignBlueprint | null>(null);
  const [importNotice, setImportNotice] = useState("");
  const [importError, setImportError] = useState("");

  // Engineering actions (board change, fit check, wiring summary, AI co-pilot)
  const [boardApplyBusy, setBoardApplyBusy] = useState(false);
  const [boardNotice, setBoardNotice] = useState("");
  const [fitBusy, setFitBusy] = useState(false);
  const [fitReport, setFitReport] = useState<CollisionReport | null>(null);
  const [fitNotice, setFitNotice] = useState("");
  const [fitError, setFitError] = useState("");
  const [showWiringSummary, setShowWiringSummary] = useState(false);
  const [showResearch, setShowResearch] = useState(false);
  const [researchQuery, setResearchQuery] = useState("");
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchResult, setResearchResult] = useState<ResearchReportResponse["report"] | null>(null);
  const [researchError, setResearchError] = useState("");

  // WebSerial (115200 baud) monitor state
  const serialSupported = useSyncExternalStore(
    () => () => undefined,
    () => typeof navigator !== "undefined" && Boolean((navigator as NavigatorWithSerial).serial),
    () => false
  );
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialLines, setSerialLines] = useState<string[]>([]);
  const [serialError, setSerialError] = useState("");
  const serialPortRef = useRef<SerialPortLike | null>(null);
  const serialReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);

  const projectsQuery = useQuery({
    queryKey: ["twinscan-proxy-projects"],
    queryFn: async () => {
      const data = await proxyJson<{ projects?: EngineProject[] } | EngineProject[]>("/projects");
      return Array.isArray(data) ? data : (data.projects ?? []);
    },
    retry: false,
    staleTime: 30_000,
  });

  const catalogQuery = useQuery({
    queryKey: ["twinscan-proxy-catalog"],
    queryFn: () => proxyJson<CatalogResponse>("/catalog"),
    retry: false,
    staleTime: 60_000,
  });

  const projects = useMemo(
    () => (Array.isArray(projectsQuery.data) ? projectsQuery.data : []),
    [projectsQuery.data]
  );
  const boards = useMemo(
    () => normalizeCatalogList(catalogQuery.data?.boards),
    [catalogQuery.data]
  );
  const accessories = useMemo(
    () => normalizeCatalogList(catalogQuery.data?.accessories),
    [catalogQuery.data]
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === linkedProjectId) ?? projects[0] ?? null,
    [projects, linkedProjectId]
  );
  const activeProjectId = activeProject?.id || linkedProjectId;
  const effectiveBoardId = selectedBoardId || activeProject?.board_id || "";
  const boardDirty = Boolean(
    selectedBoardId && activeProject?.id && selectedBoardId !== (activeProject.board_id ?? "")
  );

  // Auto-select first real engine project if linkedProjectId doesn't exist yet (e.g. fresh workspace)
  useEffect(() => {
    if (projects.length > 0 && linkedProjectId && !projects.some((p) => p.id === linkedProjectId)) {
      onSelectProjectId(projects[0].id);
    }
  }, [projects, linkedProjectId, onSelectProjectId]);

  const prototypeSummaryQuery = useQuery({
    queryKey: ["twinscan-proxy-summary", activeProjectId],
    queryFn: () =>
      proxyJson<PrototypeSummaryReport>(`/projects/${encodeURIComponent(activeProjectId)}/prototype/summary`),
    enabled: showWiringSummary && Boolean(activeProjectId),
    retry: false,
    staleTime: 20_000,
  });

  const activeEnvelopeUnit = useMemo(() => {
    if (!envelope?.units?.length) return null;
    return envelope.units.find((u) => u.project_id === activeProjectId) ?? envelope.units[0] ?? null;
  }, [envelope, activeProjectId]);

  const outerDimsMm = useMemo<[number, number, number]>(() => {
    if (activeEnvelopeUnit?.mechanics?.outer_dims_mm?.length === 3) {
      return dimsFromAny(activeEnvelopeUnit.mechanics.outer_dims_mm, [82, 56, 20]);
    }
    const cfg = activeProject?.enclosure_config;
    if (cfg?.outer_dims_mm?.length === 3) {
      return dimsFromAny(cfg.outer_dims_mm, [82, 56, 20]);
    }
    if (cfg?.width_mm && cfg?.depth_mm && cfg?.height_mm) {
      return [cfg.width_mm, cfg.depth_mm, cfg.height_mm];
    }
    return [82, 56, 20];
  }, [activeEnvelopeUnit, activeProject]);

  const previewParts = useMemo<PreviewPartBox[]>(() => {
    if (activeEnvelopeUnit?.bom?.length) {
      return activeEnvelopeUnit.bom.map((item) => ({
        id: item.item_id,
        name: item.name,
        role: item.role,
        dimsMm: dimsFromAny(item.dims_mm, [18, 14, 5]),
      }));
    }
    const accById = new Map(accessories.map((a) => [a.id, a]));
    const out: PreviewPartBox[] = [];
    const boardId = activeProject?.board_id || selectedBoardId;
    const board = boards.find((b) => b.id === boardId);
    if (board) {
      out.push({
        id: board.id,
        name: board.name,
        role: "mcu",
        dimsMm: dimsFromAny(board.dims_mm, [21, 18, 5]),
      });
    }
    for (const att of activeProject?.attachments ?? []) {
      const acc = att.accessory_id ? accById.get(att.accessory_id) : undefined;
      if (acc) {
        out.push({
          id: acc.id,
          name: acc.name,
          role: acc.category ?? "sensor",
          dimsMm: dimsFromAny(acc.dims_mm, [16, 12, 4]),
        });
      }
    }
    return out;
  }, [activeEnvelopeUnit, activeProject, accessories, boards, selectedBoardId]);

  const filteredAccessories = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    return accessories.filter((item) => {
      const inStock = Boolean(item.in_stock ?? item.on_hand);
      if (onHandOnly && !inStock) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        (item.category ?? "").toLowerCase().includes(q)
      );
    });
  }, [accessories, partSearch, onHandOnly]);

  const handleBinaryDownload = async (
    key: string,
    path: string,
    method: "GET" | "POST",
    fallbackFilename: string,
    mime: string,
    jsonBody?: Record<string, unknown>
  ) => {
    if (!activeProjectId) return;
    setDownloadBusy(key);
    setDownloadError("");
    setDownloadNotice("");
    try {
      const res = await fetch(`${PROXY_BASE}${path}`, {
        method,
        credentials: "same-origin",
        headers: jsonBody ? { "Content-Type": "application/json" } : undefined,
        body: jsonBody ? JSON.stringify(jsonBody) : undefined,
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(errText.slice(0, 180) || `Export failed (HTTP ${res.status})`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const disp = res.headers.get("content-disposition") ?? "";
      const nameMatch = disp.match(/filename="?([^"]+)"?/i);
      const filename = nameMatch?.[1] || fallbackFilename;
      downloadFile(filename, bytes, res.headers.get("content-type") || mime);
      const kb = Math.max(1, Math.round(bytes.byteLength / 1024));
      setDownloadNotice(`Downloaded ${filename} (${kb} KB).`);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Artifact download failed.");
    } finally {
      setDownloadBusy(null);
    }
  };

  const handleDesignFileUpload = async (file: File | null) => {
    if (!file) return;
    setImportBusy(true);
    setImportError("");
    setImportNotice("");
    setParsedBlueprint(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("use_ai", "false");
      form.append("enrich_web", "false");
      const res = await fetch(`${PROXY_BASE}/design/parse-file`, {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text.slice(0, 200) || `Design parse failed (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { blueprint?: ParsedDesignBlueprint };
      if (!data.blueprint) throw new Error("Engine returned no blueprint payload.");
      setParsedBlueprint(data.blueprint);
      const unitCount = Array.isArray(data.blueprint.units) ? data.blueprint.units.length : 0;
      setImportNotice(`Parsed "${file.name}" (${unitCount} unit${unitCount === 1 ? "" : "s"} detected). Ready to build.`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Could not parse design specification file.");
    } finally {
      setImportBusy(false);
    }
  };

  const handleBuildBlueprint = async () => {
    if (!parsedBlueprint) return;
    setBuildBusy(true);
    setImportError("");
    try {
      const data = await proxyJson<{
        projects?: Array<{ id?: string; project_id?: string }>;
        created_project_ids?: string[];
      }>("/design/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blueprint: parsedBlueprint,
          build_enclosures: true,
          generate_firmware: true,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["twinscan-proxy-projects"] });
      await qc.invalidateQueries({ queryKey: ["twinscan-proxy-catalog"] });
      const firstId =
        data.created_project_ids?.[0] ??
        data.projects?.[0]?.id ??
        data.projects?.[0]?.project_id ??
        "";
      if (firstId) {
        onSelectProjectId(firstId);
      }
      setImportNotice(
        `Built blueprint units in Hardware Engine${firstId ? ` (switched to ${firstId})` : ""}.`
      );
      setParsedBlueprint(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Could not build blueprint units.");
    } finally {
      setBuildBusy(false);
    }
  };

  const handleApplyBoardChange = async () => {
    if (!activeProjectId || !selectedBoardId) return;
    setBoardApplyBusy(true);
    setBoardNotice("");
    setDownloadError("");
    try {
      await proxyJson(`/projects/${encodeURIComponent(activeProjectId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ board_id: selectedBoardId }),
      });
      await qc.invalidateQueries({ queryKey: ["twinscan-proxy-projects"] });
      await qc.invalidateQueries({ queryKey: ["twinscan-envelope"] });
      await qc.invalidateQueries({ queryKey: ["twinscan-proxy-summary", activeProjectId] });
      setBoardNotice(`Switched target board to ${selectedBoardId}.`);
      setSelectedBoardId("");
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Could not update controller board.");
    } finally {
      setBoardApplyBusy(false);
    }
  };

  const handleCheckFit = async () => {
    if (!activeProjectId) return;
    setFitBusy(true);
    setFitError("");
    setFitNotice("");
    try {
      const report = await proxyJson<CollisionReport>(
        `/projects/${encodeURIComponent(activeProjectId)}/cad/collisions`
      );
      setFitReport(report);
      setFitNotice(
        report.collision_count === 0
          ? `Fit check passed (${report.clear_count ?? 0} clear part${report.clear_count === 1 ? "" : "s"}, 0 collisions).`
          : `${report.collision_count} collision${report.collision_count === 1 ? "" : "s"} (${Number(report.total_overlap_mm3 ?? 0).toFixed(1)} mm³ overlap).`
      );
    } catch (err) {
      setFitError(err instanceof Error ? err.message : "Fit collision check failed.");
    } finally {
      setFitBusy(false);
    }
  };

  const handleAutoClearFit = async () => {
    if (!activeProjectId) return;
    setFitBusy(true);
    setFitError("");
    setFitNotice("");
    try {
      const res = await proxyJson<{ added_cuts?: number; after?: CollisionReport }>(
        `/projects/${encodeURIComponent(activeProjectId)}/cad/auto-clear`,
        { method: "POST" }
      );
      if (res.after) setFitReport(res.after);
      await qc.invalidateQueries({ queryKey: ["twinscan-proxy-projects"] });
      await qc.invalidateQueries({ queryKey: ["twinscan-envelope"] });
      setFitNotice(
        `Auto-clear carved ${res.added_cuts ?? 0} pocket${res.added_cuts === 1 ? "" : "s"}; remaining collisions: ${res.after?.collision_count ?? 0}.`
      );
    } catch (err) {
      setFitError(err instanceof Error ? err.message : "Auto-clear clearance failed.");
    } finally {
      setFitBusy(false);
    }
  };

  const handleRunResearch = async () => {
    const q = researchQuery.trim();
    if (!activeProjectId || !q) return;
    setResearchBusy(true);
    setResearchError("");
    try {
      const res = await proxyJson<ResearchReportResponse>(
        `/projects/${encodeURIComponent(activeProjectId)}/research`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: q, mode: "fast", auto_add: false }),
        }
      );
      setResearchResult(res.report ?? null);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : "AI Hardware Co-Pilot query failed.");
    } finally {
      setResearchBusy(false);
    }
  };

  const disconnectSerial = useCallback(async () => {
    try {
      if (serialReaderRef.current) {
        await serialReaderRef.current.cancel().catch(() => undefined);
        serialReaderRef.current.releaseLock();
        serialReaderRef.current = null;
      }
      if (serialPortRef.current) {
        await serialPortRef.current.close().catch(() => undefined);
        serialPortRef.current = null;
      }
    } finally {
      setSerialConnected(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      void disconnectSerial();
    };
  }, [disconnectSerial]);

  const connectSerial = async () => {
    setSerialError("");
    const serialApi = (navigator as NavigatorWithSerial).serial;
    if (!serialApi) {
      setSerialError("WebSerial requires Chrome or Edge over HTTPS / localhost.");
      return;
    }
    try {
      const port = await serialApi.requestPort();
      await port.open({ baudRate: 115200 });
      serialPortRef.current = port;
      setSerialConnected(true);

      const readable = port.readable;
      if (!readable) return;
      const reader = readable.getReader();
      serialReaderRef.current = reader;
      const decoder = new TextDecoder();
      let remainder = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        remainder += decoder.decode(value, { stream: true });
        const parts = remainder.split(/\r?\n/);
        remainder = parts.pop() ?? "";
        const fresh = parts.map((line) => line.trim()).filter(Boolean);
        if (fresh.length) {
          setSerialLines((prev) => [...prev, ...fresh].slice(-250));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/No port selected/i.test(msg)) {
        setSerialError(`Serial monitor error: ${msg}`);
      }
      await disconnectSerial();
    }
  };

  return (
    <div className="space-y-4">
      {/* Top toolbar: project switcher + render modes + artifact downloads */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
              Hardware engine project
            </span>
            <NativeSelect
              aria-label="Hardware engine project"
              value={activeProjectId}
              onChange={(e) => onSelectProjectId(e.target.value)}
              className="h-8 min-w-[220px] font-mono text-xs"
            >
              {projects.length === 0 && (
                <option value={linkedProjectId || ""}>
                  {projectsQuery.isLoading ? "Loading projects…" : linkedProjectId || "No projects yet"}
                </option>
              )}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button
            size="sm"
            variant="ghost"
            className="h-8"
            onClick={() => {
              void projectsQuery.refetch();
              void catalogQuery.refetch();
            }}
            aria-label="Refresh hardware projects and catalog"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${projectsQuery.isFetching || catalogQuery.isFetching ? "animate-spin" : ""}`}
              aria-hidden
            />
          </Button>
        </div>

        <div
          className="inline-flex rounded-md border border-hairline bg-subtle p-0.5"
          role="group"
          aria-label="3D enclosure preview mode"
        >
          {(
            [
              ["finished", "Finished"],
              ["seethrough", "See-through"],
              ["wireframe", "Wireframe"],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={renderMode === id ? "subtle" : "ghost"}
              className="h-7 text-xs"
              aria-pressed={renderMode === id}
              onClick={() => setRenderMode(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {/* Interactive Three.js 3D Preview + Artifact Download Bar */}
      <NativeThreePreview
        outerDimsMm={outerDimsMm}
        parts={previewParts}
        mode={renderMode}
        toolheadMap={activeEnvelopeUnit?.mechanics?.toolhead_map}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!activeProjectId || downloadBusy !== null}
          onClick={() =>
            void handleBinaryDownload(
              "3mf",
              `/projects/${encodeURIComponent(activeProjectId)}/cad/export/3mf`,
              "POST",
              `${activeProjectId}-snapmaker-u1.3mf`,
              "model/3mf",
              { printer_id: "snapmaker_u1" }
            )
          }
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          {downloadBusy === "3mf" ? "Building .3MF…" : "Snapmaker U1 Multi-Body .3MF"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!activeProjectId || downloadBusy !== null}
          onClick={() =>
            void handleBinaryDownload(
              "stl",
              `/projects/${encodeURIComponent(activeProjectId)}/cad/export/stl`,
              "POST",
              `${activeProjectId}-enclosure.stl`,
              "model/stl",
              {}
            )
          }
        >
          <Box className="h-3.5 w-3.5" aria-hidden />
          {downloadBusy === "stl" ? "Exporting STL…" : "Export STL"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!activeProjectId || downloadBusy !== null}
          onClick={() =>
            void handleBinaryDownload(
              "gerber",
              `/projects/${encodeURIComponent(activeProjectId)}/pcb/gerbers.zip`,
              "GET",
              `${activeProjectId}-gerbers.zip`,
              "application/zip"
            )
          }
        >
          <Layers className="h-3.5 w-3.5" aria-hidden />
          {downloadBusy === "gerber" ? "Packaging Gerbers…" : "Gerber .zip"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!activeProjectId || downloadBusy !== null}
          onClick={() =>
            void handleBinaryDownload(
              "platformio",
              `/projects/${encodeURIComponent(activeProjectId)}/firmware/platformio.zip`,
              "GET",
              `${activeProjectId}-platformio.zip`,
              "application/zip"
            )
          }
        >
          <Cpu className="h-3.5 w-3.5" aria-hidden />
          {downloadBusy === "platformio" ? "Bundling Firmware…" : "PlatformIO .zip"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!activeProjectId || fitBusy}
          onClick={() => void handleCheckFit()}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          {fitBusy ? "Checking Fit…" : "Check Fit"}
        </Button>
        {fitReport && fitReport.collision_count > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={!activeProjectId || fitBusy}
            onClick={() => void handleAutoClearFit()}
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden />
            Auto-Clear Fit
          </Button>
        )}
        <Button
          size="sm"
          variant={showWiringSummary ? "subtle" : "outline"}
          disabled={!activeProjectId}
          aria-pressed={showWiringSummary}
          onClick={() => setShowWiringSummary((v) => !v)}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden />
          Wiring &amp; BOM Summary
        </Button>
        <Button
          size="sm"
          variant={showResearch ? "subtle" : "outline"}
          disabled={!activeProjectId}
          aria-pressed={showResearch}
          onClick={() => setShowResearch((v) => !v)}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          AI Hardware Co-Pilot
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <Link href="/printers">
            <Printer className="h-3.5 w-3.5" aria-hidden />
            Snapmaker U1 Printers
          </Link>
        </Button>
      </div>

      {downloadNotice && <p className="font-mono text-xs text-primary">{downloadNotice}</p>}
      {boardNotice && <p className="font-mono text-xs text-primary">{boardNotice}</p>}
      {fitNotice && (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={fitReport?.collision_count === 0 ? "success" : "warning"}>
            {fitReport?.collision_count === 0 ? (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" aria-hidden /> Fit OK
              </span>
            ) : (
              `${fitReport?.collision_count ?? 0} collision(s)`
            )}
          </StatusBadge>
          <span className="font-mono text-xs text-secondary">{fitNotice}</span>
        </div>
      )}
      {downloadError && <ErrorLine>{downloadError}</ErrorLine>}
      {fitError && <ErrorLine>{fitError}</ErrorLine>}

      {showWiringSummary && (
        <Card variant="flat" className="p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Wiring, Power Rail &amp; BOM Readiness
            </h3>
            {prototypeSummaryQuery.data?.readiness && (
              <StatusBadge tone="neutral">
                Readiness {prototypeSummaryQuery.data.readiness.overall_pct ?? 0}% (
                {prototypeSummaryQuery.data.readiness.gates_passed ?? 0}/
                {prototypeSummaryQuery.data.readiness.gates_total ?? 4} gates)
              </StatusBadge>
            )}
          </div>
          {prototypeSummaryQuery.isLoading ? (
            <p className="mt-2 text-xs text-secondary">Computing wiring &amp; power budget…</p>
          ) : prototypeSummaryQuery.error ? (
            <div className="mt-2">
              <ErrorLine>
                {prototypeSummaryQuery.error instanceof Error
                  ? prototypeSummaryQuery.error.message
                  : "Could not load wiring & BOM summary."}
              </ErrorLine>
            </div>
          ) : (
            <div className="mt-3 space-y-2.5 text-xs">
              {prototypeSummaryQuery.data?.readiness?.summary && (
                <p className="text-secondary">{prototypeSummaryQuery.data.readiness.summary}</p>
              )}
              {(prototypeSummaryQuery.data?.power_budget?.warnings?.length ?? 0) > 0 && (
                <ul className="space-y-1 rounded-lg border border-hairline bg-subtle p-2.5 font-mono text-[11px] text-primary">
                  {prototypeSummaryQuery.data?.power_budget?.warnings?.map((w, i) => (
                    <li key={i}>! {w}</li>
                  ))}
                </ul>
              )}
              {(prototypeSummaryQuery.data?.wire_cut_list?.length ?? 0) > 0 && (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {prototypeSummaryQuery.data?.wire_cut_list?.slice(0, 12).map((w, idx) => (
                    <div
                      key={`${w.wire_id ?? idx}`}
                      className="flex items-center justify-between gap-2 rounded border border-hairline bg-subtle px-2 py-1 font-mono text-[11px]"
                    >
                      <span className="truncate text-primary">
                        {w.wire_id}: {w.from} → {w.to}
                      </span>
                      <span className="shrink-0 text-secondary">
                        {w.cut_mm ?? 50}mm · {w.awg ?? "26 AWG"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {showResearch && (
        <Card variant="flat" className="p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                AI Hardware Co-Pilot
              </h3>
              <p className="text-xs text-secondary">
                Research parts, pinouts, and safety specs using Postgres-stored OpenRouter / Perplexity keys.
              </p>
            </div>
            {researchResult?.provider && (
              <StatusBadge tone="neutral">
                {researchResult.provider}
                {researchResult.model_used ? ` · ${researchResult.model_used}` : ""}
              </StatusBadge>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Input
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleRunResearch();
              }}
              placeholder="e.g. XIAO ESP32S3 I2S NS4168 wiring + battery rail headroom"
              className="h-8 min-w-[240px] flex-1 text-xs"
              aria-label="AI Hardware Co-Pilot query"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              disabled={researchBusy || !researchQuery.trim()}
              onClick={() => void handleRunResearch()}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              {researchBusy ? "Researching…" : "Run Research"}
            </Button>
          </div>
          {researchError && (
            <div className="mt-2">
              <ErrorLine>{researchError}</ErrorLine>
            </div>
          )}
          {researchResult && (
            <div className="mt-3 space-y-2 rounded-lg border border-hairline bg-subtle p-3 text-xs">
              {researchResult.summary && <p className="text-primary">{researchResult.summary}</p>}
              {(researchResult.discovered_components?.length ?? 0) > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {researchResult.discovered_components?.slice(0, 6).map((c, idx) => (
                    <StatusBadge key={idx} tone="neutral">
                      {c.name || "Component"}
                      {typeof c.unit_cost_usd === "number" ? ` ($${c.unit_cost_usd.toFixed(2)})` : ""}
                    </StatusBadge>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}
      {projectsQuery.error && (
        <ErrorLine>
          {projectsQuery.error instanceof Error
            ? projectsQuery.error.message
            : "Could not load Hardware Engine projects."}
        </ErrorLine>
      )}

      {/* Lower two-column grid: Board & Part Library + Design Importer & WebSerial */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Board & Part Library */}
        <Card variant="flat" className="p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                Board &amp; Part Library
              </h3>
              <p className="text-xs text-secondary">
                {boards.length} board{boards.length === 1 ? "" : "s"} · {accessories.length} component
                {accessories.length === 1 ? "" : "s"}
              </p>
            </div>
            <Button
              size="chip"
              variant={onHandOnly ? "subtle" : "outline"}
              aria-pressed={onHandOnly}
              onClick={() => setOnHandOnly((v) => !v)}
            >
              On Hand {onHandOnly ? "only" : "filter"}
            </Button>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                Target controller board
              </span>
              <NativeSelect
                aria-label="Target controller board"
                value={effectiveBoardId}
                onChange={(e) => setSelectedBoardId(e.target.value)}
                className="h-8 text-xs"
              >
                <option value="">All boards</option>
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.dims_mm?.length === 3 ? ` (${b.dims_mm.join("×")} mm)` : ""}
                  </option>
                ))}
              </NativeSelect>
              {boardDirty && (
                <Button
                  size="chip"
                  variant="outline"
                  className="mt-1.5"
                  disabled={boardApplyBusy}
                  onClick={() => void handleApplyBoardChange()}
                >
                  {boardApplyBusy ? "Applying board…" : `Apply board (${selectedBoardId})`}
                </Button>
              )}
            </label>
            <label className="block">
              <span className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                Filter parts
              </span>
              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-muted" aria-hidden />
                <Input
                  value={partSearch}
                  onChange={(e) => setPartSearch(e.target.value)}
                  placeholder="Search parts, sensors, power…"
                  className="h-8 pl-8 text-xs"
                  aria-label="Search part library"
                />
              </div>
            </label>
          </div>

          <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {filteredAccessories.length === 0 ? (
              <li className="rounded-lg border border-dashed border-hairline p-3 text-center text-xs text-muted">
                {catalogQuery.isLoading ? "Loading hardware catalog…" : "No matching components."}
              </li>
            ) : (
              filteredAccessories.slice(0, 40).map((item) => {
                const inStock = Boolean(item.in_stock ?? item.on_hand);
                const dims = item.dims_mm?.length === 3 ? `${item.dims_mm.join("×")} mm` : "—";
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-subtle px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-primary">{item.name}</p>
                      <p className="truncate font-mono text-[10px] text-secondary">
                        {dims}
                        {typeof item.cost_usd === "number" ? ` · $${item.cost_usd.toFixed(2)}` : ""}
                        {item.category ? ` · ${item.category}` : ""}
                      </p>
                    </div>
                    <StatusBadge tone={inStock ? "success" : "neutral"}>
                      {inStock ? "On hand" : "Catalog"}
                    </StatusBadge>
                  </li>
                );
              })
            )}
          </ul>
        </Card>

        {/* Right column: Design File Importer + WebSerial 115200 Monitor */}
        <div className="space-y-4">
          <Card variant="flat" className="p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                  Full Design File Importer
                </h3>
                <p className="text-xs text-secondary">
                  Upload <span className="font-mono">.md</span>, <span className="font-mono">.txt</span>,{" "}
                  <span className="font-mono">.csv</span>, or <span className="font-mono">.json</span> to parse
                  multi-unit BOM, enclosures, and link protocols.
                </p>
              </div>
              <FileUp className="h-4 w-4 shrink-0 text-link" aria-hidden />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-primary hover:bg-subtle">
                <input
                  type="file"
                  accept=".md,.txt,.csv,.json"
                  className="sr-only"
                  disabled={importBusy}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    void handleDesignFileUpload(f);
                    e.target.value = "";
                  }}
                />
                {importBusy ? "Parsing design file…" : "Choose design file"}
              </label>
              {parsedBlueprint && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={buildBusy}
                  onClick={() => void handleBuildBlueprint()}
                >
                  {buildBusy ? "Building units…" : "Build units in engine"}
                </Button>
              )}
            </div>
            {importNotice && <p className="mt-2 text-xs text-secondary">{importNotice}</p>}
            {importError && (
              <div className="mt-2">
                <ErrorLine>{importError}</ErrorLine>
              </div>
            )}
          </Card>

          <Card variant="flat" className="p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-link" aria-hidden />
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                    WebSerial Bench Monitor (115200 baud)
                  </h3>
                  <p className="text-xs text-secondary">
                    Stream live microcontroller logs directly from Chrome USB serial.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {serialConnected ? (
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void disconnectSerial()}>
                    <Unplug className="h-3.5 w-3.5" aria-hidden />
                    Disconnect
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={!serialSupported}
                    onClick={() => void connectSerial()}
                  >
                    <Plug className="h-3.5 w-3.5" aria-hidden />
                    Connect 115200
                  </Button>
                )}
              </div>
            </div>

            {serialError && (
              <div className="mt-2">
                <ErrorLine>{serialError}</ErrorLine>
              </div>
            )}

            <div className="mt-2.5 max-h-32 overflow-y-auto rounded-lg border border-hairline bg-subtle p-2.5 font-mono text-[11px] text-primary">
              {serialLines.length === 0 ? (
                <p className="text-muted">
                  {serialSupported
                    ? "Connect a USB-C board at 115200 baud to capture live telemetry lines."
                    : "WebSerial is unavailable in this browser. Use Chrome/Edge over HTTPS or upload CSV/JSON logs in Field-Test Studio."}
                </p>
              ) : (
                serialLines.map((line, idx) => (
                  <div key={`${idx}-${line.slice(0, 12)}`} className="truncate">
                    {line}
                  </div>
                ))
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[10px] text-muted">
                Bench flash: unzip PlatformIO bundle → <span className="text-primary">pio run -t upload -t monitor</span>
              </p>
              {serialLines.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Button size="chip" variant="ghost" onClick={() => setSerialLines([])}>
                    Clear
                  </Button>
                  {onSendTelemetryToFieldTest && (
                    <Button
                      size="chip"
                      variant="outline"
                      onClick={() => onSendTelemetryToFieldTest(serialLines.join("\n"))}
                    >
                      <Send className="h-3 w-3" aria-hidden />
                      Send to Field Test
                    </Button>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
