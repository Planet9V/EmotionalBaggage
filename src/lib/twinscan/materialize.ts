import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { emitAssemblyReadyIfEligible } from "@/lib/assembly/server";
import { auditIn, logEventIn, tx } from "@/lib/db";
import type { Geometry, NetClass } from "@/lib/domain/schemas";
import { inferNetClass } from "@/lib/domain/wire";
import { authoredEnclosure, authoredOf, type AuthoredEnclosure } from "@/lib/enclosure/authored";
import { fileSlug } from "@/lib/format";
import { libraryEntryById } from "@/lib/parts/library";
import { SOURCES_STORE } from "@/lib/story/parts";
import { PRO_DUO_SUPPLIER_MAP } from "@/lib/story/proDuoContent";
import { proxyTwinscanRequest, type HardwareEnvelopeV2 } from "./client";
import {
  setConceptHardwareLink,
  type HardwareConceptLink,
  type HardwareMaterializedSummary,
} from "./link";
import type {
  BoardProfile,
  MicrobitAccessorySpec,
  MicrobitCatalog,
  MicrobitProject,
} from "@/lib/hardware-studio/api";
import { normalizeBoardsMap, normalizeCatalogList } from "@/lib/hardware-studio/api";

/** File record persisted in Shipwright Postgres `files` table for materialized CAD meshes. */
export interface StoredMaterializedFile {
  id: number;
  name: string;
  kind: "stl" | "3mf";
  mime: string;
  size: number;
  sha256: string;
}

/** Row shape inserted into Shipwright Postgres `items`. */
export interface MaterializedItemRow {
  section: "design/bom" | "design/wiring" | "design/enclosure";
  title: string;
  body: string;
  status: string;
  data: Record<string, unknown>;
}

export interface MaterializeResult {
  ok: boolean;
  shipwrightProjectId: string;
  twinscanProjectId: string;
  link: HardwareConceptLink;
  summary: HardwareMaterializedSummary & { revisionSeq: number };
}

/**
 * Error thrown when attempting to overwrite a populated Shipwright design with an
 * empty Hardware Studio stub (`0` attachments, `0` wires) unless explicitly permitted.
 */
export class EmptyOverwriteError extends Error {
  readonly status = 409;

  constructor(message: string) {
    super(message);
    this.name = "EmptyOverwriteError";
  }
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function positiveOr(n: unknown, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? round2(n) : fallback;
}

function optionalPositive(n: unknown): number | undefined {
  const parsed = typeof n === "number" ? n : typeof n === "string" && n.trim() !== "" ? Number(n) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? round2(parsed) : undefined;
}

function inferShipwrightLibraryId(...hints: Array<string | null | undefined>): string | undefined {
  const hay = hints.filter(Boolean).join(" ").toLowerCase();
  if (!hay) return undefined;
  let candidate: string | undefined;
  if (hay.includes("xiao_esp32s3") || hay.includes("xiao esp32s3") || hay.includes("xiao-esp32s3")) {
    candidate = "xiao-esp32s3-ext-3v3";
  } else if (hay.includes("max98357")) {
    candidate = "max98357a-breakout";
  } else if (hay.includes("mpu6050") || hay.includes("gy-521")) {
    candidate = "gy-521-mpu6050";
  } else if (hay.includes("dfplayer")) {
    candidate = "dfplayer-mini";
  } else if (hay.includes("ssd1306")) {
    candidate = "ssd1306-oled-i2c";
  } else if (hay.includes("speaker")) {
    candidate = "speaker-small";
  } else if (
    hay.includes("lipo") ||
    hay.includes("li-po") ||
    hay.includes("cr2032") ||
    hay.includes("battery") ||
    hay.includes("18650")
  ) {
    candidate = "battery-holder-18650";
  } else if (hay.includes("resistor") || /\b10k\b/.test(hay)) {
    candidate = "resistor-axial";
  } else if (hay.includes("jst-ph") || hay.includes("jst_ph")) {
    candidate = "jst-ph-2";
  }
  return candidate && libraryEntryById(candidate) ? candidate : undefined;
}

function inferConnectionKind(...hints: Array<string | null | undefined>): string {
  const hay = hints.filter(Boolean).join(" ").toLowerCase();
  if (hay.includes("jst-ph") || hay.includes("jst_ph") || hay.includes("jst ph") || hay.includes("lipo")) {
    return "jst-ph";
  }
  if (hay.includes("jst-xh") || hay.includes("jst_xh") || hay.includes("jst xh")) {
    return "jst-xh";
  }
  if (hay.includes("dupont")) return "dupont";
  if (hay.includes("molex")) return "molex-kk";
  if (hay.includes("screw terminal")) return "screw";
  return "solder";
}

function normalizeWireColour(rawColor: string | undefined, netClass: NetClass): string {
  const raw = (rawColor || "").trim().toLowerCase();
  const named = ["red", "black", "yellow", "green", "blue", "white", "orange", "purple", "brown", "grey"];
  if (named.includes(raw)) return raw;
  if (raw === "gray") return "grey";

  const hex = raw.replace(/^#/, "");
  if (/^[0-9a-f]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if (r < 45 && g < 45 && b < 45) return "black";
    if (r > 220 && g > 220 && b > 220) return "white";
    if (Math.abs(r - g) < 22 && Math.abs(g - b) < 22) return r < 100 ? "black" : "grey";
    if (r > 180 && g < 95 && b < 95) return "red";
    if (r > 200 && g >= 95 && g <= 175 && b < 80) return "orange";
    if (r > 200 && g > 175 && b < 100) return "yellow";
    if (g >= r && g >= b) return "green";
    if (b >= r && b >= g) return r > 125 ? "purple" : "blue";
    if (r > 100 && g > 55 && b < 60) return "brown";
  }

  if (netClass === "ground") return "black";
  if (netClass === "power") return "red";
  if (netClass === "audio") return "white";
  return "blue";
}

/**
 * Converts TwinScan Z-up dimensions and coordinates into Shipwright `ModelCanvas` Y-up geometry.
 *
 * TwinScan uses `dimsMm = [widthX, lengthY, heightZ]` and `posMm = [x, y_depth, z_height]`;
 * Shipwright `ModelCanvas` uses Y-up origin on the enclosure floor (`size = [x, y_height, z_depth]`,
 * `pos = [x, z_height + y_height/2, -y_depth]`).
 *
 * @param dimsMm - TwinScan box dimensions `[width, length, height]` in mm.
 * @param posMm - Optional TwinScan center position `[x, y, z]` in mm.
 * @param rotationDeg - Optional Euler rotation `[rx, ry, rz]` in degrees.
 * @returns Valid Shipwright `Geometry` object.
 */
export function twinscanToShipwrightGeometry(
  dimsMm: readonly [number, number, number] | number[] | undefined,
  posMm?: readonly [number, number, number] | number[],
  rotationDeg?: readonly [number, number, number] | number[]
): Geometry {
  const w = positiveOr(dimsMm?.[0], 20);
  const l = positiveOr(dimsMm?.[1], 18);
  const h = positiveOr(dimsMm?.[2], 6);

  const px = typeof posMm?.[0] === "number" && Number.isFinite(posMm[0]) ? round2(posMm[0]) : 0;
  const pyDepth = typeof posMm?.[1] === "number" && Number.isFinite(posMm[1]) ? round2(posMm[1]) : 0;
  const pzHeight = typeof posMm?.[2] === "number" && Number.isFinite(posMm[2]) ? round2(posMm[2]) : 0;

  const yPos = round2(Math.max(h / 2, pzHeight + h / 2));
  const zPos = round2(-pyDepth);

  const out: Geometry = {
    shape: "box",
    size: [w, h, l],
    pos: [px, yPos, zPos],
    explode: [0, 0, 0],
    basis: "library",
    basisSource: "Hardware Studio",
  };

  if (
    rotationDeg &&
    rotationDeg.length === 3 &&
    rotationDeg.every((v) => typeof v === "number" && Number.isFinite(v)) &&
    rotationDeg.some((v) => v !== 0)
  ) {
    out.rotation = [round2(rotationDeg[0]), round2(rotationDeg[2]), round2(-rotationDeg[1])];
  }
  return out;
}

function findAccessorySpec(
  accId: string,
  accessories: MicrobitAccessorySpec[]
): MicrobitAccessorySpec | undefined {
  return accessories.find((a) => a.id === accId);
}

function resolveEnvelopeUnit(envelope: HardwareEnvelopeV2 | null, projectId: string) {
  if (!envelope?.units?.length) return null;
  return envelope.units.find((u) => u.project_id === projectId) ?? envelope.units[0] ?? null;
}

function resolveEnclosureDims(
  project: MicrobitProject,
  unit: ReturnType<typeof resolveEnvelopeUnit>
): [number, number, number] {
  const importedFeat = (project.cad_document?.features ?? []).find(
    (f) =>
      f.kind === "imported_mesh" &&
      f.enabled !== false &&
      Array.isArray(f.size_mm) &&
      f.size_mm.length === 3
  );
  const encCfg = project.enclosure_config;
  const outer = importedFeat?.size_mm ?? unit?.mechanics?.outer_dims_mm;
  const ew = positiveOr(outer?.[0] ?? encCfg?.width_mm, 68);
  const el = positiveOr(outer?.[1] ?? encCfg?.length_mm, 68);
  const eh = positiveOr(outer?.[2] ?? encCfg?.height_mm, 24);
  return [ew, el, eh];
}

/**
 * Builds deterministic `design/bom` rows (`U1`, `M1..Mn`, and `ENC1`) from a Hardware Studio project.
 *
 * Ensures every row complies with `src/lib/domain/schemas.ts` (`partData` & `geometry`), attaching
 * the evaluated CSG `.stl` file (`shape: "box"`, `print: true`, `file: { id, name, format: "stl", scale: 1 }`)
 * to `ENC1` when available.
 */
export interface MaterializeUnitOptions {
  /** Optional unit prefix such as "A" or "B" for multi-unit Duo concepts. */
  prefix?: string;
  /** Horizontal canvas X offset in mm so paired units render side by side cleanly. */
  xOffsetMm?: number;
}

/**
 * Maps a Hardware Studio board + attachments + CSG enclosure into Shipwright `design/bom` items.
 */
export function buildMaterializedBomItems(
  project: MicrobitProject,
  catalog: MicrobitCatalog,
  envelope: HardwareEnvelopeV2 | null,
  stlFile?: StoredMaterializedFile | null,
  opts?: MaterializeUnitOptions
): MaterializedItemRow[] {
  const boardsMap = normalizeBoardsMap(
    catalog.boards as Record<string, BoardProfile> | BoardProfile[] | undefined
  );
  const accessories = normalizeCatalogList(catalog.accessories);
  const boardId = project.board_id || "microbit_v2";
  const board = boardsMap[boardId] || catalog.board;
  const unit = resolveEnvelopeUnit(envelope, project.id);
  const pfx = opts?.prefix ? `${opts.prefix}-` : "";
  const titlePrefix = opts?.prefix ? `[Unit ${opts.prefix}] ` : "";
  const xShift = round2(opts?.xOffsetMm ?? 0);
  const shiftPos = (pos: [number, number, number]): [number, number, number] => [
    round2(pos[0] + xShift),
    pos[1],
    pos[2],
  ];

  const envBoardItem = unit?.bom?.find((b) => String(b.item_id ?? "") === boardId || String(b.role ?? "") === "mcu");
  const boardCost = round2(Number(envBoardItem?.cost_usd ?? 0));
  const boardDims = board?.dimensions_mm ?? [21, 17.8, 7.2];
  const boardPins = normalizeCatalogList(board?.pins ?? catalog.pins).map((p) => p.id).filter(Boolean);

  const boardLibrary = inferShipwrightLibraryId(boardId, board?.name);
  const boardCurrentMa = optionalPositive((envBoardItem as Record<string, unknown> | undefined)?.current_ma);

  const rows: MaterializedItemRow[] = [
    {
      section: "design/bom",
      title: `${titlePrefix}${board?.name || boardId}`,
      body: [board?.mcu, board?.language, board?.wireless?.join("/")].filter(Boolean).join(" · "),
      status: board?.in_stock ? "in hand" : "to buy",
      data: {
        ref: `${pfx}U1`,
        qty: 1,
        ...(boardCost > 0 ? { line: boardCost } : {}),
        source: "Hardware Studio Catalog",
        pins: boardPins,
        boardId,
        ...(opts?.prefix ? { unitPrefix: opts.prefix } : {}),
        ...(boardLibrary ? { library: boardLibrary } : {}),
        connection: "solder",
        ...(boardCurrentMa !== undefined ? { currentMa: boardCurrentMa } : {}),
        hardwareStudioSource: true,
        hardwareStudioId: `${pfx}${boardId}`,
        geometry: twinscanToShipwrightGeometry(boardDims, [xShift, 0, 0]),
      },
    },
  ];

  project.attachments.forEach((att, idx) => {
    const ref = `${pfx}M${idx + 1}`;
    const spec = findAccessorySpec(att.accessory_id, accessories);
    const envBom = unit?.bom?.find((b) => String(b.item_id ?? "") === att.accessory_id);
    const unitCost = round2(Number(spec?.unit_cost_usd ?? envBom?.cost_usd ?? 0));
    const dims = spec?.dimensions_mm ?? [20, 16, 5];
    const wiredPins = [att.pin, att.secondary_pin, "3V", "GND"]
      .filter((p): p is string => typeof p === "string" && p.trim().length > 0);
    const uniquePins = [...new Set(wiredPins)];
    const accLibrary = inferShipwrightLibraryId(att.accessory_id, spec?.name, att.label);
    const accConnection = inferConnectionKind(att.accessory_id, spec?.name, att.label, spec?.notes, spec?.power_note);
    const accCurrentMa = optionalPositive(
      spec?.current_ma ?? (envBom as Record<string, unknown> | undefined)?.current_ma
    );

    const fallbackPos: [number, number, number] = att.position_mm ?? [
      round2(((idx % 3) - 1) * 24),
      round2((Math.floor(idx / 3) - 0.5) * 20),
      0,
    ];

    rows.push({
      section: "design/bom",
      title: `${titlePrefix}${att.label || spec?.name || att.accessory_id}`,
      body: [spec?.protocol, spec?.summary, spec?.power_note].filter(Boolean).join(" · "),
      status: spec?.in_stock ? "in hand" : "to buy",
      data: {
        ref,
        qty: 1,
        ...(unitCost > 0 ? { line: unitCost } : {}),
        source: spec?.vendor || "Hardware Studio Catalog",
        pins: uniquePins,
        boardId,
        ...(opts?.prefix ? { unitPrefix: opts.prefix } : {}),
        ...(accLibrary ? { library: accLibrary } : {}),
        connection: accConnection,
        ...(accCurrentMa !== undefined ? { currentMa: accCurrentMa } : {}),
        hardwareStudioSource: true,
        hardwareStudioId: `${pfx}${att.id}`,
        accessoryId: att.accessory_id,
        geometry: twinscanToShipwrightGeometry(dims, shiftPos(fallbackPos), att.rotation_deg),
      },
    });
  });

  const encCfg = project.enclosure_config;
  const hasCad = Boolean(encCfg?.enabled) || (project.cad_document?.features?.length ?? 0) > 0 || Boolean(stlFile);
  if (hasCad) {
    const [ew, el, eh] = resolveEnclosureDims(project, unit);
    const filamentCost = round2(
      Number(unit?.mechanics?.filament_cost_usd ?? unit?.unit_cost_rollup?.filament_cost_usd ?? 0)
    );
    const filamentG = round2(Number(unit?.mechanics?.estimated_filament_g ?? 0));

    const encGeometry: Geometry = stlFile
      ? {
        shape: "box",
        size: [ew, eh, el],
        pos: [xShift, round2(eh / 2), 0],
        explode: [0, 35, 0],
        basis: "doc",
        basisSource: "Hardware Studio CSG",
        print: true,
        file: {
          id: stlFile.id,
          name: stlFile.name,
          format: "stl",
          scale: 1,
        },
      }
      : {
        shape: "shell",
        size: [ew, eh, el],
        pos: [xShift, round2(eh / 2), 0],
        explode: [0, 35, 0],
        basis: "doc",
        basisSource: "Hardware Studio CSG",
        print: true,
      };

    rows.push({
      section: "design/bom",
      title: `${titlePrefix}${project.name} Enclosure`,
      body: `Hardware Studio CSG case (${ew} × ${el} × ${eh} mm${filamentG > 0 ? `, ${filamentG} g filament` : ""})`,
      status: "to print",
      data: {
        ref: `${pfx}ENC1`,
        qty: 1,
        ...(filamentCost > 0 ? { line: filamentCost } : {}),
        source: "Snapmaker U1 (4-toolhead)",
        pins: [],
        boardId,
        ...(opts?.prefix ? { unitPrefix: opts.prefix } : {}),
        hardwareStudioSource: true,
        hardwareStudioId: `${pfx}enclosure`,
        geometry: encGeometry,
      },
    });
  }

  return rows;
}

function classifyWireNet(fromPin: string, toPin: string, color?: string): NetClass {
  const inferred = inferNetClass([{ pin: fromPin }, { pin: toPin }]);
  if (inferred) return inferred.netClass;
  const c = (color || "").toLowerCase();
  if (c.includes("000") || c.includes("71717a") || c.includes("111")) return "ground";
  if (c.includes("ef4444") || c.includes("f97316") || c.includes("e05a10")) return "power";
  return "signal";
}

function isCanonicalMcuPin(rawPin: string, mcuLibraryId?: string): boolean {
  const pin = rawPin.trim();
  if (!pin) return false;
  if (/^(D\d+|P\d+|GP\d+|GPIO\d+|A\d+|3V3|3V|5V|VBUS|VSYS|BAT[+-]|SPK_OUT|GND)$/i.test(pin)) {
    return true;
  }
  if (!mcuLibraryId) return false;
  const lib = libraryEntryById(mcuLibraryId);
  if (!lib) return false;
  return lib.pins.some((p) => p.name.toLowerCase() === pin.toLowerCase());
}

/**
 * Normalizes the orientation of TwinScan `wiring_steps` pins so the MCU pin is always paired
 * cleanly against the accessory pin, regardless of whether TwinScan emitted `from_pin` as the
 * accessory signal (catalog.py default) or the MCU pin.
 *
 * @param rawFromPin - Raw `from_pin` string from TwinScan wiring rules.
 * @param rawToPin - Raw `to_pin` string from TwinScan wiring rules.
 * @param mcuLibraryId - Resolved Shipwright library ID for the board, if any.
 * @returns Normalized `{ mcuPin, accPin }` pair.
 */
function orientMcuAndAccessoryPins(
  rawFromPin: string,
  rawToPin: string,
  mcuLibraryId?: string
): { mcuPin: string; accPin: string } {
  const fromPin = rawFromPin.trim();
  const toPin = rawToPin.trim();

  const fromIsMcu = isCanonicalMcuPin(fromPin, mcuLibraryId);
  const toIsMcu = isCanonicalMcuPin(toPin, mcuLibraryId);

  let mcuPin = !fromIsMcu && toIsMcu ? toPin : fromPin;
  const accPin = !fromIsMcu && toIsMcu ? fromPin : toPin;

  if (mcuPin.toUpperCase() === "3V" && mcuLibraryId) {
    const lib = libraryEntryById(mcuLibraryId);
    if (lib && !lib.pins.some((p) => p.name === "3V") && lib.pins.some((p) => p.name === "3V3")) {
      mcuPin = "3V3";
    }
  } else if (mcuPin.toLowerCase() === "3v3") {
    mcuPin = "3V3";
  } else if (/^gnd$/i.test(mcuPin)) {
    mcuPin = "GND";
  }

  return { mcuPin: mcuPin || "D0", accPin: accPin || "SIG" };
}

/**
 * Strips parenthetical voltage notes (e.g. `VCC (3.3V)` -> `VCC`) and normalizes an accessory
 * pin name onto the canonical pin defined by its Shipwright library entry when available.
 *
 * @param rawPin - Raw pin name on the accessory side of a TwinScan wire.
 * @param accLibraryId - Resolved Shipwright library ID for the accessory, if any.
 * @returns Canonical pin name matching `libraryEntryById(accLibraryId)` or cleaned label.
 */
export function normalizeAccessoryPinForLibrary(rawPin: string, accLibraryId?: string): string {
  const cleaned = rawPin
    .trim()
    .replace(/\s*\([^)]*\)\s*/g, "")
    .trim();
  const primaryAlias = cleaned.split("/")[0]?.trim() || cleaned;

  if (!accLibraryId) {
    return primaryAlias || rawPin.trim() || "SIG";
  }

  const lib = libraryEntryById(accLibraryId);
  if (!lib) {
    return primaryAlias || rawPin.trim() || "SIG";
  }

  for (const candidate of [rawPin.trim(), cleaned, primaryAlias]) {
    const exact = lib.pins.find((p) => p.name === candidate);
    if (exact) return exact.name;
    const insensitive = lib.pins.find((p) => p.name.toLowerCase() === candidate.toLowerCase());
    if (insensitive) return insensitive.name;
  }

  const upper = primaryAlias.toUpperCase();

  if (accLibraryId === "speaker-small") {
    if (upper.includes("+") || upper === "POS" || upper === "SIG") return "+";
    if (upper.includes("-") || upper === "NEG" || upper === "GND") return "-";
  }

  if (
    accLibraryId === "battery-holder-18650" ||
    accLibraryId === "battery-holder-2xaa" ||
    accLibraryId === "battery-holder-3xaa"
  ) {
    if (upper === "GND" || upper === "-" || upper === "BAT-") return "-";
    if (upper.startsWith("+") || upper === "VCC" || upper === "VBAT" || upper === "BAT+" || upper === "3V3" || upper === "3V") {
      return "+";
    }
  }

  if (accLibraryId === "resistor-axial" || accLibraryId === "jst-ph-2") {
    if (upper === "GND" || upper === "-") return "2";
    return "1";
  }

  if (accLibraryId === "max98357a-breakout") {
    if (upper === "LRC" || upper === "WS" || upper === "LRCLK" || upper === "LRCK") return "LRC";
    if (upper === "BCLK" || upper === "BCK" || upper === "SCK") return "BCLK";
    if (upper === "DIN" || upper === "SD" || upper === "DATA") return "DIN";
    if (upper === "VIN" || upper === "VCC" || upper === "3V3" || upper === "+3.7V" || upper === "+5V") return "Vin";
    if (upper === "GND") return "GND";
    if (upper === "SPK+") return "+";
    if (upper === "SPK-") return "-";
  }

  return primaryAlias || rawPin.trim() || "SIG";
}

function findUnitAudioAmpIndex(project: MicrobitProject, excludeIndex: number): number {
  return project.attachments.findIndex((att, idx) => {
    if (idx === excludeIndex) return false;
    const hay = `${att.accessory_id} ${att.label}`.toLowerCase();
    return (
      hay.includes("max98357") ||
      hay.includes("wt588") ||
      hay.includes("dfplayer") ||
      hay.includes("audio_amp") ||
      hay.includes("class-d") ||
      hay.includes("voice module")
    );
  });
}

function resolveAttachmentIndex(
  project: MicrobitProject,
  labelOrId: string,
  fallbackIndex: number
): number {
  const idx = project.attachments.findIndex(
    (a) => a.label === labelOrId || a.id === labelOrId || a.accessory_id === labelOrId
  );
  return idx >= 0 ? idx : fallbackIndex;
}

/**
 * Maps Hardware Studio wiring rules and attachment pin allocations into Shipwright `design/wiring` items,
 * orienting MCU vs accessory pins, normalizing library pin names, and routing speakers from audio amps.
 */
export function buildMaterializedWireItems(
  project: MicrobitProject,
  prefix?: string,
  catalog?: MicrobitCatalog
): MaterializedItemRow[] {
  const steps = project.wiring?.wiring_steps ?? [];
  const rows: MaterializedItemRow[] = [];
  const pfx = prefix ? `${prefix}-` : "";
  const mcuRef = `${pfx}U1`;
  const mcuLibraryId = inferShipwrightLibraryId(project.board_id, catalog?.board?.name);
  const catalogAccessories = normalizeCatalogList(catalog?.accessories);

  if (steps.length > 0) {
    steps.forEach((step, idx) => {
      const attIdx = resolveAttachmentIndex(project, step.accessory, idx);
      const att = project.attachments[attIdx];
      const spec = att ? findAccessorySpec(att.accessory_id, catalogAccessories) : undefined;
      const toRef = `${pfx}M${attIdx + 1}`;
      const accLibraryId = inferShipwrightLibraryId(att?.accessory_id, spec?.name, att?.label, step.accessory);

      const { mcuPin, accPin } = orientMcuAndAccessoryPins(
        (step.from_pin || "").trim() || "P0",
        (step.to_pin || "").trim() || "SIG",
        mcuLibraryId
      );

      const isSpeakerRoute =
        accLibraryId === "speaker-small" ||
        mcuPin.toUpperCase() === "SPK_OUT" ||
        /^SPK[+-]?$/i.test(accPin.trim());
      const ampIdx = isSpeakerRoute ? findUnitAudioAmpIndex(project, attIdx) : -1;

      let wireFromRef = mcuRef;
      let wireFromPin = mcuPin;
      const wireToRef = toRef;
      let wireToPin = normalizeAccessoryPinForLibrary(accPin, accLibraryId);
      let netClass = classifyWireNet(wireFromPin, wireToPin, step.color);
      let net =
        netClass === "ground"
          ? "GND"
          : netClass === "power"
            ? prefix
              ? `${prefix}_${wireFromPin}`
              : wireFromPin
            : `${wireFromPin}_${wireToRef}`;
      let colour = normalizeWireColour(step.color, netClass);

      if (ampIdx >= 0) {
        const ampAtt = project.attachments[ampIdx];
        const ampSpec = findAccessorySpec(ampAtt.accessory_id, catalogAccessories);
        const ampLibId = inferShipwrightLibraryId(ampAtt.accessory_id, ampSpec?.name, ampAtt.label);
        const positive = accPin.includes("+") || mcuPin.toUpperCase() === "SPK_OUT";

        wireFromRef = `${pfx}M${ampIdx + 1}`;
        wireFromPin =
          ampLibId === "max98357a-breakout"
            ? positive
              ? "+"
              : "-"
            : ampLibId === "dfplayer-mini"
              ? positive
                ? "SPK_1"
                : "SPK_2"
              : positive
                ? "SPK+"
                : "SPK-";
        wireToPin = positive ? "+" : "-";
        netClass = "audio";
        net = `${prefix ? `${prefix}_` : ""}${positive ? "SPK_POS" : "SPK_NEG"}`;
        colour = positive ? "orange" : "black";
      }

      const wireConnection = inferConnectionKind(step.accessory, step.instruction, att?.label);

      rows.push({
        section: "design/wiring",
        title: `${wireFromRef} ${wireFromPin} → ${wireToRef} ${wireToPin}`,
        body: step.instruction || `${step.accessory} (${wireFromPin} -> ${wireToPin})`,
        status: "to solder",
        data: {
          order: idx + 1,
          from: wireFromRef,
          fromPin: wireFromPin,
          to: wireToRef,
          toPin: wireToPin,
          net,
          netClass,
          colour,
          connection: wireConnection,
          ...(prefix ? { unitPrefix: prefix } : {}),
          ...(project.board_id ? { boardId: project.board_id } : {}),
          hardwareStudioSource: true,
        },
      });
    });
    return rows;
  }

  let order = 1;
  project.attachments.forEach((att, idx) => {
    const ref = `${pfx}M${idx + 1}`;
    const pairs: Array<{ fromPin: string; toPin: string; net: string; netClass: NetClass }> = [
      {
        fromPin: att.pin,
        toPin: "SIG",
        net: `${att.pin}_${ref}`,
        netClass: classifyWireNet(att.pin, "SIG"),
      },
      ...(att.secondary_pin
        ? [
          {
            fromPin: att.secondary_pin,
            toPin: "AUX",
            net: `${att.secondary_pin}_${ref}`,
            netClass: classifyWireNet(att.secondary_pin, "AUX"),
          },
        ]
        : []),
      { fromPin: "3V", toPin: "3V", net: prefix ? `${prefix}_3V3` : "3V3", netClass: "power" },
      { fromPin: "GND", toPin: "GND", net: "GND", netClass: "ground" },
    ];
    for (const pair of pairs) {
      rows.push({
        section: "design/wiring",
        title: `${mcuRef} ${pair.fromPin} → ${ref} ${pair.toPin}`,
        body: `${att.label}: ${pair.fromPin} to ${pair.toPin}`,
        status: "to solder",
        data: {
          order,
          from: mcuRef,
          fromPin: pair.fromPin,
          to: ref,
          toPin: pair.toPin,
          net: pair.net,
          netClass: pair.netClass,
          colour: normalizeWireColour(undefined, pair.netClass),
          connection: inferConnectionKind(att.accessory_id, att.label),
          ...(prefix ? { unitPrefix: prefix } : {}),
          ...(project.board_id ? { boardId: project.board_id } : {}),
          hardwareStudioSource: true,
        },
      });
      order += 1;
    }
  });

  return rows;
}

/**
 * Builds the `design/enclosure` authored row linking stored CSG `.stl` / `.3mf` files and DFM checks.
 */
export function buildMaterializedEnclosureItem(
  project: MicrobitProject,
  envelope: HardwareEnvelopeV2 | null,
  stlFile?: StoredMaterializedFile | null,
  threeMfFile?: StoredMaterializedFile | null,
  existingAuthored?: AuthoredEnclosure | null,
  extra?: {
    extraFiles?: Array<StoredMaterializedFile | null>;
    extraChecks?: Array<{ label: string; ok: boolean }>;
    extraGeneratedSlugs?: string[];
  }
): MaterializedItemRow | null {
  const unit = resolveEnvelopeUnit(envelope, project.id);
  const encCfg = project.enclosure_config;
  const hasCad = Boolean(encCfg?.enabled) || (project.cad_document?.features?.length ?? 0) > 0 || Boolean(stlFile);
  if (!hasCad) return null;

  const [ew, el, eh] = resolveEnclosureDims(project, unit);
  const generatedSlugs = [
    fileSlug(project.name || project.id, "hardware-studio"),
    ...(extra?.extraGeneratedSlugs ?? []),
  ];
  const extraFileNames = (extra?.extraFiles ?? []).map((f) => f?.name).filter((n): n is string => Boolean(n));
  const preservedPrints = (existingAuthored?.printFiles ?? []).filter(
    (pf) =>
      pf !== threeMfFile?.name &&
      pf !== stlFile?.name &&
      !extraFileNames.includes(pf) &&
      !generatedSlugs.some(
        (gs) => pf.startsWith(`${gs}-`) && (pf.endsWith("-enclosure.stl") || pf.endsWith("-snapmaker-u1.3mf"))
      )
  );
  const printFiles = [
    ...new Set([threeMfFile?.name, stlFile?.name, ...extraFileNames, ...preservedPrints].filter((n): n is string => Boolean(n))),
  ];
  const collisionCount = Number(unit?.mechanics?.collision_count ?? 0);
  const ercOk = Boolean(unit?.erc?.ok ?? project.wiring?.ok ?? true);

  const authored = authoredEnclosure.parse({
    name:
      existingAuthored?.name && (existingAuthored?.renders?.length ?? 0) > 0
        ? existingAuthored.name
        : `${project.name} CSG Enclosure`,
    size: [ew, el, eh],
    ...(existingAuthored?.decision ? { decision: existingAuthored.decision } : {}),
    ...(stlFile ? { model: stlFile.name } : existingAuthored?.model ? { model: existingAuthored.model } : {}),
    printFiles,
    renders: existingAuthored?.renders ?? [],
    documents: existingAuthored?.documents ?? [],
    checks: [
      { label: "Electrical rules check (ERC)", ok: ercOk },
      { label: `3D collision clearance (${collisionCount} collision${collisionCount === 1 ? "" : "s"})`, ok: collisionCount === 0 },
      { label: `Unit A outer dimensions ${ew} × ${el} × ${eh} mm`, ok: true },
      ...(extra?.extraChecks ?? []),
    ],
    checkedBy: existingAuthored?.checkedBy || "Hardware Studio CSG Kernel",
    designedBy: existingAuthored?.designedBy || "Hardware Studio",
  });

  return {
    section: "design/enclosure",
    title: authored.name,
    body: "Materialized directly from Hardware Studio CSG CAD.",
    status: "done",
    data: {
      enclosureSource: "authored",
      authored,
      hardwareStudioSource: true,
    },
  };
}

async function upsertFileAndSourceRow(
  c: PoolClient,
  projectId: string,
  name: string,
  kind: "stl" | "3mf",
  mime: string,
  bytes: Buffer
): Promise<StoredMaterializedFile> {
  const sha = createHash("sha256").update(bytes).digest("hex");
  const existing = await c.query<{ id: number; name: string; size: number }>(
    `SELECT id, name, size FROM files WHERE project_id=$1 AND sha256=$2 ORDER BY id DESC LIMIT 1`,
    [projectId, sha]
  );

  let fileId: number;
  if (existing.rows.length > 0) {
    fileId = Number(existing.rows[0].id);
  } else {
    const ins = await c.query<{ id: number }>(
      `INSERT INTO files (project_id, name, mime, kind, size, sha256, bytes, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [projectId, name, mime, kind, bytes.length, sha, bytes, JSON.stringify({ hardwareStudioSource: true })]
    );
    fileId = Number(ins.rows[0].id);
  }

  // Ensure concept/files has an up-to-date reference row so Enclosure AuthoredView & Files stay in sync
  const existingSource = await c.query<{ id: number }>(
    `SELECT id FROM items WHERE project_id=$1 AND section=$2 AND title=$3 ORDER BY id LIMIT 1`,
    [projectId, SOURCES_STORE, name]
  );
  const sourceData = {
    kind: "other",
    fileId,
    fileName: name,
    mime,
    size: bytes.length,
    origin: "Hardware Studio CSG",
    hardwareStudioSource: true,
  };
  if (existingSource.rows.length > 0) {
    await c.query(
      `UPDATE items SET data=$2, status='stored', updated_at=now() WHERE id=$1`,
      [existingSource.rows[0].id, JSON.stringify(sourceData)]
    );
  } else {
    await c.query(
      `INSERT INTO items (project_id, section, title, body, data, status, sort)
       VALUES ($1,$2,$3,$4,$5,'stored',(SELECT COALESCE(MAX(sort),0)+1 FROM items WHERE project_id=$1))`,
      [projectId, SOURCES_STORE, name, `Evaluated ${kind.toUpperCase()} mesh from Hardware Studio.`, JSON.stringify(sourceData)]
    );
  }

  return { id: fileId, name, kind, mime, size: bytes.length, sha256: sha };
}

/**
 * Fetches the live Hardware Studio project, catalog, Envelope v2, and evaluated CSG `.stl` / `.3mf`
 * meshes, and atomically materializes them into Shipwright Postgres (`files`, `items`, `events`,
 * `audit_log`, and `settings` 1:1 link) so every Stage 3–5 screen shows one consistent design.
 */
export async function materializeTwinscanToShipwright(params: {
  shipwrightProjectId: string;
  twinscanProjectId: string;
  actor: string;
  workspaceId: string;
  replaceExisting?: boolean;
  allowEmptyOverwrite?: boolean;
}): Promise<MaterializeResult> {
  const {
    shipwrightProjectId,
    twinscanProjectId,
    actor,
    workspaceId,
    replaceExisting = true,
    allowEmptyOverwrite = false,
  } = params;
  const authCtx = { workspaceId, projectId: twinscanProjectId, actor };

  const [projRes, catRes, envRes] = await Promise.all([
    proxyTwinscanRequest("GET", `/api/microbit/projects/${encodeURIComponent(twinscanProjectId)}`, {}, authCtx),
    proxyTwinscanRequest("GET", `/api/microbit/catalog`, {}, authCtx),
    proxyTwinscanRequest(
      "GET",
      `/api/integrations/shipwright/projects/${encodeURIComponent(twinscanProjectId)}/envelope?include_siblings=true`,
      {},
      authCtx
    ),
  ]);

  if (projRes.status < 200 || projRes.status >= 300) {
    throw new Error(`Failed to fetch Hardware Studio project ${twinscanProjectId} (HTTP ${projRes.status}).`);
  }
  if (catRes.status < 200 || catRes.status >= 300) {
    throw new Error(`Failed to fetch Hardware Studio catalog (HTTP ${catRes.status}).`);
  }

  const projJson = JSON.parse(Buffer.from(projRes.body).toString("utf8")) as { project?: MicrobitProject } | MicrobitProject;
  const primaryProject = "project" in projJson && projJson.project ? projJson.project : (projJson as MicrobitProject);
  const catalog = JSON.parse(Buffer.from(catRes.body).toString("utf8")) as MicrobitCatalog;
  const envJson =
    envRes.status >= 200 && envRes.status < 300
      ? (JSON.parse(Buffer.from(envRes.body).toString("utf8")) as { envelope?: HardwareEnvelopeV2 })
      : {};
  const envelope = envJson.envelope ?? null;

  // Detect multi-unit product family siblings so paired devices (e.g. Unit A + Unit B) materialize
  // together inside the single unified Shipwright Concept.
  const rawSiblings = primaryProject.product_family?.sibling_project_ids?.filter(Boolean) ?? [];
  const otherSiblingIds = rawSiblings.filter((id) => id !== twinscanProjectId);
  const fetchedSiblings: MicrobitProject[] = [];
  for (const sibId of otherSiblingIds) {
    const sibRes = await proxyTwinscanRequest(
      "GET",
      `/api/microbit/projects/${encodeURIComponent(sibId)}`,
      {},
      { ...authCtx, projectId: sibId }
    ).catch(() => null);
    if (sibRes && sibRes.status >= 200 && sibRes.status < 300) {
      const sibJson = JSON.parse(Buffer.from(sibRes.body).toString("utf8")) as
        | { project?: MicrobitProject }
        | MicrobitProject;
      const sibProj = "project" in sibJson && sibJson.project ? sibJson.project : (sibJson as MicrobitProject);
      if (sibProj?.id) fetchedSiblings.push(sibProj);
    }
  }

  const familyUnits = [primaryProject, ...fetchedSiblings].sort((a, b) => {
    const idxDiff = (a.product_family?.unit_index ?? 0) - (b.product_family?.unit_index ?? 0);
    if (idxDiff !== 0) return idxDiff;
    return a.id === twinscanProjectId ? -1 : b.id === twinscanProjectId ? 1 : 0;
  });
  const isMultiUnit = familyUnits.length > 1;

  // Export evaluated CSG .STL and Snapmaker U1 .3MF for every unit in the family that has CAD/enclosure
  const exportedUnits = await Promise.all(
    familyUnits.map(async (unitProj, unitIdx) => {
      let stlBytes: Buffer | null = null;
      let threeMfBytes: Buffer | null = null;
      const hasCad =
        Boolean(unitProj.enclosure_config?.enabled) || (unitProj.cad_document?.features?.length ?? 0) > 0;
      if (hasCad) {
        const unitAuth = { ...authCtx, projectId: unitProj.id };
        const [stlRes, threeMfRes] = await Promise.all([
          proxyTwinscanRequest("POST", `/api/microbit/projects/${encodeURIComponent(unitProj.id)}/cad/export/stl`, {}, unitAuth).catch(() => null),
          proxyTwinscanRequest("POST", `/api/microbit/projects/${encodeURIComponent(unitProj.id)}/cad/export/3mf`, {}, unitAuth).catch(() => null),
        ]);
        if (stlRes && stlRes.status >= 200 && stlRes.status < 300 && stlRes.body.byteLength > 84) {
          stlBytes = Buffer.from(stlRes.body);
        }
        if (threeMfRes && threeMfRes.status >= 200 && threeMfRes.status < 300 && threeMfRes.body.byteLength > 22) {
          threeMfBytes = Buffer.from(threeMfRes.body);
        }
      }
      const prefix = isMultiUnit ? String.fromCharCode(65 + unitIdx) : undefined;
      const xOffsetMm = isMultiUnit ? round2((unitIdx - (familyUnits.length - 1) / 2) * 130) : 0;
      const unitSlug = fileSlug(unitProj.name || unitProj.id, `hardware-studio-${unitIdx + 1}`);
      return { unitProj, unitIdx, prefix, xOffsetMm, unitSlug, stlBytes, threeMfBytes };
    })
  );

  const revisionSeq = Number(envelope?.revision?.seq ?? 1);

  const persisted = await tx(async (c) => {
    const incomingAttachmentCount = familyUnits.reduce(
      (sum, u) => sum + (Array.isArray(u.attachments) ? u.attachments.length : 0),
      0
    );
    const incomingWireTotal = familyUnits.reduce(
      (sum, u) => sum + (Array.isArray(u.wiring?.wiring_steps) ? u.wiring.wiring_steps.length : 0),
      0
    );

    if (replaceExisting && !allowEmptyOverwrite && incomingAttachmentCount === 0 && incomingWireTotal === 0) {
      const countsRes = await c.query<{ section: string; count: string }>(
        `SELECT section, count(*)::text AS count
         FROM items
         WHERE project_id=$1 AND section IN ('design/bom','design/wiring')
         GROUP BY section`,
        [shipwrightProjectId]
      );
      let existingBom = 0;
      let existingWires = 0;
      for (const r of countsRes.rows) {
        if (r.section === "design/bom") existingBom = Number(r.count);
        if (r.section === "design/wiring") existingWires = Number(r.count);
      }
      if (existingBom > 1 || existingWires > 0) {
        throw new EmptyOverwriteError(
          `Refusing to overwrite a populated concept (${existingBom} BOM parts, ${existingWires} wires) with an empty Hardware Studio board (0 attachments, 0 wires). Select the Pro Duo project first or pass allowEmptyOverwrite=true.`
        );
      }
    }

    const existingEncRes = await c.query<{ data: Record<string, unknown> }>(
      `SELECT data FROM items WHERE project_id=$1 AND section='design/enclosure' ORDER BY id DESC LIMIT 1`,
      [shipwrightProjectId]
    );
    const existingAuthored = authoredOf(existingEncRes.rows[0]?.data);

    const existingBomRes = await c.query<{ data: Record<string, unknown> }>(
      `SELECT data FROM items WHERE project_id=$1 AND section='design/bom'`,
      [shipwrightProjectId]
    );
    const existingBomByRef = new Map<string, Record<string, unknown>>();
    for (const r of existingBomRes.rows) {
      const ref = typeof r.data?.ref === "string" ? r.data.ref.trim() : "";
      if (ref) existingBomByRef.set(ref, r.data);
    }

    const bomRows: MaterializedItemRow[] = [];
    const wireRows: MaterializedItemRow[] = [];
    const storedUnitFiles: Array<{
      unitProj: MicrobitProject;
      prefix?: string;
      unitSlug: string;
      stlFile: StoredMaterializedFile | null;
      threeMfFile: StoredMaterializedFile | null;
    }> = [];

    for (const u of exportedUnits) {
      const stlFile = u.stlBytes
        ? await upsertFileAndSourceRow(c, shipwrightProjectId, `${u.unitSlug}-enclosure.stl`, "stl", "model/stl", u.stlBytes)
        : null;
      const threeMfFile = u.threeMfBytes
        ? await upsertFileAndSourceRow(c, shipwrightProjectId, `${u.unitSlug}-snapmaker-u1.3mf`, "3mf", "model/3mf", u.threeMfBytes)
        : null;
      storedUnitFiles.push({
        unitProj: u.unitProj,
        prefix: u.prefix,
        unitSlug: u.unitSlug,
        stlFile,
        threeMfFile,
      });

      bomRows.push(
        ...buildMaterializedBomItems(u.unitProj, catalog, envelope, stlFile, {
          prefix: u.prefix,
          xOffsetMm: u.xOffsetMm,
        }).map((row) => {
          const ref = typeof row.data.ref === "string" ? row.data.ref : "";
          const prev = existingBomByRef.get(ref);
          const mergedSupplier =
            (typeof prev?.supplier === "string" && prev.supplier) || PRO_DUO_SUPPLIER_MAP[ref];
          return {
            ...row,
            data: {
              ...row.data,
              ...(ref ? { key: typeof prev?.key === "string" ? prev.key : ref.toLowerCase() } : {}),
              ...(Array.isArray(prev?.requirements) ? { requirements: prev.requirements } : {}),
              ...(mergedSupplier ? { supplier: mergedSupplier } : {}),
              ...(prev?.unit !== undefined ? { unit: prev.unit } : {}),
              ...(Array.isArray(prev?.priceBreaks) ? { priceBreaks: prev.priceBreaks } : {}),
            },
          };
        })
      );
      wireRows.push(...buildMaterializedWireItems(u.unitProj, u.prefix, catalog));
    }

    // Re-number wires sequentially across combined units
    wireRows.forEach((row, idx) => {
      if (row.data && typeof row.data === "object") {
        (row.data as Record<string, unknown>).order = idx + 1;
      }
    });

    const primaryEntry = storedUnitFiles.find((u) => u.unitProj.id === twinscanProjectId) ?? storedUnitFiles[0];
    const siblingEntries = storedUnitFiles.filter((u) => u !== primaryEntry);
    const extraChecks = siblingEntries.map((entry) => {
      const sibEnvUnit = resolveEnvelopeUnit(envelope, entry.unitProj.id);
      const [sw, sl, sh] = resolveEnclosureDims(entry.unitProj, sibEnvUnit);
      return {
        label: `Unit ${entry.prefix || "B"} outer dimensions ${sw} × ${sl} × ${sh} mm`,
        ok: true,
      };
    });

    const enclosureRow = buildMaterializedEnclosureItem(
      primaryEntry.unitProj,
      envelope,
      primaryEntry.stlFile,
      primaryEntry.threeMfFile,
      existingAuthored,
      siblingEntries.length > 0
        ? {
          extraFiles: siblingEntries.flatMap((e) => [e.threeMfFile, e.stlFile]),
          extraChecks,
          extraGeneratedSlugs: siblingEntries.map((e) => e.unitSlug),
        }
        : undefined
    );

    if (replaceExisting) {
      await c.query(
        `DELETE FROM items WHERE project_id=$1 AND section IN ('design/bom','design/wiring','design/enclosure')`,
        [shipwrightProjectId]
      );
    }

    const allRows = [...bomRows, ...wireRows, ...(enclosureRow ? [enclosureRow] : [])];
    let sortOrder = 1;
    for (const row of allRows) {
      await c.query(
        `INSERT INTO items (project_id, section, title, body, data, status, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [shipwrightProjectId, row.section, row.title, row.body, JSON.stringify(row.data), row.status, sortOrder++]
      );
    }

    const stlCount = storedUnitFiles.filter((u) => u.stlFile).length;
    await logEventIn(
      c,
      shipwrightProjectId,
      "hardware.materialized",
      `Synced ${bomRows.length} parts, ${wireRows.length} wires${stlCount > 0 ? `, ${stlCount} CSG STL mesh${stlCount > 1 ? "es" : ""}` : ""} from Hardware Studio (${familyUnits.map((u) => u.name).join(" + ")})`,
      {
        twinscanProjectId,
        familyUnitIds: familyUnits.map((u) => u.id),
        revisionSeq,
        bomCount: bomRows.length,
        wireCount: wireRows.length,
        stlFileId: primaryEntry.stlFile?.id ?? null,
        threeMfFileId: primaryEntry.threeMfFile?.id ?? null,
      }
    );
    await auditIn(c, {
      actor,
      projectId: shipwrightProjectId,
      action: "twinscan.materialized",
      summary: `Materialized Hardware Studio ${isMultiUnit ? "Duo " : ""}project ${familyUnits.map((u) => u.id).join(" + ")} into ${shipwrightProjectId}`,
      detail: {
        twinscanProjectId,
        familyUnitIds: familyUnits.map((u) => u.id),
        bomCount: bomRows.length,
        wireCount: wireRows.length,
        enclosureSynced: Boolean(enclosureRow),
      },
    });

    return {
      bomRows,
      wireRows,
      enclosureRow,
      stlFile: primaryEntry.stlFile,
      threeMfFile: primaryEntry.threeMfFile,
    };
  });

  const boardId = primaryProject.board_id || "microbit_v2";
  const unit = resolveEnvelopeUnit(envelope, primaryProject.id);
  const summary: HardwareMaterializedSummary & { revisionSeq: number } = {
    bomCount: persisted.bomRows.length,
    wireCount: persisted.wireRows.length,
    enclosureSynced: Boolean(persisted.enclosureRow),
    stlFileId: persisted.stlFile?.id ?? null,
    stlFileName: persisted.stlFile?.name ?? null,
    threeMfFileId: persisted.threeMfFile?.id ?? null,
    threeMfFileName: persisted.threeMfFile?.name ?? null,
    boardId,
    boardName: persisted.bomRows[0]?.title ?? boardId,
    filamentCostUsd: unit ? round2(Number(unit.mechanics?.filament_cost_usd ?? 0)) : null,
    revisionSeq,
  };

  const link = await setConceptHardwareLink(shipwrightProjectId, {
    twinscanProjectId,
    familyId: primaryProject.product_family?.family_id ?? envelope?.family_id ?? null,
    lastSyncedRev: revisionSeq,
    lastSyncedAt: new Date().toISOString(),
    lastMaterializedSummary: summary,
  });

  try {
    await emitAssemblyReadyIfEligible(shipwrightProjectId, "hardware.materialized");
  } catch (err) {
    console.error(
      `[materialize] Non-blocking assembly.ready hook failed for ${shipwrightProjectId}:`,
      err
    );
  }

  return {
    ok: true,
    shipwrightProjectId,
    twinscanProjectId,
    link,
    summary,
  };
}
