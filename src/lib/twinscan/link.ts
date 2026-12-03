import { q } from "@/lib/db";
import { getSetting, setSetting } from "@/lib/settings";

const CONCEPT_LINK_PREFIX = "twinscan.conceptLink.";

/** Summary of the latest materialized Hardware Studio → Shipwright sync for a Concept. */
export interface HardwareMaterializedSummary {
  bomCount: number;
  wireCount: number;
  enclosureSynced: boolean;
  stlFileId?: number | null;
  stlFileName?: string | null;
  threeMfFileId?: number | null;
  threeMfFileName?: string | null;
  boardId?: string | null;
  boardName?: string | null;
  filamentCostUsd?: number | null;
}

/** Canonical Postgres 1:1 binding between a Shipwright Concept and its Hardware Studio project. */
export interface HardwareConceptLink {
  twinscanProjectId: string;
  familyId?: string | null;
  lastSyncedRev?: number | null;
  lastSyncedAt?: string | null;
  lastMaterializedSummary?: HardwareMaterializedSummary | null;
}

/**
 * Computes the Postgres `settings.key` storing a Concept's 1:1 Hardware Studio link.
 *
 * @param shipwrightProjectId - Shipwright concept ID.
 * @returns Namespaced setting key string.
 */
export function conceptHardwareLinkKey(shipwrightProjectId: string): string {
  return `${CONCEPT_LINK_PREFIX}${shipwrightProjectId.trim()}`;
}

/**
 * Lists all saved Concept-to-Hardware-Studio bindings in Shipwright Postgres,
 * indexed by `twinscanProjectId` -> `shipwrightProjectId` for cross-unit navigation.
 *
 * @returns Map of Hardware Studio project IDs to their owning Shipwright concept ID.
 */
export async function listConceptHardwareLinks(): Promise<Record<string, string>> {
  const rows = await q<{ key: string; value: HardwareConceptLink | null }>(
    "SELECT key, value FROM settings WHERE key LIKE $1",
    [`${CONCEPT_LINK_PREFIX}%`]
  );
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (!row.key.startsWith(CONCEPT_LINK_PREFIX)) continue;
    const conceptId = row.key.slice(CONCEPT_LINK_PREFIX.length).trim();
    const twinscanId = typeof row.value?.twinscanProjectId === "string" ? row.value.twinscanProjectId.trim() : "";
    if (conceptId && twinscanId) {
      out[twinscanId] = conceptId;
    }
  }
  return out;
}

/**
 * Reads a Concept's persisted Hardware Studio project binding from Shipwright Postgres.
 *
 * @param shipwrightProjectId - Shipwright concept ID.
 * @returns Persisted link record, or `null` when unlinked.
 */
export async function getConceptHardwareLink(shipwrightProjectId: string): Promise<HardwareConceptLink | null> {
  const id = shipwrightProjectId.trim();
  if (!id) return null;
  const raw = await getSetting<HardwareConceptLink | null>(conceptHardwareLinkKey(id), null);
  if (!raw || typeof raw.twinscanProjectId !== "string" || !raw.twinscanProjectId.trim()) {
    return null;
  }
  return {
    twinscanProjectId: raw.twinscanProjectId.trim(),
    familyId: raw.familyId ?? null,
    lastSyncedRev: typeof raw.lastSyncedRev === "number" ? raw.lastSyncedRev : null,
    lastSyncedAt: typeof raw.lastSyncedAt === "string" ? raw.lastSyncedAt : null,
    lastMaterializedSummary: raw.lastMaterializedSummary ?? null,
  };
}

/**
 * Persists a Concept's 1:1 Hardware Studio project binding into Shipwright Postgres `settings`.
 *
 * @param shipwrightProjectId - Shipwright concept ID.
 * @param link - Link payload containing `twinscanProjectId` and optional sync metadata.
 * @returns Normalized stored link record.
 */
export async function setConceptHardwareLink(
  shipwrightProjectId: string,
  link: HardwareConceptLink
): Promise<HardwareConceptLink> {
  const id = shipwrightProjectId.trim();
  const normalized: HardwareConceptLink = {
    twinscanProjectId: link.twinscanProjectId.trim(),
    familyId: link.familyId ?? null,
    lastSyncedRev: typeof link.lastSyncedRev === "number" ? link.lastSyncedRev : null,
    lastSyncedAt: link.lastSyncedAt ?? null,
    lastMaterializedSummary: link.lastMaterializedSummary ?? null,
  };
  await setSetting(conceptHardwareLinkKey(id), normalized);
  return normalized;
}
