"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  FileUp,
  Plug,
  Radio,
  ShieldCheck,
  Unplug,
  Volume2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ErrorLine } from "@/components/ui/states";
import { api } from "@/lib/client";
import { STORE } from "@/lib/domain/schemas";
import { keys } from "@/lib/queries";
import type { HardwareEnvelopeV2, TwinscanFieldTestResult } from "@/lib/twinscan/client";
import {
  detectTelemetryFormat,
  extractDeviceLinkProtocol,
  normalizeFieldTestEvidence,
  resolveVoiceoverCueUrl,
} from "@/lib/twinscan/fieldTest";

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

interface DeviceLinkFieldTestPanelProps {
  /** Active Shipwright concept ID (used to log field-test evidence into events & audit_log). */
  shipwrightProjectId: string;
  /** Active Hardware Engine project ID (e.g. `mb_c54f4053`). */
  twinscanProjectId: string;
  /** Loaded `hardware.envelope/v2` payload containing `device_link_protocol`. */
  envelope: HardwareEnvelopeV2 | null;
  /** Optional raw project object if loaded directly from `/api/microbit/projects`. */
  activeProject?: Record<string, unknown> | null;
  /** Optional prefilled telemetry lines forwarded from WebSerial monitor. */
  incomingTelemetry?: string;
}

const TRANSPORT_LABEL: Record<string, string> = {
  ble_adv_gatt: "BLE Advertising / GATT",
  ble_mesh: "BLE Mesh",
  esp_now: "ESP-NOW",
  wifi_udp: "Wi-Fi UDP",
  thread_matter: "Thread / Matter",
};

/**
 * Generalized, schema-driven Multi-Device Link & Field-Test Studio for ANY multi-unit product.
 *
 * Reads `device_link_protocol` from the active project/envelope, links interaction script turns
 * to Shipwright's Voiceovers Cast Studio audio cues (`/api/voiceovers/<cue>`), captures live
 * WebSerial telemetry or CSV/JSON logs, and submits them to `/api/integrations/twinscan/field-tests`
 * for persisted pass/fail launch-gate evidence.
 */
export function DeviceLinkFieldTestPanel({
  shipwrightProjectId,
  twinscanProjectId,
  envelope,
  activeProject,
  incomingTelemetry,
}: DeviceLinkFieldTestPanelProps) {
  const qc = useQueryClient();
  const { protocol, hasExplicitProtocol } = useMemo(
    () => extractDeviceLinkProtocol(envelope, activeProject),
    [envelope, activeProject]
  );

  const [runLabel, setRunLabel] = useState("");
  const [fmt, setFmt] = useState<"auto" | "jsonl" | "csv" | "json" | "kv">(() =>
    incomingTelemetry ? detectTelemetryFormat(null, incomingTelemetry) : "auto"
  );
  const [rawTelemetry, setRawTelemetry] = useState(() => incomingTelemetry?.trim() ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState<TwinscanFieldTestResult | null>(null);

  // Voiceover cue preview state
  const [playingCueUrl, setPlayingCueUrl] = useState<string | null>(null);

  // Direct WebSerial telemetry capture
  const serialSupported = useSyncExternalStore(
    () => () => undefined,
    () => typeof navigator !== "undefined" && Boolean((navigator as NavigatorWithSerial).serial),
    () => false
  );
  const [serialActive, setSerialActive] = useState(false);
  const [serialError, setSerialError] = useState("");
  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);

  const stopSerial = useCallback(async () => {
    try {
      if (readerRef.current) {
        await readerRef.current.cancel().catch(() => undefined);
        readerRef.current.releaseLock();
        readerRef.current = null;
      }
      if (portRef.current) {
        await portRef.current.close().catch(() => undefined);
        portRef.current = null;
      }
    } finally {
      setSerialActive(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      void stopSerial();
    };
  }, [stopSerial]);

  const startSerialCapture = async () => {
    setSerialError("");
    const serialApi = (navigator as NavigatorWithSerial).serial;
    if (!serialApi) {
      setSerialError("WebSerial requires Chrome or Edge over HTTPS / localhost.");
      return;
    }
    try {
      const port = await serialApi.requestPort();
      await port.open({ baudRate: 115200 });
      portRef.current = port;
      setSerialActive(true);
      const readable = port.readable;
      if (!readable) return;
      const reader = readable.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        const fresh = lines.map((l) => l.trim()).filter(Boolean);
        if (fresh.length) {
          setRawTelemetry((prev) => `${prev ? `${prev}\n` : ""}${fresh.join("\n")}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/No port selected/i.test(msg)) {
        setSerialError(`WebSerial capture error: ${msg}`);
      }
      await stopSerial();
    }
  };

  const handleLogFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setRawTelemetry(text);
      setFmt(detectTelemetryFormat(file.name, text));
      if (!runLabel) {
        setRunLabel(file.name.replace(/\.[^.]+$/, ""));
      }
      setSubmitError("");
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not read telemetry file.");
    }
  };

  const handleEvaluate = async () => {
    setSubmitError("");
    if (!twinscanProjectId.trim()) {
      setSubmitError("Link or select a Hardware Engine project before evaluating telemetry.");
      return;
    }
    if (!rawTelemetry.trim()) {
      setSubmitError("Capture WebSerial telemetry or upload a CSV/JSON log before submitting.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<TwinscanFieldTestResult>("/api/integrations/twinscan/field-tests", {
        method: "POST",
        body: JSON.stringify({
          project_id: twinscanProjectId.trim(),
          raw_text: rawTelemetry,
          fmt,
          shipwright_project_id: shipwrightProjectId,
          run_label: runLabel.trim() || undefined,
        }),
      });
      setResult(res);
      await qc.invalidateQueries({ queryKey: keys.events(shipwrightProjectId) });
      await qc.invalidateQueries({ queryKey: keys.items(shipwrightProjectId, STORE.tests) });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Field-test evaluation request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const evidenceRows = useMemo(() => (result ? normalizeFieldTestEvidence(result) : []), [result]);
  const thresholdEntries = Object.entries(protocol.trigger_rules.sensor_thresholds);

  return (
    <div className="space-y-4">
      {/* Protocol Schema Summary */}
      <Card variant="flat" className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-hairline bg-subtle text-link">
              <Radio className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-primary">{protocol.protocol_name}</h3>
                <StatusBadge tone="neutral">
                  {TRANSPORT_LABEL[protocol.transport] ?? protocol.transport}
                </StatusBadge>
                <StatusBadge tone={hasExplicitProtocol ? "success" : "warning"}>
                  {hasExplicitProtocol ? "Protocol schema linked" : "Default schema"}
                </StatusBadge>
              </div>
              <p className="mt-0.5 text-xs text-secondary">
                Trigger ≥ <span className="font-mono text-primary">{protocol.trigger_rules.trigger_rssi_dbm} dBm</span>{" "}
                · Rearm ≤ <span className="font-mono text-primary">{protocol.trigger_rules.rearm_rssi_dbm} dBm</span>{" "}
                · Cooldown <span className="font-mono text-primary">{protocol.trigger_rules.cooldown_s} s</span> · Frame{" "}
                <span className="font-mono text-primary">
                  {protocol.payload_schema.ad_type} / {protocol.payload_schema.manufacturer_id} (
                  {protocol.payload_schema.byte_length} B, {protocol.payload_schema.crc_mode})
                </span>
              </p>
            </div>
          </div>
          {thresholdEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {thresholdEntries.map(([k, v]) => (
                <span
                  key={k}
                  className="rounded border border-hairline bg-subtle px-2 py-0.5 font-mono text-[10px] text-secondary"
                >
                  {k}: <strong className="text-primary">{String(v)}</strong>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          {/* Device Roles */}
          <div className="rounded-lg border border-hairline bg-subtle p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              Device roles ({protocol.roles.length})
            </p>
            {protocol.roles.length === 0 ? (
              <p className="mt-2 text-xs text-secondary">
                No multi-unit roles defined yet. Link a multi-unit envelope to populate roles automatically.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {protocol.roles.map((r) => (
                  <li key={r.unit_id} className="rounded border border-hairline bg-surface px-2 py-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-primary">{r.label}</span>
                      <span className="font-mono text-[10px] uppercase text-link">{r.role}</span>
                    </div>
                    <p className="font-mono text-[10px] text-secondary">
                      {r.board_id || "generic MCU"}
                      {r.scans ? " · scan" : ""}
                      {r.advertises ? " · adv" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Payload Frame Fields */}
          <div className="rounded-lg border border-hairline bg-subtle p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              Payload frame ({protocol.payload_schema.byte_length} bytes)
            </p>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1 font-mono text-[11px]">
              {protocol.payload_schema.fields.map((field) => (
                <li key={`${field.offset}-${field.name}`} className="flex items-center justify-between gap-2">
                  <span className="truncate text-primary">
                    [{field.offset}..{field.offset + field.size - 1}] {field.name}
                  </span>
                  <span className="shrink-0 text-muted">{field.dtype}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Event Bits & Interaction Scripts (Voiceovers Cast Studio Links) */}
          <div className="rounded-lg border border-hairline bg-subtle p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              Event bits &amp; audio cues
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {protocol.trigger_rules.event_bits.map((b) => (
                <span
                  key={b.bit}
                  className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary"
                  title={b.description}
                >
                  b{b.bit}:{b.name}
                </span>
              ))}
            </div>
            {protocol.interaction_scripts.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-hairline pt-2">
                {protocol.interaction_scripts.map((script) => (
                  <div key={script.id} className="space-y-1">
                    <p className="text-xs font-medium text-primary">
                      {script.name}{" "}
                      <span className="font-mono text-[10px] text-muted">({script.trigger_event})</span>
                    </p>
                    <ul className="space-y-1">
                      {script.turns.map((turn, idx) => {
                        const voiceover = turn.cue_id ? resolveVoiceoverCueUrl(turn.cue_id) : null;
                        return (
                          <li
                            key={`${script.id}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-hairline bg-surface px-2 py-1 text-[11px]"
                          >
                            <span className="min-w-0 truncate text-secondary">
                              <strong className="font-mono text-primary">{turn.actor_unit_id || `unit_${idx + 1}`}</strong>{" "}
                              +{turn.delay_ms}ms · {turn.action}
                              {turn.cue_id ? ` (${turn.cue_id})` : ""}
                            </span>
                            {voiceover && (
                              <Button
                                size="chip"
                                variant="ghost"
                                onClick={() =>
                                  setPlayingCueUrl((cur) => (cur === voiceover.url ? null : voiceover.url))
                                }
                              >
                                <Volume2 className="h-3 w-3" aria-hidden />
                                {voiceover.slug}
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
                {playingCueUrl && (
                  <audio
                    key={playingCueUrl}
                    controls
                    autoPlay
                    src={playingCueUrl}
                    className="mt-1 h-8 w-full"
                    aria-label="Voiceovers Cast Studio cue playback"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Telemetry Capture & Launch-Gate Verification */}
      <Card variant="flat" className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-primary">Field-Test Telemetry &amp; Launch-Gate Evidence</h3>
            <p className="text-xs text-secondary">
              Capture live 115200-baud WebSerial frames or upload CSV/JSON logs to verify RSSI hysteresis, battery rail
              margin, and packet CRC integrity.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {serialActive ? (
              <Button size="sm" variant="outline" onClick={() => void stopSerial()}>
                <Unplug className="h-3.5 w-3.5" aria-hidden />
                Stop capture
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={!serialSupported}
                onClick={() => void startSerialCapture()}
              >
                <Plug className="h-3.5 w-3.5" aria-hidden />
                Capture WebSerial
              </Button>
            )}
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-xs font-medium text-primary hover:bg-subtle">
              <FileUp className="h-3.5 w-3.5" aria-hidden />
              <input
                type="file"
                accept=".csv,.json,.jsonl,.ndjson,.txt,.log"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  void handleLogFileUpload(f);
                  e.target.value = "";
                }}
              />
              Upload CSV / JSON log
            </label>
          </div>
        </div>

        {serialError && (
          <div className="mt-2">
            <ErrorLine>{serialError}</ErrorLine>
          </div>
        )}

        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px]">
          <Input
            value={runLabel}
            onChange={(e) => setRunLabel(e.target.value)}
            placeholder="Run label (e.g. EVT bench soak #1)"
            className="h-8 text-xs"
            aria-label="Field test run label"
          />
          <NativeSelect
            aria-label="Telemetry log format"
            value={fmt}
            onChange={(e) => setFmt(e.target.value as typeof fmt)}
            className="h-8 text-xs"
          >
            <option value="auto">Format: Auto</option>
            <option value="jsonl">JSON Lines</option>
            <option value="csv">CSV</option>
            <option value="json">JSON array</option>
            <option value="kv">Key=Value serial</option>
          </NativeSelect>
        </div>

        <Textarea
          value={rawTelemetry}
          onChange={(e) => setRawTelemetry(e.target.value)}
          rows={5}
          placeholder='Paste or capture telemetry lines (e.g. {"ts_ms":1000,"rssi_dbm":-64,"vbat_v":3.85,"event_mask":4,"crc_ok":true})'
          className="mt-2 font-mono text-xs"
          aria-label="Field-test telemetry log"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-muted">
            Target project: <strong className="text-primary">{twinscanProjectId || "unlinked"}</strong> · Evidence logs
            to Shipwright activity &amp; audit trail
          </span>
          <Button size="sm" onClick={() => void handleEvaluate()} disabled={submitting || !rawTelemetry.trim()}>
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            {submitting ? "Evaluating telemetry…" : "Run Launch-Gate Evaluation"}
          </Button>
        </div>

        {submitError && (
          <div className="mt-2">
            <ErrorLine>{submitError}</ErrorLine>
          </div>
        )}

        {result && (
          <div className="mt-4 space-y-3 border-t border-hairline pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {result.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                ) : (
                  <XCircle className="h-4 w-4 text-danger" aria-hidden />
                )}
                <StatusBadge tone={result.passed ? "success" : "danger"}>
                  {result.passed ? "LAUNCH GATE PASS" : "LAUNCH GATE FAIL"}
                </StatusBadge>
                {result.shipwright_test_key && (
                  <StatusBadge tone="neutral">Gate test: {result.shipwright_test_key}</StatusBadge>
                )}
                <span className="text-xs font-medium text-primary">{result.summary}</span>
              </div>
              <span className="font-mono text-xs text-secondary">{result.event_count} events parsed</span>
            </div>

            {evidenceRows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-hairline">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Check</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Measured</TableHead>
                      <TableHead>Expected</TableHead>
                      <TableHead>Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {evidenceRows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="font-medium text-primary">{row.title}</TableCell>
                        <TableCell>
                          <StatusBadge tone={row.passed ? "success" : "danger"}>
                            {row.passed ? "Pass" : "Fail"}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{row.measured}</TableCell>
                        <TableCell className="font-mono text-xs text-secondary">{row.expected}</TableCell>
                        <TableCell className="text-xs text-secondary">{row.detail}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
