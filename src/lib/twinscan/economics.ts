/**
 * Pure browser-safe helpers for TwinScan `hardware.envelope/v2` economics rollups
 * and project-link storage keys.
 */
import type { HardwareEnvelopeSkuTier, HardwareEnvelopeUnit, HardwareEnvelopeV2 } from "./client";

/** Default fallback when no custom link is stored for a concept (empty to prevent cross-concept bleed). */
const DEFAULT_TWINSCAN_PROJECT_ID = "";

/** Per-unit economics summary derived from a `hardware.envelope/v2` payload. */
interface TwinscanUnitRollup {
  unitId: string;
  projectId: string;
  name: string;
  boardId: string;
  outerDimsMm: number[];
  bomItemCount: number;
  prototypeBomUsd: number;
  filamentGrams: number;
  filamentCostUsd: number;
  totalPrototypeUnitUsd: number;
  ercOk: boolean;
  collisionCount: number;
  fbaSmallStandardCompliant: boolean;
  toolheadMap: Record<string, string>;
}

/** Family-level prototype BOM + Snapmaker U1 filament economics summary. */
export interface TwinscanEconomicsSummary {
  familyId: string;
  familyName: string;
  revisionSeq: number;
  revisionSource: string;
  recommendedPrinter: string;
  totalPrototypeBomUsd: number;
  totalFilamentGrams: number;
  totalFilamentCostUsd: number;
  totalPrototypeCostUsd: number;
  allErcOk: boolean;
  totalCollisions: number;
  units: TwinscanUnitRollup[];
  skuLadder: HardwareEnvelopeSkuTier[];
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/**
 * Computes the `localStorage` key storing a Shipwright concept's linked TwinScan project ID.
 *
 * @param shipwrightProjectId - Shipwright concept identifier.
 * @returns Stable storage key string.
 */
function twinscanLinkStorageKey(shipwrightProjectId: string): string {
  return `shipwright.twinscan.project.${shipwrightProjectId}`;
}

/**
 * Reads a Shipwright concept's linked TwinScan project ID from browser storage, falling back
 * to `DEFAULT_TWINSCAN_PROJECT_ID`.
 *
 * @param shipwrightProjectId - Shipwright concept identifier.
 * @returns TwinScan project identifier.
 */
export function readLinkedTwinscanProjectId(shipwrightProjectId: string): string {
  if (typeof window === "undefined") return DEFAULT_TWINSCAN_PROJECT_ID;
  try {
    const saved = window.localStorage.getItem(twinscanLinkStorageKey(shipwrightProjectId));
    return saved && saved.trim() ? saved.trim() : DEFAULT_TWINSCAN_PROJECT_ID;
  } catch {
    return DEFAULT_TWINSCAN_PROJECT_ID;
  }
}

/**
 * Persists a Shipwright concept's linked TwinScan project ID in browser storage.
 *
 * @param shipwrightProjectId - Shipwright concept identifier.
 * @param twinscanProjectId - TwinScan Studio project identifier.
 */
export function writeLinkedTwinscanProjectId(shipwrightProjectId: string, twinscanProjectId: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = twinscanProjectId.trim();
    if (trimmed) window.localStorage.setItem(twinscanLinkStorageKey(shipwrightProjectId), trimmed);
    else window.localStorage.removeItem(twinscanLinkStorageKey(shipwrightProjectId));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

/**
 * Aggregates live prototype BOM and Snapmaker U1 filament costs from a `hardware.envelope/v2` payload.
 *
 * @param envelope - Canonical `hardware.envelope/v2` payload returned by TwinScan Studio.
 * @returns Normalized family and per-unit prototype cost rollup for Stage 5 Economics.
 */
export function summarizeTwinscanEnvelope(envelope: HardwareEnvelopeV2): TwinscanEconomicsSummary {
  const units: TwinscanUnitRollup[] = (envelope.units ?? []).map((u: HardwareEnvelopeUnit) => {
    const prototypeBomUsd = round2(u.unit_cost_rollup?.prototype_bom_usd ?? 0);
    const filamentCostUsd = round2(u.unit_cost_rollup?.filament_cost_usd ?? u.mechanics?.filament_cost_usd ?? 0);
    const totalPrototypeUnitUsd = round2(
      u.unit_cost_rollup?.total_prototype_unit_usd ?? prototypeBomUsd + filamentCostUsd
    );
    return {
      unitId: u.unit_id,
      projectId: u.project_id,
      name: u.name,
      boardId: u.board_id,
      outerDimsMm: Array.isArray(u.mechanics?.outer_dims_mm) ? u.mechanics.outer_dims_mm : [],
      bomItemCount: Array.isArray(u.bom) ? u.bom.length : 0,
      prototypeBomUsd,
      filamentGrams: round2(u.mechanics?.estimated_filament_g ?? 0),
      filamentCostUsd,
      totalPrototypeUnitUsd,
      ercOk: Boolean(u.erc?.ok ?? true),
      collisionCount: Number(u.mechanics?.collision_count ?? 0),
      fbaSmallStandardCompliant: Boolean(u.unit_cost_rollup?.fba_small_standard_compliant ?? false),
      toolheadMap: u.mechanics?.toolhead_map ?? {},
    };
  });

  const totalPrototypeBomUsd = round2(units.reduce((acc, u) => acc + u.prototypeBomUsd, 0));
  const totalFilamentCostUsd = round2(units.reduce((acc, u) => acc + u.filamentCostUsd, 0));
  const totalFilamentGrams = round2(
    envelope.economics?.total_filament_g ?? units.reduce((acc, u) => acc + u.filamentGrams, 0)
  );
  const totalPrototypeCostUsd = round2(
    envelope.economics?.total_prototype_cost_usd ?? totalPrototypeBomUsd + totalFilamentCostUsd
  );

  return {
    familyId: envelope.family_id,
    familyName: envelope.family_name,
    revisionSeq: Number(envelope.revision?.seq ?? 1),
    revisionSource: envelope.revision?.source ?? "twinscan",
    recommendedPrinter: envelope.economics?.recommended_printer ?? "snapmaker_u1",
    totalPrototypeBomUsd,
    totalFilamentGrams,
    totalFilamentCostUsd,
    totalPrototypeCostUsd,
    allErcOk: units.every((u) => u.ercOk),
    totalCollisions: units.reduce((acc, u) => acc + u.collisionCount, 0),
    units,
    skuLadder: Array.isArray(envelope.economics?.sku_ladder) ? envelope.economics.sku_ladder : [],
  };
}
