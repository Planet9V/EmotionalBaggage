/**
 * Pure, DOM-free Assembly Plan Builder for Shipwright Virtual Assembly & Guided Wiring Studio.
 *
 * Consumes Shipwright Postgres rows (`design/bom`, `design/wiring`, `pins`, `design/enclosure`)
 * plus optional Hardware Studio payloads, infers missing metadata on legacy materialized rows
 * without requiring re-sync, splits multi-unit Duo concepts (`A-*` / `B-*`) into centered
 * `AssemblyUnitPlan`s, and orders steps across all 6 `AssemblyStepSpec` phases.
 */
import {
  beforePower,
  CHECK_TEXT,
  COLOUR_SWATCH,
  connectionsByPart,
  cutList,
  DEFAULT_ALLOWANCE,
  DEFAULT_ROUTING,
  hubRef,
  sequence,
  type PartLite,
  type Step,
} from "@/components/buildsheet/derive";
import { DEFAULT_STRIP, specRows } from "@/components/buildsheet/wiresheet";
import { NET_COLOR, partsByRef, readWires, type NetClass, type Part, type Wire } from "@/lib/domain";
import { bodyExtent } from "@/components/three/layout";
import { pinPoints } from "@/lib/geometry/pins3d";
import { rotatePoint } from "@/lib/geometry/rotation";
import type { MicrobitCatalog, MicrobitProject, PrototypeSummary } from "@/lib/hardware-studio/api";
import { pinsByItem, type PinRow } from "@/lib/parts/pins";
import type { Item } from "@/lib/types";
import {
  buildParametricFootprint,
  getHardwareFootprint,
  resolveFootprintId,
  resolvePinPad,
} from "./hardwareFootprints";
import { computeDesignFingerprint } from "./readiness";
import {
  TERMINATION_KINDS,
  type AssemblyPartSpec,
  type AssemblyPlan,
  type AssemblyStepSpec,
  type AssemblyUnitPlan,
  type CheckPowerStepSpec,
  type CloseEnclosureStepSpec,
  type EnclosureMeshSpec,
  type FocusBoxMm,
  type HardwareFootprint,
  type PinPad3D,
  type PlacePartStepSpec,
  type PrepStepSpec,
  type TerminationKind,
  type Vec3,
  type WireConnectStepSpec,
  type WireSolderStepSpec,
} from "./types";

/** Input accepted by `buildAssemblyPlan()`. */
export interface BuildAssemblyPlanInput {
  projectId: string;
  projectName?: string;
  items: Item[];
  pins?: PinRow[];
  enclosureFiles?: Array<{ id: number; name: string; kind: string; sha256?: string }>;
  hardwareStudio?: {
    projects?: MicrobitProject[];
    catalog?: MicrobitCatalog | null;
    summaries?: Record<string, PrototypeSummary>;
  } | null;
  routingFactor?: number;
  allowanceMm?: number;
}

const ASSEMBLY_NET_CLASS_ORDER: Record<NetClass, number> = {
  ground: 0,
  power: 1,
  signal: 2,
  audio: 3,
};

const PLUG_CONNECTIONS = new Set<TerminationKind>(["jst-ph", "jst-xh", "dupont", "molex-kk"]);

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function roundVec3(v: readonly number[]): Vec3 {
  return [round2(v[0] ?? 0), round2(v[1] ?? 0), round2(v[2] ?? 0)];
}

function addVec3(a: Vec3, b: Vec3): Vec3 {
  return [round2(a[0] + b[0]), round2(a[1] + b[1]), round2(a[2] + b[2])];
}

function subVec3(a: Vec3, b: Vec3): Vec3 {
  return [round2(a[0] - b[0]), round2(a[1] - b[1]), round2(a[2] - b[2])];
}

function boxFromPoints(points: readonly Vec3[], padMm = 6): FocusBoxMm {
  if (!points.length) {
    return {
      min: [-35, 0, -35],
      max: [35, 25, 35],
      center: [0, 12.5, 0],
      size: [70, 25, 70],
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[2] < minZ) minZ = p[2];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
    if (p[2] > maxZ) maxZ = p[2];
  }
  const min: Vec3 = [round2(minX - padMm), round2(Math.max(0, minY - padMm * 0.5)), round2(minZ - padMm)];
  const max: Vec3 = [round2(maxX + padMm), round2(maxY + padMm * 0.5), round2(maxZ + padMm)];
  const size: Vec3 = [
    round2(Math.max(12, max[0] - min[0])),
    round2(Math.max(6, max[1] - min[1])),
    round2(Math.max(12, max[2] - min[2])),
  ];
  const center: Vec3 = [
    round2((min[0] + max[0]) / 2),
    round2((min[1] + max[1]) / 2),
    round2((min[2] + max[2]) / 2),
  ];
  return { min, max, center, size };
}

function boxForPart(pos: Vec3, dims: Vec3, padMm = 5): FocusBoxMm {
  return boxFromPoints(
    [
      [pos[0] - dims[0] / 2, pos[1] - dims[1] / 2, pos[2] - dims[2] / 2],
      [pos[0] + dims[0] / 2, pos[1] + dims[1] / 2, pos[2] + dims[2] / 2],
    ],
    padMm
  );
}

function isEnclosurePart(part: Part): boolean {
  const cleanRef = part.ref.replace(/^[A-Z]-/i, "").toUpperCase();
  if (cleanRef.startsWith("ENC")) return true;
  if (String(part.item.data?.kind ?? "").toLowerCase() === "enclosure") return true;
  if (String(part.item.data?.hardwareStudioId ?? "").toLowerCase().endsWith("enclosure")) return true;
  if (part.geometry?.shape === "shell") return true;
  return /\benclosure\b/i.test(part.title) && !cleanRef;
}

function inferUnitPrefix(ref: string, data?: Record<string, unknown>, title?: string): string | null {
  const explicit = typeof data?.unitPrefix === "string" ? data.unitPrefix.trim().toUpperCase() : "";
  if (explicit) return explicit;
  const refMatch = /^([A-Z])-[A-Za-z0-9]+$/i.exec(ref.trim());
  if (refMatch) return refMatch[1].toUpperCase();
  const titleMatch = /^\[Unit\s+([A-Z0-9]+)\]/i.exec((title ?? "").trim());
  if (titleMatch) return titleMatch[1].toUpperCase();
  return null;
}

function inferBoardIdFromPart(part: Part): string | null {
  const d = part.item.data ?? {};
  if (typeof d.boardId === "string" && d.boardId.trim()) return d.boardId.trim();
  const hsId = typeof d.hardwareStudioId === "string" ? d.hardwareStudioId.replace(/^[A-Z]-/i, "").trim() : "";
  if (hsId && /^(xiao_|esp32|microbit|rpi|arduino)/i.test(hsId)) return hsId.toLowerCase();
  const hay = `${part.title} ${part.spec} ${String(d.library ?? "")}`.toLowerCase();
  if (hay.includes("xiao") && hay.includes("mg24")) return "xiao_mg24_sense";
  if (hay.includes("xiao") && (hay.includes("nrf52840") || hay.includes("nrf52"))) return "xiao_nrf52840";
  if (hay.includes("xiao") && hay.includes("esp32s3")) return "xiao_esp32s3";
  if (hay.includes("esp32-s3")) return "esp32-s3-devkitc-1";
  if (hay.includes("pico")) return "raspberry-pi-pico";
  if (hay.includes("arduino nano")) return "arduino-nano";
  return null;
}

function inferConnection(part: Part, footprint: HardwareFootprint | null): TerminationKind {
  const raw = typeof part.item.data?.connection === "string" ? part.item.data.connection.trim().toLowerCase() : "";
  if ((TERMINATION_KINDS as readonly string[]).includes(raw)) {
    return raw as TerminationKind;
  }
  if (footprint) return footprint.defaultConnection;
  const hay = `${part.title} ${part.spec} ${String(part.item.data?.accessoryId ?? "")}`.toLowerCase();
  if (hay.includes("jst-ph") || hay.includes("jst_ph") || hay.includes("jst ph") || hay.includes("lipo")) {
    return "jst-ph";
  }
  if (hay.includes("jst-xh") || hay.includes("jst_xh")) return "jst-xh";
  if (hay.includes("dupont")) return "dupont";
  if (hay.includes("molex")) return "molex-kk";
  if (hay.includes("screw terminal")) return "screw";
  return "solder";
}

function inferPartRole(part: Part, footprint: HardwareFootprint | null, isHub: boolean): AssemblyPartSpec["role"] {
  if (isEnclosurePart(part)) return "enclosure";
  if (isHub || footprint?.category === "mcu") return "mcu";
  const kind = String(part.item.data?.kind ?? "").toLowerCase();
  if (footprint?.category === "battery" || kind === "battery" || kind === "regulator") return "power";
  if (footprint?.category === "resistor" || kind === "resistor" || kind === "capacitor") return "passive";
  if (footprint?.category === "sensor" || footprint?.category === "imu" || kind === "sensor") return "sensor";
  if (footprint?.category === "speaker" || kind === "speaker" || kind === "motor") return "actuator";
  return "module";
}

function inferCurrentMa(part: Part): number | null {
  const raw = part.item.data?.currentMa;
  const parsed = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? round2(parsed) : null;
}

function normalizeWireColor(rawColor: string | undefined, fallbackName: string, netClass: NetClass): { name: string; hex: string } {
  const cleaned = (rawColor ?? "").trim().toLowerCase();
  if (cleaned && COLOUR_SWATCH[cleaned]) {
    return { name: cleaned, hex: COLOUR_SWATCH[cleaned] };
  }
  if (cleaned === "gray") {
    return { name: "grey", hex: COLOUR_SWATCH.grey };
  }
  const fb = fallbackName.trim().toLowerCase();
  if (COLOUR_SWATCH[fb]) {
    return { name: fb, hex: COLOUR_SWATCH[fb] };
  }
  if (fb === "any pair") {
    return { name: "white", hex: COLOUR_SWATCH.white };
  }
  return { name: fb || "blue", hex: NET_COLOR[netClass] };
}

function buildPartPins(
  part: Part,
  ownPins: PinRow[],
  footprint: HardwareFootprint,
  dimsMm: Vec3,
  worldPosMm: Vec3,
  rotationDeg: Vec3,
  wiredPinNames: string[]
): Record<string, PinPad3D> {
  const isXiao = footprint.id.startsWith("xiao_");
  const sx = isXiao ? 1 : dimsMm[0] / Math.max(1, footprint.dimsMm[0]);
  const sy = dimsMm[1] / Math.max(0.5, footprint.dimsMm[1]);
  const sz = isXiao ? 1 : dimsMm[2] / Math.max(1, footprint.dimsMm[2]);

  const toWorld = (local: Vec3): Vec3 => addVec3(worldPosMm, rotatePoint(local, rotationDeg));
  const pins: Record<string, PinPad3D> = {};

  // 1. Canonical footprint pins
  for (const [key, pad] of Object.entries(footprint.pins)) {
    const localPosMm: Vec3 = [
      round2(pad.localPosMm[0] * sx),
      round2(pad.localPosMm[1] * sy),
      round2(pad.localPosMm[2] * sz),
    ];
    pins[key] = {
      ...pad,
      localPosMm,
      worldPosMm: toWorld(localPosMm),
    };
  }

  // 2. Shipwright pinPoints (own DB pin rows or Shipwright library pins)
  if (part.geometry) {
    const swPoints = pinPoints(part.item, ownPins, part.geometry);
    for (const sp of swPoints) {
      if (pins[sp.name]) continue;
      const localPosMm = roundVec3(sp.pos);
      const ownRow = ownPins.find((r) => r.name === sp.name);
      const side = ownRow?.side === "bottom" ? "bottom" : "top";
      pins[sp.name] = {
        name: sp.name,
        silkLabel: sp.name,
        localPosMm: side === "bottom" ? [localPosMm[0], round2(-dimsMm[1] / 2), localPosMm[2]] : localPosMm,
        worldPosMm: toWorld(
          side === "bottom" ? [localPosMm[0], round2(-dimsMm[1] / 2), localPosMm[2]] : localPosMm
        ),
        side,
        padKind: "generic",
      };
    }
  }

  // 3. Ensure every wired pin resolves cleanly (via alias or fallback pad)
  const missingWired = wiredPinNames.filter((name) => {
    if (!name) return false;
    if (pins[name]) return false;
    const aliased = resolvePinPad(footprint, name);
    if (aliased && pins[aliased.name]) {
      pins[name] = { ...pins[aliased.name], name };
      return false;
    }
    return true;
  });

  if (missingWired.length > 0) {
    const fallback = buildParametricFootprint(
      `${footprint.id}_extra`,
      part.title,
      dimsMm,
      missingWired
    );
    for (const name of missingWired) {
      const pad = fallback.pins[name];
      if (!pad) continue;
      pins[name] = {
        ...pad,
        worldPosMm: toWorld(pad.localPosMm),
      };
    }
  }

  return pins;
}

function buildWirePath(
  wire: Wire,
  fromWorld: Vec3,
  toWorld: Vec3,
  centerOffset: Vec3,
  clearanceY: number
): Vec3[] {
  if (wire.routed?.path && wire.routed.path.length >= 2) {
    return wire.routed.path.map((pt) => subVec3(roundVec3(pt), centerOffset));
  }
  const liftY = round2(Math.max(fromWorld[1], toWorld[1], clearanceY) + 4);
  const fromLift: Vec3 = [fromWorld[0], liftY, fromWorld[2]];
  const toLift: Vec3 = [toWorld[0], liftY, toWorld[2]];
  const midX = round2((fromWorld[0] + toWorld[0]) / 2);
  const mid1: Vec3 = [midX, liftY, fromWorld[2]];
  const mid2: Vec3 = [midX, liftY, toWorld[2]];

  const pts: Vec3[] = [fromWorld, fromLift];
  if (Math.hypot(mid1[0] - fromLift[0], mid1[2] - fromLift[2]) > 0.5) pts.push(mid1);
  if (Math.hypot(mid2[0] - mid1[0], mid2[2] - mid1[2]) > 0.5) pts.push(mid2);
  if (Math.hypot(toLift[0] - pts[pts.length - 1][0], toLift[2] - pts[pts.length - 1][2]) > 0.5) pts.push(toLift);
  pts.push(toWorld);
  return pts;
}

function cleanUnitSuffix(raw: string, unitId: string): string {
  let s = raw
    .replace(/^\[Unit\s+[A-Z0-9]+\]\s*/i, "")
    .replace(/\s*Enclosure\s*$/i, "")
    .trim();
  const unitMarker = new RegExp(`(?:^|.*?[—–\\-|])\\s*Unit\\s*${unitId}\\s*[:—–\\-]?\\s*`, "i");
  const afterUnit = s.replace(unitMarker, "").trim();
  if (afterUnit && afterUnit.length < s.length) s = afterUnit;
  return s.trim();
}

function resolveUnitLabel(
  unitId: string,
  unitParts: Part[],
  hsProjects: readonly MicrobitProject[] | undefined,
  projectName: string
): string {
  if (unitId === "main") {
    return projectName ? `Main Unit — ${projectName}` : "Main Unit";
  }
  if (hsProjects?.length) {
    const matched = hsProjects.find((p) => {
      const lbl = p.product_family?.unit_label ?? p.name;
      return new RegExp(`\\bunit\\s*${unitId}\\b`, "i").test(lbl);
    });
    if (matched) {
      const suffix = cleanUnitSuffix(matched.name, unitId);
      return suffix ? `Unit ${unitId} — ${suffix}` : `Unit ${unitId}`;
    }
  }
  const enc = unitParts.find(isEnclosurePart);
  if (enc) {
    const stripped = cleanUnitSuffix(enc.title, unitId);
    if (stripped) {
      return `Unit ${unitId} — ${stripped}`;
    }
  }
  return `Unit ${unitId}`;
}

function makeUnitPlan(params: {
  unitId: string;
  unitParts: Part[];
  unitWires: Wire[];
  pinsByItemMap: Map<number, PinRow[]>;
  projectName: string;
  enclosureItem: Item | undefined;
  hsProjects: readonly MicrobitProject[] | undefined;
  routingFactor: number;
  allowanceMm: number;
}): AssemblyUnitPlan {
  const {
    unitId,
    unitParts,
    unitWires,
    pinsByItemMap,
    projectName,
    enclosureItem,
    hsProjects,
    routingFactor,
    allowanceMm,
  } = params;

  const encPart = unitParts.find(isEnclosurePart) ?? null;
  const elecParts = unitParts.filter((p) => !isEnclosurePart(p));

  // Center unit around X=0, Z=0 (preserving floor-relative Y) so Unit A / Unit B frame cleanly.
  let centerOffsetMm: Vec3 = [0, 0, 0];
  if (encPart?.geometry) {
    centerOffsetMm = [round2(encPart.geometry.pos[0]), 0, round2(encPart.geometry.pos[2])];
  } else {
    const positioned = elecParts.filter((p) => p.geometry);
    if (positioned.length > 0) {
      const xs = positioned.map((p) => p.geometry!.pos[0]);
      const zs = positioned.map((p) => p.geometry!.pos[2]);
      centerOffsetMm = [
        round2((Math.min(...xs) + Math.max(...xs)) / 2),
        0,
        round2((Math.min(...zs) + Math.max(...zs)) / 2),
      ];
    }
  }

  // Detect hub MCU ref
  const hubFromWires = hubRef(unitWires);
  const hubPart =
    elecParts.find((p) => p.ref === hubFromWires) ??
    elecParts.find((p) => p.ref.replace(/^[A-Z]-/i, "").toUpperCase() === "U1") ??
    elecParts[0] ??
    null;

  // Build parts with canonical footprints and world-space pin coordinates
  const assembledParts: AssemblyPartSpec[] = [];
  const footprintByRef = new Map<string, HardwareFootprint>();

  for (const part of elecParts) {
    const isHub = hubPart?.ref === part.ref;
    const d = part.item.data ?? {};
    const boardId = inferBoardIdFromPart(part);
    const libraryId = typeof d.library === "string" && d.library.trim() ? d.library.trim() : null;
    const accessoryId = typeof d.accessoryId === "string" && d.accessoryId.trim() ? d.accessoryId.trim() : null;
    const rawExtent: Vec3 = part.geometry ? roundVec3(bodyExtent(part.geometry)) : [20, 4, 16];

    const canonicalId = resolveFootprintId({
      boardId,
      libraryId,
      accessoryId,
      hardwareStudioId: typeof d.hardwareStudioId === "string" ? d.hardwareStudioId : null,
      title: part.title,
      body: part.spec,
      kind: typeof d.kind === "string" ? d.kind : null,
      dimsMm: rawExtent,
    });

    const wiredPinsForPart = [
      ...new Set(
        unitWires.flatMap((w) => {
          const out: string[] = [];
          if (w.from === part.ref && w.fromPin) out.push(w.fromPin);
          if (w.to === part.ref && w.toPin) out.push(w.toPin);
          return out;
        })
      ),
    ];

    const footprint =
      (canonicalId ? getHardwareFootprint(canonicalId) : null) ??
      buildParametricFootprint(
        `generic_${part.ref.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        part.title,
        rawExtent,
        [...part.pins, ...wiredPinsForPart]
      );

    footprintByRef.set(part.ref, footprint);

    // Canonical XIAO axis enforcement: w(X)=17.8 mm, d(Z)=21.0 mm regardless of legacy swapped dims.
    const dimsMm: Vec3 = footprint.id.startsWith("xiao_")
      ? [footprint.dimsMm[0], part.geometry ? round2(rawExtent[1]) : footprint.dimsMm[1], footprint.dimsMm[2]]
      : part.geometry
        ? rawExtent
        : [...footprint.dimsMm];

    const rawPos: Vec3 = part.geometry ? roundVec3(part.geometry.pos) : [0, round2(dimsMm[1] / 2), 0];
    const worldPosMm = subVec3(rawPos, centerOffsetMm);
    const rotationDeg: Vec3 = part.geometry?.rotation ? roundVec3(part.geometry.rotation) : [0, 0, 0];
    const ownPins = pinsByItemMap.get(part.item.id) ?? [];

    const pins = buildPartPins(
      part,
      ownPins,
      footprint,
      dimsMm,
      worldPosMm,
      rotationDeg,
      wiredPinsForPart
    );

    assembledParts.push({
      itemId: part.item.id,
      ref: part.ref,
      title: part.title.replace(/^\[Unit\s+[A-Z0-9]+\]\s*/i, "").trim() || part.title,
      role: inferPartRole(part, footprint, isHub),
      footprintId: footprint.id,
      libraryId,
      boardId,
      accessoryId,
      connection: inferConnection(part, footprint),
      dimsMm,
      worldPosMm,
      rotationDeg,
      pins,
      isHub,
      currentMa: inferCurrentMa(part),
      status: part.item.status,
      ...(footprint.resistorBands ? { resistorBands: footprint.resistorBands } : {}),
    });
  }

  // Enclosure mesh + bounds
  let enclosureMesh: EnclosureMeshSpec | null = null;
  let enclosureBoundsMm: FocusBoxMm;

  if (encPart?.geometry) {
    const dimsMm = roundVec3(bodyExtent(encPart.geometry));
    const worldPosMm = subVec3(roundVec3(encPart.geometry.pos), centerOffsetMm);
    enclosureMesh = {
      ref: encPart.ref,
      stlFileId: encPart.geometry.file?.id ?? null,
      stlFileName: encPart.geometry.file?.name ?? null,
      glbUrl: null,
      dimsMm,
      worldPosMm,
      parametric: (enclosureItem?.data?.params as Record<string, unknown> | undefined) ?? null,
    };
    enclosureBoundsMm = boxForPart(worldPosMm, dimsMm, 4);
  } else {
    const corners: Vec3[] = assembledParts.flatMap((p) => [
      [p.worldPosMm[0] - p.dimsMm[0] / 2, p.worldPosMm[1] - p.dimsMm[1] / 2, p.worldPosMm[2] - p.dimsMm[2] / 2],
      [p.worldPosMm[0] + p.dimsMm[0] / 2, p.worldPosMm[1] + p.dimsMm[1] / 2, p.worldPosMm[2] + p.dimsMm[2] / 2],
    ]);
    enclosureBoundsMm = boxFromPoints(corners, 10);
  }

  // Derive build-sheet cut list, specs, and shared joint counts via existing Shipwright pure modules
  const unitPartMap = new Map<string, PartLite>(unitParts.map((p) => [p.ref, p]));
  const seqSteps: Step[] = sequence(unitWires);
  const allUnitPins = unitParts.flatMap((p) => pinsByItemMap.get(p.item.id) ?? []);
  const cuts = cutList(seqSteps, unitPartMap, routingFactor, allowanceMm, allUnitPins);
  const specs = specRows(seqSteps, unitPartMap, routingFactor, allowanceMm, DEFAULT_STRIP);
  const conns = connectionsByPart(seqSteps);

  const cutByWireId = new Map(cuts.map((c) => [c.wire.item.id, c]));
  const specByWireId = new Map(specs.map((s) => [s.wire.item.id, s]));
  const jointCountOf = (ref: string, pin: string): number => {
    const pc = conns.find((c) => c.ref === ref);
    const row = pc?.rows.find((r) => r.pin === pin);
    return row?.joint ?? 1;
  };

  // Order wire steps in safe bench order: ground -> power -> signal -> audio, then build-sheet step order
  const orderedWireSteps = [...seqSteps].sort(
    (a, b) =>
      ASSEMBLY_NET_CLASS_ORDER[a.wire.netClass] - ASSEMBLY_NET_CLASS_ORDER[b.wire.netClass] ||
      a.n - b.n
  );

  const partSpecByRef = new Map(assembledParts.map((p) => [p.ref, p]));
  const steps: AssemblyStepSpec[] = [];
  let stepIndex = 1;

  // Phase 1: Prep step
  const prepTools = ["Flush wire cutters", "Wire strippers (22–30 AWG)", "Digital multimeter (continuity)"];
  const hasSolderPart = assembledParts.some((p) => p.connection === "solder");
  if (hasSolderPart) {
    prepTools.unshift("Temperature-controlled soldering iron + brass tip cleaner", "Lead-free or 63/37 rosin-core solder + fume extractor");
  }
  const hasUl4200a = assembledParts.some((p) => footprintByRef.get(p.ref)?.requiresUl4200aScrew);
  if (hasUl4200a) {
    prepTools.push("PH0 screwdriver for M2 captive coin-cell screw");
  }

  const unitLabel = resolveUnitLabel(unitId, unitParts, hsProjects, projectName);
  const prepStep: PrepStepSpec = {
    id: `${unitId}:prep`,
    index: stepIndex++,
    unitId,
    kind: "prep",
    title: `Bench prep — ${unitLabel}`,
    summary: `Stage ${assembledParts.length} components and ${unitWires.length} wires before heating the iron.`,
    focusBoxMm: enclosureBoundsMm,
    defaultDurationSec: 5.0,
    narrationCueText: `Welcome to the guided assembly for ${unitLabel}. Confirm all ${assembledParts.length} parts are on your mat and keep all power sources disconnected until continuity checks pass.`,
    checkText: "Power disconnected; all parts and cut wires staged on ESD-safe mat",
    checklist: [
      `Verify ${assembledParts.length} hardware modules and ${unitWires.length} cut wires are staged`,
      "Confirm all batteries and USB-C cables are disconnected",
      ...(hasSolderPart ? ["Set soldering iron temperature and turn on fume extraction"] : []),
    ],
    toolsRequired: prepTools,
    wireCount: unitWires.length,
    partCount: assembledParts.length,
  };
  steps.push(prepStep);

  // Phase 2: Place parts (MCU hub first, then modules in deterministic order)
  const sortedPlaceParts = [...assembledParts].sort((a, b) => {
    if (a.isHub !== b.isHub) return a.isHub ? -1 : 1;
    return a.ref.localeCompare(b.ref, undefined, { numeric: true });
  });

  for (const part of sortedPlaceParts) {
    const fp = footprintByRef.get(part.ref);
    const orientationHint = fp?.usbEdge === "-z"
      ? "Orient the USB-C port facing the top (-Z) cutout edge."
      : fp?.resistorBands
        ? "Non-polarized axial component — either orientation works."
        : undefined;

    const placeStep: PlacePartStepSpec = {
      id: `${unitId}:place:${part.ref}`,
      index: stepIndex++,
      unitId,
      kind: "place_part",
      title: `Place ${part.ref} — ${part.title}`,
      summary: `Position ${part.title} (${part.ref}) inside the enclosure cavity.`,
      focusBoxMm: boxForPart(part.worldPosMm, part.dimsMm, 8),
      defaultDurationSec: 4.0,
      narrationCueText: `Place ${part.ref}, ${part.title}, into its mounting position.${orientationHint ? ` ${orientationHint}` : ""}`,
      checkText: `${part.ref} seated flat with pins accessible from above`,
      partRef: part.ref,
      partTitle: part.title,
      footprintId: part.footprintId,
      targetPosMm: part.worldPosMm,
      rotationDeg: part.rotationDeg,
      ...(orientationHint ? { orientationHint } : {}),
    };
    steps.push(placeStep);
  }

  // Phase 3: Wiring steps (ground -> power -> signal -> audio)
  let totalWireLengthMm = 0;
  for (const seqStep of orderedWireSteps) {
    const wire = seqStep.wire;
    const cut = cutByWireId.get(wire.item.id);
    const spec = specByWireId.get(wire.item.id);

    const fromPart = partSpecByRef.get(wire.from);
    const toPart = partSpecByRef.get(wire.to);
    const fromFp = footprintByRef.get(wire.from);
    const toFp = footprintByRef.get(wire.to);

    const fromPad =
      fromPart?.pins[wire.fromPin] ??
      (fromFp ? resolvePinPad(fromFp, wire.fromPin) : null);
    const toPad =
      toPart?.pins[wire.toPin] ??
      (toFp ? resolvePinPad(toFp, wire.toPin) : null);

    const fromWorld: Vec3 =
      fromPad?.worldPosMm ??
      fromPart?.worldPosMm ??
      [0, 4, 0];
    const toWorld: Vec3 =
      toPad?.worldPosMm ??
      toPart?.worldPosMm ??
      [15, 4, 0];

    const fromPadSide = fromPad?.side ?? "top";
    const toPadSide = toPad?.side ?? "top";
    const involvesBottomPad = fromPadSide === "bottom" || toPadSide === "bottom";

    const terminationFrom = fromPart?.connection ?? "solder";
    const terminationTo = toPart?.connection ?? "solder";

    const bothPlug = PLUG_CONNECTIONS.has(terminationFrom) && PLUG_CONNECTIONS.has(terminationTo);
    const jstNonSolder =
      (terminationFrom === "jst-ph" || terminationTo === "jst-ph") &&
      fromPad?.padKind !== "solder_pad" &&
      fromPad?.padKind !== "castellated" &&
      toPad?.padKind !== "solder_pad" &&
      toPad?.padKind !== "castellated";
    const wireKind: "wire_solder" | "wire_connect" = bothPlug || jstNonSolder ? "wire_connect" : "wire_solder";

    const rawColour = typeof wire.item.data?.colour === "string" ? wire.item.data.colour : undefined;
    const colour = normalizeWireColor(rawColour ?? spec?.colour, cut?.colour ?? "blue", wire.netClass);

    const lengthObj = cut?.length ?? spec?.length ?? null;
    const cutLengthMm = lengthObj ? lengthObj.mm : null;
    const lengthSource: "routed" | "estimate" | "unknown" = lengthObj ? lengthObj.source : "unknown";
    if (cutLengthMm !== null) totalWireLengthMm += cutLengthMm;

    const awg = spec?.gauge.awg ?? null;
    const awgLabel = spec?.gauge.awg ? `${spec.gauge.awg} AWG` : "26 AWG";
    const stripFromMm = spec?.stripFrom ?? DEFAULT_STRIP[terminationFrom] ?? null;
    const stripToMm = spec?.stripTo ?? DEFAULT_STRIP[terminationTo] ?? null;

    const clearanceY = Math.max(
      fromPart ? fromPart.worldPosMm[1] + fromPart.dimsMm[1] / 2 : 4,
      toPart ? toPart.worldPosMm[1] + toPart.dimsMm[1] / 2 : 4
    );
    const pathMm = buildWirePath(wire, fromWorld, toWorld, centerOffsetMm, clearanceY);
    const focusBoxMm = boxFromPoints([fromWorld, toWorld, ...pathMm], 8);

    const verb = wireKind === "wire_connect" ? "Connect" : "Solder";
    const lenClause = cutLengthMm !== null ? `, ${cutLengthMm} mm` : "";
    const wireStepBase = {
      id: `${unitId}:wire:${wire.item.id || seqStep.n}`,
      index: stepIndex++,
      unitId,
      title: `${verb} ${wire.from}.${wire.fromPin} → ${wire.to}.${wire.toPin}`,
      summary: `${colour.name} ${awgLabel}${lenClause} (${wire.netClass}${wire.net ? ` · ${wire.net}` : ""})`,
      focusBoxMm,
      defaultDurationSec: wireKind === "wire_connect" ? 4.5 : 5.5,
      narrationCueText: `${verb} a ${colour.name} ${awgLabel} wire${lenClause} from ${wire.from} pin ${wire.fromPin} to ${wire.to} pin ${wire.toPin}. ${CHECK_TEXT[wire.netClass]}.`,
      checkText: CHECK_TEXT[wire.netClass],
      involvesBottomPad,
      wireItemId: wire.item.id,
      wireOrder: wire.order || seqStep.n,
      fromRef: wire.from,
      fromPin: wire.fromPin,
      fromPadSide,
      toRef: wire.to,
      toPin: wire.toPin,
      toPadSide,
      net: wire.net,
      netClass: wire.netClass,
      wireColorName: colour.name,
      wireColorHex: colour.hex,
      awg,
      awgLabel,
      cutLengthMm,
      lengthSource,
      stripFromMm,
      stripToMm,
      terminationFrom,
      terminationTo,
      pathMm,
      sharedJointFrom: jointCountOf(wire.from, wire.fromPin),
      sharedJointTo: jointCountOf(wire.to, wire.toPin),
      wireStatus: wire.status,
    };

    const wireStep: WireSolderStepSpec | WireConnectStepSpec =
      wireKind === "wire_connect"
        ? { ...wireStepBase, kind: "wire_connect" }
        : { ...wireStepBase, kind: "wire_solder" };
    steps.push(wireStep);
  }

  // Phase 4: Pre-power continuity & rail checks (reusing Shipwright `beforePower()`)
  const powerChecks = beforePower(unitWires);
  const checkPowerStep: CheckPowerStepSpec = {
    id: `${unitId}:check_power`,
    index: stepIndex++,
    unitId,
    kind: "check_power",
    title: "Pre-power multimeter check",
    summary: "Verify ground continuity and zero shorts between 3V3 and GND before applying power.",
    focusBoxMm: enclosureBoundsMm,
    defaultDurationSec: 5.5,
    narrationCueText:
      "Stop before connecting power. Use a multimeter in continuity mode to verify every ground connection and confirm there is no short circuit between 3V3 and GND.",
    checkText: "No 3V3-to-GND short; every power and ground rail verified",
    checks: powerChecks,
  };
  steps.push(checkPowerStep);

  // Phase 5: Close enclosure
  const closeStep: CloseEnclosureStepSpec = {
    id: `${unitId}:close`,
    index: stepIndex++,
    unitId,
    kind: "close_enclosure",
    title: "Close enclosure & secure fasteners",
    summary: hasUl4200a
      ? "Seat the lid over the routed harness and tighten the UL 4200A M2 captive retention screw."
      : "Tuck wires clear of standoffs, lower the enclosure lid, and secure fasteners.",
    focusBoxMm: enclosureBoundsMm,
    defaultDurationSec: 4.5,
    narrationCueText: hasUl4200a
      ? "Route all wires away from screw bosses, lower the enclosure lid, and tighten the M2 captive coin-cell retention screw until snug to meet UL 4200A safety requirements."
      : "Tuck all wires cleanly inside the cavity without pinching insulation, lower the enclosure lid, and secure the fasteners.",
    checkText: hasUl4200a
      ? "Lid flush, no pinched wires, M2 UL 4200A screw fully seated"
      : "Lid flush with zero pinched wires and clean USB-C port alignment",
    enclosureRef: encPart?.ref ?? null,
    fastenerNote: hasUl4200a
      ? "M2 captive coin-cell retention screw (UL 4200A)"
      : "M2 enclosure fasteners / snap-fit perimeter",
    requiresUl4200aScrew: hasUl4200a,
  };
  steps.push(closeStep);

  const estimatedDurationSec = round2(steps.reduce((acc, s) => acc + s.defaultDurationSec, 0));
  const primaryBoardId = assembledParts.find((p) => p.isHub)?.boardId ?? assembledParts.find((p) => p.boardId)?.boardId ?? null;

  return {
    unitId,
    label: unitLabel,
    boardId: primaryBoardId,
    centerOffsetMm,
    enclosureBoundsMm,
    enclosureMesh,
    parts: assembledParts,
    steps,
    totals: {
      partCount: assembledParts.length,
      wireCount: unitWires.length,
      totalWireLengthMm: round2(totalWireLengthMm),
      estimatedDurationSec,
    },
  };
}

/**
 * Builds a complete, centered, multi-unit `AssemblyPlan` purely from Shipwright Postgres rows
 * (and optional Hardware Studio context).
 *
 * Automatically splits multi-unit `A-*` / `B-*` concepts (such as Baggage Claims Pro Duo) into
 * separate centered `AssemblyUnitPlan` entries and infers missing metadata on legacy materialized
 * rows without requiring re-sync.
 *
 * @param input - Shipwright project ID, items (`design/bom`, `design/wiring`, `design/enclosure`),
 *   optional pin rows, enclosure files, and optional Hardware Studio metadata.
 * @returns Validated `AssemblyPlan` with per-unit centered parts, 3D pin pads, wire paths, and ordered steps.
 */
export function buildAssemblyPlan(input: BuildAssemblyPlanInput): AssemblyPlan {
  const routingFactor = input.routingFactor ?? DEFAULT_ROUTING;
  const allowanceMm = input.allowanceMm ?? DEFAULT_ALLOWANCE;
  const bomItems = input.items.filter((r) => r.section === "design/bom");
  const wireItems = input.items.filter((r) => r.section === "design/wiring");
  const enclosureItem = input.items.find((r) => r.section === "design/enclosure");

  const allPartsMap = partsByRef(bomItems);
  const allParts = [...allPartsMap.values()];
  const allWires = readWires(wireItems);
  const pinsByItemMap = pinsByItem(input.pins ?? []);

  // Partition parts and wires by inferred unit prefix ("A", "B", ...) or fallback to "main"
  const explicitPrefixes = new Set<string>();
  for (const part of allParts) {
    const pfx = inferUnitPrefix(part.ref, part.item.data, part.title);
    if (pfx) explicitPrefixes.add(pfx);
  }
  for (const wire of allWires) {
    const pFrom = inferUnitPrefix(wire.from, wire.item.data);
    const pTo = inferUnitPrefix(wire.to, wire.item.data);
    if (pFrom) explicitPrefixes.add(pFrom);
    if (pTo) explicitPrefixes.add(pTo);
  }

  const unitIds = explicitPrefixes.size > 0 ? [...explicitPrefixes].sort() : ["main"];
  const units: AssemblyUnitPlan[] = [];

  for (const unitId of unitIds) {
    const unitParts =
      unitId === "main"
        ? allParts
        : allParts.filter((p) => {
            const pfx = inferUnitPrefix(p.ref, p.item.data, p.title);
            return pfx === unitId;
          });

    const unitPartRefs = new Set(unitParts.map((p) => p.ref));
    const unitWires =
      unitId === "main"
        ? allWires
        : allWires.filter((w) => {
            const pFrom = inferUnitPrefix(w.from, w.item.data);
            const pTo = inferUnitPrefix(w.to, w.item.data);
            return pFrom === unitId || pTo === unitId || unitPartRefs.has(w.from) || unitPartRefs.has(w.to);
          });

    if (unitParts.length === 0 && unitWires.length === 0) continue;

    units.push(
      makeUnitPlan({
        unitId,
        unitParts,
        unitWires,
        pinsByItemMap,
        projectName: input.projectName ?? "",
        enclosureItem,
        hsProjects: input.hardwareStudio?.projects,
        routingFactor,
        allowanceMm,
      })
    );
  }

  const designFingerprint = computeDesignFingerprint({
    items: input.items,
    pins: input.pins,
    enclosureFileSha256s: input.enclosureFiles?.map((f) => f.sha256).filter((s): s is string => Boolean(s)),
  });

  return {
    projectId: input.projectId,
    projectName: input.projectName ?? "",
    designFingerprint,
    units,
  };
}
