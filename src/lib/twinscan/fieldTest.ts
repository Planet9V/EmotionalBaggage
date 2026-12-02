/**
 * Product-agnostic schema helpers for Multi-Device Link protocols, Voiceovers Cast Studio
 * cue linking, and field-test telemetry normalization.
 */
import type {
  HardwareEnvelopeV2,
  TwinscanFieldTestCheck,
  TwinscanFieldTestEvidence,
  TwinscanFieldTestResult,
} from "./client";

/** Supported inter-device radio/network transports. */
type DeviceLinkTransport =
  | "ble_adv_gatt"
  | "ble_mesh"
  | "esp_now"
  | "wifi_udp"
  | "thread_matter";

/** Single unit role participating in a multi-device link protocol. */
interface DeviceLinkRole {
  unit_id: string;
  label: string;
  role: string;
  board_id: string;
  advertises: boolean;
  scans: boolean;
  service_uuid: string;
}

/** Bitmask event flag definition inside `trigger_rules.event_bits`. */
interface DeviceLinkEventBit {
  bit: number;
  name: string;
  description: string;
  severity: string;
}

/** Byte-level payload field inside `payload_schema.fields`. */
interface DeviceLinkPayloadField {
  name: string;
  offset: number;
  size: number;
  dtype: string;
  description: string;
}

/** Single turn in a multi-device interaction script, optionally linked to a Voiceovers cue. */
interface DeviceLinkInteractionTurn {
  actor_unit_id: string;
  action: string;
  cue_id: string;
  delay_ms: number;
  transcript: string;
}

/** Multi-turn interaction choreography triggered by a link event. */
interface DeviceLinkInteractionScript {
  id: string;
  name: string;
  trigger_event: string;
  turns: DeviceLinkInteractionTurn[];
}

/** Normalized `device_link_protocol/v1` specification shared between Engine and UI. */
export interface DeviceLinkProtocol {
  schema_version: string;
  protocol_name: string;
  transport: DeviceLinkTransport;
  roles: DeviceLinkRole[];
  trigger_rules: {
    trigger_rssi_dbm: number;
    rearm_rssi_dbm: number;
    cooldown_s: number;
    event_bits: DeviceLinkEventBit[];
    sensor_thresholds: Record<string, number | string | boolean>;
  };
  payload_schema: {
    manufacturer_id: string;
    ad_type: string;
    byte_length: number;
    crc_mode: string;
    fields: DeviceLinkPayloadField[];
  };
  interaction_scripts: DeviceLinkInteractionScript[];
  notes: string;
}

/** Unified display row for evaluated field-test launch-gate evidence. */
export interface NormalizedFieldEvidenceRow {
  id: string;
  title: string;
  passed: boolean;
  measured: string;
  expected: string;
  detail: string;
}

const VALID_TRANSPORTS = new Set<DeviceLinkTransport>([
  "ble_adv_gatt",
  "ble_mesh",
  "esp_now",
  "wifi_udp",
  "thread_matter",
]);

/** Matches Shipwright's `/api/voiceovers/[cue]` cue slug contract. */
const VOICEOVER_CUE_SLUG_RE = /^[a-z]{1,20}(-[a-z]{1,20})?$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Returns a clean, generic default `device_link_protocol` template with no product-specific defaults.
 *
 * @returns Canonical default protocol object.
 */
export function defaultDeviceLinkProtocol(): DeviceLinkProtocol {
  return {
    schema_version: "device_link_protocol/v1",
    protocol_name: "Multi-Device Telemetry & Proximity Link",
    transport: "ble_adv_gatt",
    roles: [],
    trigger_rules: {
      trigger_rssi_dbm: -68,
      rearm_rssi_dbm: -82,
      cooldown_s: 30,
      event_bits: [
        { bit: 0, name: "impact", description: "High-G shock or drop event", severity: "warn" },
        { bit: 1, name: "motion_active", description: "Sustained motion or rotation", severity: "info" },
        { bit: 2, name: "proximity_match", description: "Peer entered RSSI trigger zone", severity: "info" },
        { bit: 3, name: "orientation_alert", description: "Tilt or inversion threshold exceeded", severity: "warn" },
        { bit: 4, name: "low_battery", description: "Supply rail below safe voltage floor", severity: "critical" },
      ],
      sensor_thresholds: {},
    },
    payload_schema: {
      manufacturer_id: "0xFFFF",
      ad_type: "0xFF",
      byte_length: 10,
      crc_mode: "crc8",
      fields: [
        { name: "manufacturer_id", offset: 0, size: 2, dtype: "uint16_le", description: "Protocol / manufacturer ID" },
        { name: "protocol_ver", offset: 2, size: 1, dtype: "uint8", description: "Frame format version" },
        { name: "unit_flags", offset: 3, size: 1, dtype: "uint8", description: "Role and state flags" },
        { name: "event_mask", offset: 4, size: 2, dtype: "uint16_le", description: "Active event_bits bitmask" },
        { name: "battery_mv", offset: 6, size: 2, dtype: "uint16_le", description: "Battery millivolts" },
        { name: "seq_num", offset: 8, size: 1, dtype: "uint8", description: "Rolling sequence counter" },
        { name: "crc8", offset: 9, size: 1, dtype: "uint8", description: "CRC-8 frame integrity byte" },
      ],
    },
    interaction_scripts: [],
    notes: "",
  };
}

/**
 * Sanitizes an untrusted `device_link_protocol` dictionary into a strongly typed structure.
 *
 * @param raw - Raw protocol object from a project or `hardware.envelope/v2` unit.
 * @returns Normalized `DeviceLinkProtocol`.
 */
export function normalizeDeviceLinkProtocol(raw: unknown): DeviceLinkProtocol {
  const base = defaultDeviceLinkProtocol();
  const obj = asRecord(raw);
  if (!obj) return base;

  const rawTransport = typeof obj.transport === "string" ? obj.transport.trim().toLowerCase() : "";
  const transport: DeviceLinkTransport = VALID_TRANSPORTS.has(rawTransport as DeviceLinkTransport)
    ? (rawTransport as DeviceLinkTransport)
    : base.transport;

  const roles: DeviceLinkRole[] = Array.isArray(obj.roles)
    ? obj.roles
        .map((entry, idx) => {
          const r = asRecord(entry);
          if (!r) return null;
          const unitId = typeof r.unit_id === "string" && r.unit_id.trim() ? r.unit_id.trim() : `unit_${idx + 1}`;
          return {
            unit_id: unitId,
            label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : unitId,
            role: typeof r.role === "string" && r.role.trim() ? r.role.trim() : idx === 0 ? "central" : "peripheral",
            board_id: typeof r.board_id === "string" ? r.board_id.trim() : "",
            advertises: Boolean(r.advertises),
            scans: Boolean(r.scans),
            service_uuid: typeof r.service_uuid === "string" ? r.service_uuid.trim() : "",
          };
        })
        .filter((x): x is DeviceLinkRole => x !== null)
    : [];

  const rawRules = asRecord(obj.trigger_rules);
  const eventBits: DeviceLinkEventBit[] = Array.isArray(rawRules?.event_bits)
    ? rawRules.event_bits
        .map((entry, idx) => {
          const b = asRecord(entry);
          if (!b) return null;
          return {
            bit: toFiniteNumber(b.bit, idx),
            name: typeof b.name === "string" && b.name.trim() ? b.name.trim() : `bit_${idx}`,
            description: typeof b.description === "string" ? b.description.trim() : "",
            severity: typeof b.severity === "string" && b.severity.trim() ? b.severity.trim() : "info",
          };
        })
        .filter((x): x is DeviceLinkEventBit => x !== null)
    : base.trigger_rules.event_bits;

  const rawThresholds = asRecord(rawRules?.sensor_thresholds);
  const sensorThresholds: Record<string, number | string | boolean> = {};
  if (rawThresholds) {
    for (const [k, v] of Object.entries(rawThresholds)) {
      if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") {
        sensorThresholds[k] = v;
      }
    }
  }

  const rawPayload = asRecord(obj.payload_schema);
  const fields: DeviceLinkPayloadField[] = Array.isArray(rawPayload?.fields)
    ? rawPayload.fields
        .map((entry, idx) => {
          const f = asRecord(entry);
          if (!f) return null;
          return {
            name: typeof f.name === "string" && f.name.trim() ? f.name.trim() : `field_${idx}`,
            offset: toFiniteNumber(f.offset, idx),
            size: toFiniteNumber(f.size, 1),
            dtype: typeof f.dtype === "string" && f.dtype.trim() ? f.dtype.trim() : "uint8",
            description: typeof f.description === "string" ? f.description.trim() : "",
          };
        })
        .filter((x): x is DeviceLinkPayloadField => x !== null)
    : base.payload_schema.fields;

  const scripts: DeviceLinkInteractionScript[] = Array.isArray(obj.interaction_scripts)
    ? obj.interaction_scripts
        .map((entry, idx) => {
          const s = asRecord(entry);
          if (!s) return null;
          const turns: DeviceLinkInteractionTurn[] = Array.isArray(s.turns)
            ? s.turns
                .map((turnRaw) => {
                  const t = asRecord(turnRaw);
                  if (!t) return null;
                  return {
                    actor_unit_id: typeof t.actor_unit_id === "string" ? t.actor_unit_id.trim() : "",
                    action: typeof t.action === "string" ? t.action.trim() : "event",
                    cue_id: typeof t.cue_id === "string" ? t.cue_id.trim() : "",
                    delay_ms: toFiniteNumber(t.delay_ms, 0),
                    transcript: typeof t.transcript === "string" ? t.transcript.trim() : "",
                  };
                })
                .filter((x): x is DeviceLinkInteractionTurn => x !== null)
            : [];
          return {
            id: typeof s.id === "string" && s.id.trim() ? s.id.trim() : `script_${idx + 1}`,
            name: typeof s.name === "string" && s.name.trim() ? s.name.trim() : `Interaction ${idx + 1}`,
            trigger_event: typeof s.trigger_event === "string" && s.trigger_event.trim() ? s.trigger_event.trim() : "proximity_match",
            turns,
          };
        })
        .filter((x): x is DeviceLinkInteractionScript => x !== null)
    : [];

  return {
    schema_version: typeof obj.schema_version === "string" && obj.schema_version.trim() ? obj.schema_version.trim() : base.schema_version,
    protocol_name: typeof obj.protocol_name === "string" && obj.protocol_name.trim() ? obj.protocol_name.trim() : base.protocol_name,
    transport,
    roles,
    trigger_rules: {
      trigger_rssi_dbm: toFiniteNumber(rawRules?.trigger_rssi_dbm, base.trigger_rules.trigger_rssi_dbm),
      rearm_rssi_dbm: toFiniteNumber(rawRules?.rearm_rssi_dbm, base.trigger_rules.rearm_rssi_dbm),
      cooldown_s: toFiniteNumber(rawRules?.cooldown_s, base.trigger_rules.cooldown_s),
      event_bits: eventBits.length ? eventBits : base.trigger_rules.event_bits,
      sensor_thresholds: sensorThresholds,
    },
    payload_schema: {
      manufacturer_id: typeof rawPayload?.manufacturer_id === "string" && rawPayload.manufacturer_id.trim() ? rawPayload.manufacturer_id.trim() : base.payload_schema.manufacturer_id,
      ad_type: typeof rawPayload?.ad_type === "string" && rawPayload.ad_type.trim() ? rawPayload.ad_type.trim() : base.payload_schema.ad_type,
      byte_length: toFiniteNumber(rawPayload?.byte_length, base.payload_schema.byte_length),
      crc_mode: typeof rawPayload?.crc_mode === "string" && rawPayload.crc_mode.trim() ? rawPayload.crc_mode.trim() : base.payload_schema.crc_mode,
      fields: fields.length ? fields : base.payload_schema.fields,
    },
    interaction_scripts: scripts,
    notes: typeof obj.notes === "string" ? obj.notes.trim() : "",
  };
}

/**
 * Extracts `device_link_protocol` from an active `hardware.envelope/v2` payload or raw project object.
 *
 * If units exist without an explicit `roles` array, synthesizes roles directly from the
 * envelope's unit list so any multi-unit hardware family works out of the box.
 *
 * @param envelope - Active `hardware.envelope/v2` payload (if loaded).
 * @param activeProject - Optional raw project record from `/api/microbit/projects`.
 * @returns Normalized protocol plus `hasExplicitProtocol` flag.
 */
export function extractDeviceLinkProtocol(
  envelope: HardwareEnvelopeV2 | null,
  activeProject?: Record<string, unknown> | null
): { protocol: DeviceLinkProtocol; hasExplicitProtocol: boolean } {
  const projectFamily = asRecord(activeProject?.product_family);
  let rawProto: unknown = projectFamily?.device_link_protocol;

  if (!rawProto && envelope?.units?.length) {
    for (const unit of envelope.units) {
      const pf = asRecord(unit.product_family);
      if (pf?.device_link_protocol) {
        rawProto = pf.device_link_protocol;
        break;
      }
    }
  }

  const hasExplicitProtocol = Boolean(asRecord(rawProto));
  const protocol = normalizeDeviceLinkProtocol(rawProto);

  if (protocol.roles.length === 0 && envelope?.units?.length) {
    protocol.roles = envelope.units.map((u, idx) => ({
      unit_id: u.unit_id || u.project_id,
      label: u.name || u.unit_id,
      role: idx === 0 ? "central" : "peripheral",
      board_id: u.board_id,
      advertises: idx > 0,
      scans: idx === 0,
      service_uuid: "",
    }));
  }

  return { protocol, hasExplicitProtocol };
}

/**
 * Resolves a Voiceovers Cast Studio cue identifier to Shipwright's `/api/voiceovers/<cue>` URL.
 *
 * Normalizes underscores to hyphens and strips an optional `cue_` prefix so structured
 * firmware/protocol cue IDs can map cleanly to published voice-over slugs when they match
 * Shipwright's strict cue slug pattern.
 *
 * @param cueId - Interaction turn `cue_id`.
 * @returns Same-origin `/api/voiceovers/<slug>` URL and normalized slug, or `null` if invalid.
 */
export function resolveVoiceoverCueUrl(cueId: string): { slug: string; url: string } | null {
  const cleaned = cueId
    .trim()
    .toLowerCase()
    .replace(/^cue[_-]/, "")
    .replace(/_/g, "-");
  if (!cleaned) return null;
  if (VOICEOVER_CUE_SLUG_RE.test(cleaned)) {
    return { slug: cleaned, url: `/api/voiceovers/${encodeURIComponent(cleaned)}` };
  }
  return null;
}

/**
 * Infers the telemetry parser format from an uploaded filename or text snippet.
 *
 * @param filename - Optional uploaded file name.
 * @param rawText - Raw telemetry text content.
 * @returns Recommended format token for `POST /api/integrations/twinscan/field-tests`.
 */
export function detectTelemetryFormat(
  filename: string | null | undefined,
  rawText: string
): "auto" | "csv" | "json" | "jsonl" | "kv" {
  const lower = (filename ?? "").trim().toLowerCase();
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) return "jsonl";
  if (lower.endsWith(".json")) return "json";

  const trimmed = rawText.trim();
  if (!trimmed) return "auto";
  if (trimmed.startsWith("[")) return "json";
  const firstLine = trimmed.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (firstLine.startsWith("{") && trimmed.includes("\n")) return "jsonl";
  if (firstLine.startsWith("{")) return "json";
  if (firstLine.includes(",") && !firstLine.includes("=")) return "csv";
  if (firstLine.includes("=")) return "kv";
  return "auto";
}

/** Normalized `STORE.tests` (`prototype/tests`) item payload written from a field-test evaluation. */
export interface FieldTestAcceptanceItemSpec {
  section: "prototype/tests";
  title: string;
  body: string;
  status: "pass" | "fail";
  data: {
    key: string;
    pass: string;
    source: "twinscan_field_test";
    twinscan_project_id: string;
    passed: boolean;
    event_count: number;
    run_label: string | null;
    evaluated_at: string;
    metrics: Record<string, unknown>;
  };
}

function slugifyFieldTestKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = (cleaned || "unit").slice(0, 37).replace(/-+$/g, "");
  return `ft-${suffix || "unit"}`;
}

/**
 * Formats a Hardware Engine field-test evaluation result into a Shipwright Stage 4
 * `STORE.tests` (`prototype/tests`) acceptance-test item so Builds & Stage 4-7 gates
 * stay traceable to persisted hardware telemetry evidence.
 *
 * @param params - TwinScan project ID, evaluation result, and optional run label / timestamp.
 * @returns Canonical acceptance-test row payload with `"pass"` / `"fail"` status and `ft-*` key.
 */
export function buildFieldTestAcceptanceItem(params: {
  twinscanProjectId: string;
  result: Pick<TwinscanFieldTestResult, "passed" | "summary" | "event_count" | "metrics" | "checks" | "evidence_items">;
  runLabel?: string;
  evaluatedAtIso?: string;
}): FieldTestAcceptanceItemSpec {
  const key = slugifyFieldTestKey(params.twinscanProjectId);
  const label = params.runLabel?.trim() || params.twinscanProjectId.trim();
  const status: "pass" | "fail" = params.result.passed ? "pass" : "fail";
  const checks = normalizeFieldTestEvidence(params.result as TwinscanFieldTestResult);
  const checkLines = checks.slice(0, 6).map(
    (c) => `- ${c.passed ? "PASS" : "FAIL"} ${c.title}: ${c.measured} (expected ${c.expected})`
  );
  const body = [
    `${params.result.summary} (${params.result.event_count} events parsed)`,
    ...checkLines,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1800);

  return {
    section: "prototype/tests",
    title: `Field test: ${label}`.slice(0, 180),
    body,
    status,
    data: {
      key,
      pass: "Zero brownouts, RSSI hysteresis verified, and valid CRC telemetry frames",
      source: "twinscan_field_test",
      twinscan_project_id: params.twinscanProjectId.trim(),
      passed: Boolean(params.result.passed),
      event_count: Number(params.result.event_count ?? 0),
      run_label: params.runLabel?.trim() || null,
      evaluated_at: params.evaluatedAtIso ?? new Date().toISOString(),
      metrics: params.result.metrics ?? {},
    },
  };
}

/**
 * Normalizes field-test checks and evidence items from any Hardware Engine response shape
 * into consistent UI rows.
 *
 * @param result - Field-test evaluation response from `/api/integrations/twinscan/field-tests`.
 * @returns Normalized array of evidence rows.
 */
export function normalizeFieldTestEvidence(result: TwinscanFieldTestResult): NormalizedFieldEvidenceRow[] {
  const checksById = new Map<string, TwinscanFieldTestCheck>();
  for (const c of result.checks ?? []) {
    if (c.id) checksById.set(c.id, c);
  }

  if (result.evidence_items.length > 0) {
    return result.evidence_items.map((item: TwinscanFieldTestEvidence, idx: number) => {
      const id = item.check_id ?? item.check ?? `check_${idx + 1}`;
      const matched = checksById.get(id);
      const passed =
        typeof item.passed === "boolean"
          ? item.passed
          : item.status !== undefined
            ? item.status === "pass"
            : Boolean(matched?.passed);
      const measuredVal = item.metric ?? item.measured ?? matched?.actual;
      const expectedVal = item.expected ?? matched?.expected;
      return {
        id,
        title: item.title ?? matched?.name ?? item.check ?? `Check ${idx + 1}`,
        passed,
        measured: measuredVal !== undefined && measuredVal !== null ? String(measuredVal) : "—",
        expected: expectedVal !== undefined && expectedVal !== null ? String(expectedVal) : "—",
        detail: item.detail ?? matched?.detail ?? "",
      };
    });
  }

  return (result.checks ?? []).map((c) => ({
    id: c.id,
    title: c.name,
    passed: Boolean(c.passed),
    measured: c.actual !== undefined && c.actual !== null ? String(c.actual) : "—",
    expected: c.expected !== undefined && c.expected !== null ? String(c.expected) : "—",
    detail: c.detail ?? "",
  }));
}

/**
 * Normalizes a catalog collection returned by TwinScan Studio (`/api/microbit/catalog`)
 * whether the backend returns an array or an ID-keyed object dictionary (as `boards` does).
 *
 * @param raw - Array or record of catalog items, or undefined/null.
 * @returns Normalized array of items with guaranteed `id` string fields.
 */
export function normalizeCatalogList<T extends { id?: string }>(
  raw: T[] | Record<string, T> | null | undefined
): Array<T & { id: string }> {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is T => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({ ...item, id: String(item.id || idx) }));
  }
  if (typeof raw === "object") {
    return Object.entries(raw)
      .filter(([, item]) => Boolean(item && typeof item === "object"))
      .map(([key, item]) => ({ ...item, id: String(item.id || key) }));
  }
  return [];
}
