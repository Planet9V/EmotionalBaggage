/**
 * Server-side Assembly Studio helpers for loading concept hardware context,
 * detecting 3-tier voice & optional MP4 transcode capabilities, managing
 * saved `assembly-video` files and `concept/files` rows, and emitting
 * idempotent `assembly.ready` lifecycle signals.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PoolClient } from "pg";
import { notFound } from "@/lib/api/route";
import { ITEM_COLS, logEvent, q, toItem, type ItemRow } from "@/lib/db";
import { ercForProject, pinsOfProject } from "@/lib/parts/server";
import type { PinRow } from "@/lib/parts/pins";
import type { GateFacts } from "@/lib/process/computed";
import type { GateRecord } from "@/lib/process/evaluate";
import { sectionVisible } from "@/lib/productTypes";
import { SOURCES_STORE } from "@/lib/story/parts";
import { getTwinscanHealth, resolveTwinscanUrl } from "@/lib/twinscan/client";
import type { Item } from "@/lib/types";
import { getSpeechSynthesizer } from "@/lib/voice/speech";
import { buildAssemblyPlan } from "./buildAssemblyPlan";
import { evaluateAssemblyReadiness } from "./readiness";
import {
  ASSEMBLY_EXPERIENCE_LEVELS,
  VOICE_AUDIO_TIERS,
  type AssemblyExperienceLevel,
  type AssemblyPlan,
  type AssemblyReadiness,
  type VoiceAudioTier,
} from "./types";

const execFileAsync = promisify(execFile);

/** Maximum file size accepted by PostgreSQL `files` (`CHECK (size <= 26214400)`). */
export const MAX_ASSEMBLY_VIDEO_BYTES = 25 * 1024 * 1024;

/** Room for multipart form boundaries and JSON metadata alongside a 25 MiB video upload. */
export const ASSEMBLY_MULTIPART_OVERHEAD_BYTES = 256 * 1024;

/** Supported narration providers persisted alongside saved assembly videos. */
export const ASSEMBLY_VOICE_PROVIDERS = ["kokoro", "openrouter", "espeak", "browser"] as const;
export type AssemblyVoiceProvider = (typeof ASSEMBLY_VOICE_PROVIDERS)[number];

/** Maximum character length for a persisted voice identifier (e.g. `"af_heart"`). */
export const MAX_ASSEMBLY_VOICE_NAME_LENGTH = 120;

/** Saved assembly video metadata returned by readiness and video list/upload endpoints. */
export interface SavedAssemblyVideo {
  fileId: number;
  manifestFileId: number | null;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  unitId: string;
  experienceLevel: AssemblyExperienceLevel;
  designFingerprint: string | null;
  durationSec: number | null;
  voiceTier: VoiceAudioTier | null;
  voiceProvider: AssemblyVoiceProvider | null;
  voiceName: string | null;
  transcodedFromFileId: number | null;
  stale: boolean;
  videoUrl: string;
  downloadUrl: string;
  manifestUrl: string | null;
  createdAt: string;
}

/** Voice synthesis capability summary exposed by `GET /api/projects/[id]/assembly/readiness`. */
export interface VoiceCapabilityInfo {
  provider: "kokoro" | "openrouter" | "espeak" | "browser";
  tier: VoiceAudioTier;
  configured: boolean;
  model?: string;
  voice?: string;
  reason?: string;
}

/** Optional `.webm -> .mp4` server transcode capability exposed by readiness. */
export interface TranscodeCapabilityInfo {
  available: boolean;
  configured: boolean;
  endpoint: string | null;
  reason?: string;
}

/** Loaded server-side assembly context for a single Shipwright concept. */
export interface ProjectAssemblyContext {
  project: {
    id: string;
    name: string;
    oneLiner: string;
    productType: string;
    stage: string;
    currency: string;
  };
  items: Item[];
  pins: PinRow[];
  enclosureFiles: Array<{ id: number; name: string; kind: string; sha256: string }>;
  ercWarnings: string[];
  plan: AssemblyPlan;
  readiness: AssemblyReadiness;
  savedVideos: SavedAssemblyVideo[];
}

/** Result returned by `emitAssemblyReadyIfEligible()`. */
export interface EmitAssemblyReadyResult {
  emitted: boolean;
  reason: "emitted" | "not_eligible" | "already_emitted" | "error";
  designFingerprint?: string;
  readiness?: AssemblyReadiness;
}

type ProjectRow = {
  id: string;
  name: string;
  one_liner: string;
  product_type: string;
  stage: string;
  currency: string;
};

type GateDbRow = {
  stage: string;
  status: string;
  overridden: boolean;
  note: string;
  decided_by: string;
  decided_at: Date | string | null;
};

type FileMetaRow = {
  id: string | number;
  name: string;
  mime: string;
  kind: string;
  size: number;
  sha256: string;
  meta: Record<string, unknown> | null;
  created_at: Date | string;
};

type CountsRow = {
  links: string | number;
  results: string | number;
  enclosure_files: string | number;
};

function parseExperienceLevel(value: unknown): AssemblyExperienceLevel {
  if (
    typeof value === "string" &&
    (ASSEMBLY_EXPERIENCE_LEVELS as readonly string[]).includes(value)
  ) {
    return value as AssemblyExperienceLevel;
  }
  return "beginner";
}

function parseVoiceTier(value: unknown): VoiceAudioTier | null {
  if (typeof value === "string" && (VOICE_AUDIO_TIERS as readonly string[]).includes(value)) {
    return value as VoiceAudioTier;
  }
  return null;
}

/**
 * Normalizes an incoming voice provider string to one of `ASSEMBLY_VOICE_PROVIDERS`,
 * returning `null` for missing or unrecognized values.
 *
 * @param value - Raw voice provider value from metadata or HTTP input.
 * @returns Validated `AssemblyVoiceProvider` or `null`.
 */
export function parseVoiceProvider(value: unknown): AssemblyVoiceProvider | null {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if ((ASSEMBLY_VOICE_PROVIDERS as readonly string[]).includes(trimmed)) {
      return trimmed as AssemblyVoiceProvider;
    }
  }
  return null;
}

/**
 * Trims and bounds a voice identifier string (<= 120 chars), returning `null` when empty.
 *
 * @param value - Raw voice name from metadata or HTTP input.
 * @returns Normalized voice name or `null`.
 */
export function parseVoiceName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, MAX_ASSEMBLY_VOICE_NAME_LENGTH);
  return trimmed || null;
}

function toPositiveIntOrNull(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function toPositiveNumberOrNull(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}

/**
 * Shapes a PostgreSQL `files` metadata row (`kind = 'assembly-video'`) into a
 * `SavedAssemblyVideo` DTO with staleness evaluated against `currentFingerprint`.
 *
 * @param row - Database row from `files` (without `bytes`).
 * @param currentFingerprint - Current concept `designFingerprint` SHA-256 hex digest.
 * @returns Normalized `SavedAssemblyVideo` descriptor.
 */
export function shapeSavedAssemblyVideo(
  row: FileMetaRow,
  currentFingerprint: string
): SavedAssemblyVideo {
  const id = Number(row.id);
  const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
  const unitId = typeof meta.unitId === "string" && meta.unitId.trim() ? meta.unitId.trim() : "main";
  const designFingerprint =
    typeof meta.designFingerprint === "string" && meta.designFingerprint.trim()
      ? meta.designFingerprint.trim()
      : null;
  const manifestFileId = toPositiveIntOrNull(meta.manifestFileId);
  const transcodedFromFileId = toPositiveIntOrNull(meta.transcodedFromFileId);
  const durationSec = toPositiveNumberOrNull(meta.durationSec);
  const experienceLevel = parseExperienceLevel(meta.experienceLevel);
  const voiceTier = parseVoiceTier(meta.voiceTier);
  const voiceProvider = parseVoiceProvider(meta.voiceProvider);
  const voiceName = parseVoiceName(meta.voiceName);
  const createdAt =
    row.created_at instanceof Date
      ? row.created_at.toISOString()
      : new Date(row.created_at).toISOString();

  return {
    fileId: id,
    manifestFileId,
    name: row.name,
    mime: row.mime,
    size: Number(row.size),
    sha256: row.sha256,
    unitId,
    experienceLevel,
    designFingerprint,
    durationSec,
    voiceTier,
    voiceProvider,
    voiceName,
    transcodedFromFileId,
    stale: !designFingerprint || designFingerprint !== currentFingerprint,
    videoUrl: `/api/files/${id}?inline=1`,
    downloadUrl: `/api/files/${id}`,
    manifestUrl: manifestFileId ? `/api/files/${manifestFileId}` : null,
    createdAt,
  };
}

/**
 * Loads a concept's items, pins, ERC summary, enclosure meshes, `AssemblyPlan`,
 * `AssemblyReadiness`, and saved `assembly-video` files from PostgreSQL.
 *
 * @param projectId - Shipwright concept ID.
 * @returns Complete `ProjectAssemblyContext` ready for assembly API routes.
 * @throws HttpError(404) when the concept does not exist.
 */
export async function loadProjectAssemblyContext(projectId: string): Promise<ProjectAssemblyContext> {
  const projRows = await q<ProjectRow>(
    "SELECT id, name, one_liner, product_type, stage, currency FROM projects WHERE id=$1",
    [projectId]
  );
  if (!projRows.length) throw notFound("That concept");
  const proj = projRows[0];

  const [itemRows, pins, gateRows, fileRows, countRows] = await Promise.all([
    q<ItemRow>(`SELECT ${ITEM_COLS} FROM items WHERE project_id=$1 ORDER BY sort, id`, [projectId]),
    pinsOfProject(projectId),
    q<GateDbRow>(
      "SELECT stage, status, overridden, note, decided_by, decided_at FROM gates WHERE project_id=$1 ORDER BY stage",
      [projectId]
    ),
    q<FileMetaRow>(
      `SELECT id, name, mime, kind, size, sha256, meta, created_at
         FROM files
        WHERE project_id=$1
          AND (kind IN ('stl', '3mf', 'assembly-video') OR meta->>'enclosure' = 'true')
        ORDER BY created_at DESC, id DESC`,
      [projectId]
    ),
    q<CountsRow>(
      `SELECT (SELECT count(*) FROM tracked_links WHERE project_id=$1) AS links,
              (SELECT count(*) FROM campaign_results WHERE project_id=$1) AS results,
              (SELECT count(*) FROM files WHERE project_id=$1 AND meta->>'enclosure' = 'true') AS enclosure_files`,
      [projectId]
    ),
  ]);

  const items = itemRows.map(toItem);
  const gates: GateRecord[] = gateRows.map((g) => ({
    stage: g.stage,
    status: g.status,
    overridden: g.overridden,
    note: g.note,
    decidedBy: g.decided_by,
    decidedAt: g.decided_at ? new Date(g.decided_at).toISOString() : null,
  }));

  const enclosureFiles = fileRows
    .filter((f) => f.kind === "stl" || f.kind === "3mf" || f.meta?.enclosure === true)
    .map((f) => ({ id: Number(f.id), name: f.name, kind: f.kind, sha256: f.sha256 }));

  const counts = countRows[0] ?? { links: 0, results: 0, enclosure_files: 0 };
  let ercFact: GateFacts["erc"] = null;
  let ercWarnings: string[] = [];

  if (sectionVisible(proj.product_type, "design", "schematic")) {
    const erc = await ercForProject(projectId);
    ercFact = { ok: erc.ok, errors: erc.errors, warnings: erc.warnings };
    ercWarnings = erc.findings.filter((f) => f.severity === "warning").map((f) => f.text);
  }

  const facts: GateFacts = {
    currency: proj.currency || "USD",
    erc: ercFact,
    links: Number(counts.links ?? 0),
    results: Number(counts.results ?? 0),
    enclosureFiles: Number(counts.enclosure_files ?? 0),
  };

  const plan = buildAssemblyPlan({
    projectId: proj.id,
    projectName: proj.name,
    items,
    pins,
    enclosureFiles,
  });

  const readiness = evaluateAssemblyReadiness({
    productType: proj.product_type,
    items,
    pins,
    facts,
    processState: { stage: proj.stage, gates },
    concept: { name: proj.name, oneLiner: proj.one_liner },
    enclosureFileSha256s: enclosureFiles.map((f) => f.sha256),
  });

  const savedVideos = fileRows
    .filter((f) => f.kind === "assembly-video")
    .map((f) => shapeSavedAssemblyVideo(f, readiness.designFingerprint));

  return {
    project: {
      id: proj.id,
      name: proj.name,
      oneLiner: proj.one_liner,
      productType: proj.product_type,
      stage: proj.stage,
      currency: proj.currency || "USD",
    },
    items,
    pins,
    enclosureFiles,
    ercWarnings,
    plan,
    readiness,
    savedVideos,
  };
}

let cachedLocalEspeak: { ok: boolean; checkedAt: number } | null = null;
const ESPEAK_CACHE_TTL_MS = 60_000;

/**
 * Checks whether a local `espeak-ng` binary is available on `PATH` (cached 60 s).
 *
 * @returns True if `espeak-ng --version` succeeds locally.
 */
export async function hasLocalEspeakBinary(): Promise<boolean> {
  const now = Date.now();
  if (cachedLocalEspeak && now - cachedLocalEspeak.checkedAt < ESPEAK_CACHE_TTL_MS) {
    return cachedLocalEspeak.ok;
  }
  try {
    await execFileAsync("espeak-ng", ["--version"], { timeout: 2_000 });
    cachedLocalEspeak = { ok: true, checkedAt: now };
    return true;
  } catch {
    cachedLocalEspeak = { ok: false, checkedAt: now };
    return false;
  }
}

/**
 * Detects the active voice synthesis tier for Guided Assembly narration:
 * 1. Tier 1 (`kokoro` or `openrouter`) via Admin -> Voice (`getSpeechSynthesizer()`).
 * 2. Tier 2 (`espeak`) via unified TwinScan engine (`supported_jobs` includes `espeak`) or local `espeak-ng`.
 * 3. Tier 3 (`browser`) offline captions + Web Audio chimes fallback.
 *
 * @param opts - Optional pre-fetched TwinScan health check to avoid duplicate HTTP probes.
 * @returns `VoiceCapabilityInfo` describing the highest available tier.
 */
export async function detectVoiceCapability(opts?: {
  twinscanHealth?: Awaited<ReturnType<typeof getTwinscanHealth>> | null;
}): Promise<VoiceCapabilityInfo> {
  try {
    const synth = await getSpeechSynthesizer();
    if (synth.configured) {
      return {
        provider: synth.settings.provider,
        tier: "tier1_admin_tts",
        configured: true,
        model: synth.settings.model,
        voice: synth.settings.voice,
      };
    }

    const health =
      opts?.twinscanHealth !== undefined
        ? opts.twinscanHealth
        : (await resolveTwinscanUrl())
          ? await getTwinscanHealth({ timeoutMs: 2_000, maxRetries: 1 }).catch((err) => {
              console.error("[assembly.voice] TwinScan health check failed:", err);
              return null;
            })
          : null;

    if (
      health?.ok &&
      Array.isArray(health.supported_jobs) &&
      health.supported_jobs.some((j) => j === "espeak" || j === "tts" || j === "espeak_ng")
    ) {
      return {
        provider: "espeak",
        tier: "tier2_espeak",
        configured: true,
        reason: "Using offline espeak-ng via Hardware Engine.",
      };
    }

    if (await hasLocalEspeakBinary()) {
      return {
        provider: "espeak",
        tier: "tier2_espeak",
        configured: true,
        reason: "Using local offline espeak-ng binary.",
      };
    }

    return {
      provider: "browser",
      tier: "tier3_captions_chimes",
      configured: false,
      reason: synth.reason,
    };
  } catch (err) {
    console.error("[assembly.voice] Capability detection failed; falling back to browser tier:", err);
    return {
      provider: "browser",
      tier: "tier3_captions_chimes",
      configured: false,
      reason: "Voice settings unavailable; using offline captions and chimes.",
    };
  }
}

/**
 * Detects whether optional server-side `.webm -> .mp4` transcoding via the unified
 * TwinScan Hardware Engine is reachable.
 *
 * @param opts - Optional pre-fetched TwinScan health check.
 * @returns `TranscodeCapabilityInfo` indicating availability and reason when unavailable.
 */
export async function detectTranscodeCapability(opts?: {
  twinscanHealth?: Awaited<ReturnType<typeof getTwinscanHealth>> | null;
}): Promise<TranscodeCapabilityInfo> {
  try {
    const baseUrl = await resolveTwinscanUrl();
    if (!baseUrl) {
      return {
        available: false,
        configured: false,
        endpoint: null,
        reason: "Hardware Engine (TWINSCAN_API_URL) is not configured; browser WebM export works standalone.",
      };
    }

    const health =
      opts?.twinscanHealth !== undefined
        ? opts.twinscanHealth
        : await getTwinscanHealth({ timeoutMs: 2_500, maxRetries: 1 }).catch((err) => {
            console.error("[assembly.transcode] TwinScan health check failed:", err);
            return null;
          });

    if (!health?.ok) {
      return {
        available: false,
        configured: true,
        endpoint: null,
        reason: health?.error ?? "Hardware Engine is currently unreachable.",
      };
    }

    return {
      available: true,
      configured: true,
      endpoint: "/api/integrations/shipwright/media/transcode",
    };
  } catch (err) {
    console.error("[assembly.transcode] Capability detection failed:", err);
    return {
      available: false,
      configured: false,
      endpoint: null,
      reason: "Unable to verify Hardware Engine transcode support.",
    };
  }
}

/**
 * Upserts a `concept/files` item row referencing a stored assembly video in the
 * `"Assembly"` folder with an integer `fileId`.
 *
 * @param c - Active PostgreSQL transaction client.
 * @param params - Video metadata and project context.
 */
export async function upsertConceptAssemblyFileRow(
  c: PoolClient,
  params: {
    projectId: string;
    fileId: number;
    fileName: string;
    mime: string;
    size: number;
    sha256: string;
    unitId: string;
    experienceLevel: AssemblyExperienceLevel;
    designFingerprint: string | null;
    manifestFileId: number | null;
    durationSec: number | null;
    voiceTier: VoiceAudioTier | null;
    voiceProvider?: AssemblyVoiceProvider | null;
    voiceName?: string | null;
    transcodedFromFileId?: number | null;
    addedBy: string;
  }
): Promise<void> {
  const intFileId = Number(params.fileId);
  const existing = await c.query<{ id: number; data: Record<string, unknown> }>(
    `SELECT id, data FROM items WHERE project_id=$1 AND section=$2 AND title=$3 ORDER BY id LIMIT 1`,
    [params.projectId, SOURCES_STORE, params.fileName]
  );

  const prevData = existing.rows[0]?.data ?? {};
  const prevVersions = Array.isArray(prevData.versions)
    ? (prevData.versions as Array<Record<string, unknown>>)
    : [];
  const prevFileId = toPositiveIntOrNull(prevData.fileId);
  const versions =
    prevFileId && prevFileId !== intFileId
      ? [
          {
            fileId: prevFileId,
            fileName: typeof prevData.fileName === "string" ? prevData.fileName : params.fileName,
            size: typeof prevData.size === "number" ? prevData.size : 0,
            sha256: typeof prevData.sha256 === "string" ? prevData.sha256 : undefined,
            replacedAt: new Date().toISOString(),
            replacedBy: params.addedBy,
          },
          ...prevVersions,
        ].slice(0, 100)
      : prevVersions;

  const rowData: Record<string, unknown> = {
    kind: "other",
    folder: "Assembly",
    fileId: intFileId,
    fileName: params.fileName,
    mime: params.mime,
    size: params.size,
    sha256: params.sha256,
    origin: "Virtual Assembly Studio",
    addedBy: params.addedBy,
    addedAt: new Date().toISOString(),
    assemblyVideo: {
      unitId: params.unitId,
      experienceLevel: params.experienceLevel,
      designFingerprint: params.designFingerprint,
      manifestFileId: params.manifestFileId,
      durationSec: params.durationSec,
      voiceTier: params.voiceTier,
      voiceProvider: params.voiceProvider ?? null,
      voiceName: params.voiceName ?? null,
      transcodedFromFileId: params.transcodedFromFileId ?? null,
    },
    ...(versions.length > 0 ? { versions } : {}),
  };

  const body = `Guided assembly video for unit ${params.unitId} (${params.experienceLevel} level${params.durationSec ? `, ${Math.round(params.durationSec)}s` : ""}).`;

  if (existing.rows.length > 0) {
    await c.query(
      `UPDATE items SET body=$2, data=$3, status='stored', updated_at=now() WHERE id=$1`,
      [existing.rows[0].id, body, JSON.stringify(rowData)]
    );
  } else {
    await c.query(
      `INSERT INTO items (project_id, section, title, body, data, status, sort)
       VALUES ($1,$2,$3,$4,$5,'stored',(SELECT COALESCE(MAX(sort),0)+1 FROM items WHERE project_id=$1))`,
      [params.projectId, SOURCES_STORE, params.fileName, body, JSON.stringify(rowData)]
    );
  }
}

/**
 * Atomically deletes `assembly-video` files, their unshared `assembly-manifest` files,
 * and matching `concept/files` rows inside an active PostgreSQL transaction.
 *
 * @param c - Active PostgreSQL transaction client.
 * @param projectId - Shipwright concept ID owning the files.
 * @param targets - Video rows (`{ fileId, manifestFileId }`) to delete.
 * @returns Lists of deleted video file IDs and deleted manifest file IDs.
 */
export async function deleteAssemblyVideoRecords(
  c: PoolClient,
  projectId: string,
  targets: Array<{ fileId: number; manifestFileId: number | null }>
): Promise<{ deletedFileIds: number[]; deletedManifestFileIds: number[] }> {
  const videoIds = [
    ...new Set(targets.map((t) => t.fileId).filter((id) => Number.isInteger(id) && id > 0)),
  ];
  if (!videoIds.length) {
    return { deletedFileIds: [], deletedManifestFileIds: [] };
  }

  await c.query(
    `DELETE FROM files
      WHERE project_id = $1
        AND kind = 'assembly-video'
        AND id = ANY($2::bigint[])`,
    [projectId, videoIds]
  );

  const candidateManifestIds = [
    ...new Set(
      targets
        .map((t) => t.manifestFileId)
        .filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0)
    ),
  ];

  let deletedManifestFileIds: number[] = [];
  if (candidateManifestIds.length > 0) {
    const mRes = await c.query<{ id: string | number }>(
      `DELETE FROM files
        WHERE project_id = $1
          AND kind = 'assembly-manifest'
          AND id = ANY($2::bigint[])
          AND NOT EXISTS (
            SELECT 1 FROM files v
             WHERE v.project_id = $1
               AND v.kind = 'assembly-video'
               AND v.meta->>'manifestFileId' = files.id::text
          )
        RETURNING id`,
      [projectId, candidateManifestIds]
    );
    deletedManifestFileIds = (mRes.rows ?? []).map((r) => Number(r.id));
  }

  const allDeletedFileIds = [...new Set([...videoIds, ...deletedManifestFileIds])];
  await c.query(
    `DELETE FROM items
      WHERE project_id = $1
        AND section = $2
        AND CASE
              WHEN data->>'fileId' ~ '^[0-9]+$' THEN (data->>'fileId')::int
              ELSE NULL
            END = ANY($3::int[])`,
    [projectId, SOURCES_STORE, allDeletedFileIds]
  );

  return {
    deletedFileIds: videoIds,
    deletedManifestFileIds,
  };
}

/**
 * Emits an idempotent `assembly.ready` event (and matching `audit_log` line) when a
 * concept meets all required assembly readiness checks for its current `designFingerprint`.
 *
 * Safe to invoke from stage transitions and hardware materialization hooks: catches
 * and logs all errors to `stderr` so callers are never blocked.
 *
 * @param projectId - Shipwright concept ID.
 * @param trigger - Lifecycle event that triggered the readiness check.
 * @returns Emission status and design fingerprint.
 */
export async function emitAssemblyReadyIfEligible(
  projectId: string,
  trigger: "stage.advanced" | "hardware.materialized" | "manual"
): Promise<EmitAssemblyReadyResult> {
  try {
    const ctx = await loadProjectAssemblyContext(projectId);
    if (!ctx.readiness.applicable || !ctx.readiness.canGenerate) {
      return {
        emitted: false,
        reason: "not_eligible",
        designFingerprint: ctx.readiness.designFingerprint,
        readiness: ctx.readiness,
      };
    }

    const existing = await q<{ id: string | number }>(
      `SELECT id FROM events WHERE project_id=$1 AND kind='assembly.ready' AND data->>'designFingerprint'=$2 LIMIT 1`,
      [projectId, ctx.readiness.designFingerprint]
    );
    if (existing.length > 0) {
      return {
        emitted: false,
        reason: "already_emitted",
        designFingerprint: ctx.readiness.designFingerprint,
        readiness: ctx.readiness,
      };
    }

    const unitSummary =
      ctx.plan.units.length === 1
        ? `1 unit (${ctx.plan.units[0].totals.wireCount} wires)`
        : `${ctx.plan.units.length} units`;

    await logEvent(
      projectId,
      "assembly.ready",
      `Virtual Assembly video is ready to generate for ${unitSummary}`,
      {
        trigger,
        designFingerprint: ctx.readiness.designFingerprint,
        state: ctx.readiness.state,
        unitIds: ctx.readiness.unitIds,
        warnings: ctx.readiness.warnings,
      }
    );

    return {
      emitted: true,
      reason: "emitted",
      designFingerprint: ctx.readiness.designFingerprint,
      readiness: ctx.readiness,
    };
  } catch (err) {
    console.error(`[assembly.ready] Failed to evaluate/emit readiness for ${projectId} (${trigger}):`, err);
    return { emitted: false, reason: "error" };
  }
}
