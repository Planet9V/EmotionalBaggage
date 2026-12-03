/**
 * Pure Prototype-Ready & Virtual Assembly Readiness Evaluator + Deterministic Design Fingerprint.
 *
 * Bridges Shipwright Stage 3 (`design`) -> Stage 4 (`prototype`), matching `src/lib/process/evaluate.ts`
 * and scoping electrical/wiring blockers strictly to `electronics` concepts (or concepts with wires).
 */
import { createHash } from "node:crypto";
import { partsByRef, readWires } from "@/lib/domain";
import { STAGES } from "@/lib/menu";
import type { PinRow } from "@/lib/parts/pins";
import { enclosureCheck, type GateFacts } from "@/lib/process/computed";
import { processFor } from "@/lib/process/definitions";
import { gatePassed, type ConceptFields, type ProcessState } from "@/lib/process/evaluate";
import { productType } from "@/lib/productTypes";
import type { Item } from "@/lib/types";
import type { AssemblyReadiness, AssemblyReadinessCheck, AssemblyReadinessState } from "./types";

/** Input for deterministic SHA-256 design fingerprinting. */
export interface DesignFingerprintInput {
  items: Item[];
  pins?: PinRow[];
  enclosureFileSha256s?: string[];
  unitId?: string | null;
}

/** Input for evaluating whether a Shipwright concept is ready for Virtual Assembly Video generation. */
export interface EvaluateAssemblyReadinessInput {
  productType?: string | null;
  items: Item[];
  pins?: PinRow[];
  facts?: GateFacts;
  processState?: ProcessState | null;
  concept?: ConceptFields;
  enclosureFileSha256s?: string[];
  unitId?: string | null;
}

function isEnclosurePart(ref: string, data: Record<string, unknown>, title: string): boolean {
  const cleanRef = ref.replace(/^[A-Z]-/i, "").toUpperCase();
  if (cleanRef.startsWith("ENC")) return true;
  if (String(data.kind ?? "").toLowerCase() === "enclosure") return true;
  if (String(data.hardwareStudioId ?? "").toLowerCase().endsWith("enclosure")) return true;
  const geom = data.geometry as { shape?: unknown } | undefined;
  if (geom?.shape === "shell") return true;
  return /\benclosure\b/i.test(title) && cleanRef === "";
}

function inferUnitIdFromRef(ref: string, data?: Record<string, unknown>, title?: string): string | null {
  const explicit = typeof data?.unitPrefix === "string" ? data.unitPrefix.trim().toUpperCase() : "";
  if (explicit) return explicit;
  const refMatch = /^([A-Z])-[A-Za-z0-9]+$/i.exec(ref.trim());
  if (refMatch) return refMatch[1].toUpperCase();
  const titleMatch = /^\[Unit\s+([A-Z0-9]+)\]/i.exec((title ?? "").trim());
  if (titleMatch) return titleMatch[1].toUpperCase();
  return null;
}

function detectUnitIds(items: Item[]): string[] {
  const bom = items.filter((r) => r.section === "design/bom");
  const wires = readWires(items.filter((r) => r.section === "design/wiring"));
  const found = new Set<string>();

  for (const item of bom) {
    const ref = typeof item.data?.ref === "string" ? item.data.ref.trim() : "";
    const unit = inferUnitIdFromRef(ref, item.data, item.title);
    if (unit) found.add(unit);
  }
  for (const w of wires) {
    const uFrom = inferUnitIdFromRef(w.from, w.item.data);
    const uTo = inferUnitIdFromRef(w.to, w.item.data);
    if (uFrom) found.add(uFrom);
    if (uTo) found.add(uTo);
  }

  if (found.size > 0) return [...found].sort();
  return bom.length > 0 || wires.length > 0 ? ["main"] : [];
}

function stageRank(stage: string | null | undefined): number {
  if (!stage) return -1;
  return STAGES.findIndex((s) => s.key === stage);
}

/**
 * Computes a deterministic 64-character SHA-256 hex digest of the concept's physical layout,
 * BOM geometry, wiring topology, pin definitions, and enclosure files.
 *
 * Any change to a wire endpoint, wire route, part position/rotation/size, pin position, or
 * enclosure STL hash produces a distinct fingerprint for reliable staleness detection.
 *
 * @param input - Shipwright items, optional pins, optional enclosure file hashes, and optional unit scope.
 * @returns Lowercase 64-character SHA-256 hex string.
 */
export function computeDesignFingerprint(input: DesignFingerprintInput): string {
  const bom = input.items
    .filter((r) => r.section === "design/bom")
    .map((r) => {
      const d = r.data ?? {};
      return {
        ref: typeof d.ref === "string" ? d.ref.trim() : "",
        title: r.title.trim(),
        library: typeof d.library === "string" ? d.library : "",
        boardId: typeof d.boardId === "string" ? d.boardId : "",
        unitPrefix: typeof d.unitPrefix === "string" ? d.unitPrefix : "",
        connection: typeof d.connection === "string" ? d.connection : "",
        currentMa: d.currentMa ?? null,
        geometry: d.geometry ?? null,
      };
    })
    .sort((a, b) => a.ref.localeCompare(b.ref) || a.title.localeCompare(b.title));

  const wires = readWires(input.items.filter((r) => r.section === "design/wiring"))
    .map((w) => ({
      order: w.order,
      from: w.from,
      fromPin: w.fromPin,
      to: w.to,
      toPin: w.toPin,
      net: w.net,
      netClass: w.netClass,
      colour: typeof w.item.data?.colour === "string" ? w.item.data.colour : "",
      gauge: w.item.data?.gauge ?? null,
      routedLengthMm: w.routed?.lengthMm ?? null,
      routedPath: w.routed?.path ?? null,
    }))
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.from.localeCompare(b.from) ||
        a.fromPin.localeCompare(b.fromPin) ||
        a.to.localeCompare(b.to) ||
        a.toPin.localeCompare(b.toPin)
    );

  const pins = (input.pins ?? [])
    .map((p) => ({
      itemId: p.itemId,
      name: p.name,
      kind: p.kind,
      side: p.side ?? null,
      position: p.position ?? null,
    }))
    .sort((a, b) => a.itemId - b.itemId || a.name.localeCompare(b.name));

  const enclosures = input.items
    .filter((r) => r.section === "design/enclosure")
    .map((r) => ({
      title: r.title,
      enclosureSource: r.data?.enclosureSource ?? null,
      enclosureGenerator: r.data?.enclosureGenerator ?? null,
      authored: r.data?.authored ?? null,
      params: r.data?.params ?? null,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  const fileHashes = [...(input.enclosureFileSha256s ?? [])].filter(Boolean).sort();

  const payload = JSON.stringify({
    v: 1,
    unitId: input.unitId ?? null,
    bom,
    wires,
    pins,
    enclosures,
    fileHashes,
  });

  return createHash("sha256").update(payload).digest("hex");
}

/**
 * Evaluates whether a Shipwright concept is ready for Virtual Assembly & Guided Wiring Video generation.
 *
 * Scoped to `electronics` concepts (or any concept that already defines `design/wiring` rows).
 * Pure `printed` or `physical` concepts without wires return `applicable: false` so non-electronics
 * workflows never see irrelevant wiring or ERC blockers.
 *
 * Required checks:
 * - `assembly.parts-placed`
 * - `assembly.wires-defined`
 * - `assembly.erc-clean`
 * - `assembly.enclosure-ready` (required for `electronics`, advisory for non-electronics with wires)
 *
 * Recommended check:
 * - `assembly.design-gate`
 *
 * @param input - Concept rows, product type, ERC/enclosure facts, and process state.
 * @returns Structured `AssemblyReadiness` verdict, checklist with fix links, warnings, and fingerprint.
 */
export function evaluateAssemblyReadiness(input: EvaluateAssemblyReadinessInput): AssemblyReadiness {
  const ptInfo = productType(input.productType ?? "electronics");
  const pt = ptInfo.key;
  const bomItems = input.items.filter((r) => r.section === "design/bom");
  const wireItems = input.items.filter((r) => r.section === "design/wiring");
  const wires = readWires(wireItems);
  const designFingerprint = computeDesignFingerprint({
    items: input.items,
    pins: input.pins,
    enclosureFileSha256s: input.enclosureFileSha256s,
    unitId: input.unitId,
  });

  const isElectronics = pt === "electronics";
  if (!isElectronics && wires.length === 0) {
    return {
      applicable: false,
      productType: pt,
      state: "not_ready",
      canGenerate: false,
      designFingerprint,
      checks: [],
      warnings: [],
      unitIds: [],
    };
  }

  const byRef = partsByRef(bomItems);
  const electronicParts = [...byRef.values()].filter(
    (p) => !isEnclosurePart(p.ref, p.item.data ?? {}, p.title)
  );
  const wiredRefs = [...new Set(wires.flatMap((w) => [w.from, w.to]))];
  const missingGeometryRefs = wiredRefs.filter((ref) => !byRef.get(ref)?.geometry);
  const placedElectronicCount = electronicParts.filter((p) => Boolean(p.geometry)).length;

  // Check 1: Parts placed with valid 3D geometry
  const partsPlacedMet =
    electronicParts.length >= 2 && placedElectronicCount >= 2 && missingGeometryRefs.length === 0;
  const partsPlacedDetail =
    electronicParts.length < 2
      ? `Only ${electronicParts.length} referenced part${electronicParts.length === 1 ? "" : "s"} in the BOM; at least 2 parts (e.g. MCU + module) are needed.`
      : missingGeometryRefs.length > 0
        ? `Wired parts missing 3D geometry: ${missingGeometryRefs.join(", ")}.`
        : placedElectronicCount < 2
          ? `Only ${placedElectronicCount} of ${electronicParts.length} electronic parts have 3D geometry placed.`
          : `${placedElectronicCount} electronic parts placed with valid 3D geometry.`;

  const partsPlacedCheck: AssemblyReadinessCheck = {
    id: "assembly.parts-placed",
    label: "Parts placed in 3D layout",
    required: true,
    met: partsPlacedMet,
    detail: partsPlacedDetail,
    fixHref: "/s/design/layout",
  };

  // Check 2: Wires defined and endpoints resolve to BOM
  const unresolvedRefs = wiredRefs.filter((ref) => !byRef.has(ref));
  const wiresDefinedMet = wires.length >= 1 && unresolvedRefs.length === 0;
  const wiresDefinedDetail =
    wires.length === 0
      ? "No wires defined in the schematic yet."
      : unresolvedRefs.length > 0
        ? `Wires reference parts missing from BOM: ${unresolvedRefs.join(", ")}.`
        : `${wires.length} wire${wires.length === 1 ? "" : "s"} defined and resolved to BOM parts.`;

  const wiresDefinedCheck: AssemblyReadinessCheck = {
    id: "assembly.wires-defined",
    label: "Wiring connections defined",
    required: true,
    met: wiresDefinedMet,
    detail: wiresDefinedDetail,
    fixHref: "/s/design/schematic",
  };

  // Check 3: ERC clean (0 errors; warnings allowed as narration safety callouts)
  const erc = input.facts?.erc ?? null;
  const ercMet = Boolean(erc && erc.ok && erc.errors === 0);
  const ercDetail = !erc
    ? "Electrical rules check (ERC) has not been evaluated yet."
    : ercMet
      ? erc.warnings > 0
        ? `0 ERC errors (${erc.warnings} warning${erc.warnings === 1 ? "" : "s"} will be surfaced as safety callouts).`
        : "Electrical rules check passed with 0 errors and 0 warnings."
      : `${erc.errors} electrical error${erc.errors === 1 ? "" : "s"} must be resolved before generating the assembly guide.`;

  const ercCheck: AssemblyReadinessCheck = {
    id: "assembly.erc-clean",
    label: "Electrical checks (ERC) error-free",
    required: true,
    met: ercMet,
    detail: ercDetail,
    fixHref: "/s/design/schematic",
  };

  // Check 4: Enclosure ready (enclosureCheck passes OR materialized STL exists)
  const encComputed = enclosureCheck(input.items);
  const hasMaterializedStl = bomItems.some((item) => {
    const g = item.data?.geometry as { file?: { id?: unknown } } | undefined;
    return typeof g?.file?.id === "number" && g.file.id > 0;
  });
  const hasStoredEnclosureFiles =
    (input.facts?.enclosureFiles ?? 0) > 0 || (input.enclosureFileSha256s?.length ?? 0) > 0;
  const enclosureMet = encComputed.met || hasMaterializedStl || hasStoredEnclosureFiles;
  const enclosureDetail = encComputed.met
    ? encComputed.detail
    : hasMaterializedStl
      ? "Materialized CSG enclosure STL is attached to the BOM."
      : hasStoredEnclosureFiles
        ? "Enclosure mesh file is stored for this concept."
        : encComputed.detail;

  const enclosureReadyCheck: AssemblyReadinessCheck = {
    id: "assembly.enclosure-ready",
    label: "Enclosure shell ready",
    required: isElectronics,
    met: enclosureMet,
    detail: enclosureDetail,
    fixHref: "/s/design/enclosure",
  };

  // Check 5: Recommended Design gate / Prototype stage
  const protoRank = stageRank("prototype");
  const curRank = stageRank(input.processState?.stage);
  let designGateMet = curRank >= protoRank && protoRank >= 0;
  if (!designGateMet && input.processState) {
    const def = processFor(pt);
    designGateMet = gatePassed(
      def,
      input.processState,
      "design",
      input.items,
      input.concept ?? {},
      input.facts ?? {}
    ).passed;
  }

  const designGateCheck: AssemblyReadinessCheck = {
    id: "assembly.design-gate",
    label: "Design gate passed or in Prototype stage",
    required: false,
    met: designGateMet,
    detail: designGateMet
      ? "Concept has cleared the Design gate or reached the Prototype stage."
      : "Design gate is not yet cleared; you can still preview and generate an assembly video.",
    fixHref: "/process",
  };

  const checks: AssemblyReadinessCheck[] = [
    partsPlacedCheck,
    wiresDefinedCheck,
    ercCheck,
    enclosureReadyCheck,
    designGateCheck,
  ];

  const requiredMet = checks.filter((c) => c.required).every((c) => c.met);
  const warnings: string[] = [];

  if (requiredMet) {
    if (erc && erc.warnings > 0) {
      warnings.push(
        `Electrical rules check reported ${erc.warnings} warning${erc.warnings === 1 ? "" : "s"} — review highlighted safety callouts.`
      );
    }
    if (!designGateCheck.met) {
      warnings.push("Design stage gate has not been passed yet.");
    }
    const unroutedCount = wires.filter((w) => !w.routed).length;
    if (unroutedCount > 0) {
      warnings.push(
        `${unroutedCount} of ${wires.length} wire${wires.length === 1 ? "" : "s"} use estimated cut lengths (not yet routed through the enclosure).`
      );
    }
  }

  const state: AssemblyReadinessState = !requiredMet
    ? "not_ready"
    : warnings.length > 0
      ? "ready_with_warnings"
      : "ready";

  return {
    applicable: true,
    productType: pt,
    state,
    canGenerate: requiredMet,
    designFingerprint,
    checks,
    warnings,
    unitIds: detectUnitIds(input.items),
  };
}
