import { NextResponse } from "next/server";
import { z } from "zod";
import { currentActor } from "@/lib/actor";
import { HttpError, requireProject, route } from "@/lib/api/route";
import {
  ASSEMBLY_MULTIPART_OVERHEAD_BYTES,
  ASSEMBLY_VOICE_PROVIDERS,
  deleteAssemblyVideoRecords,
  loadProjectAssemblyContext,
  MAX_ASSEMBLY_VIDEO_BYTES,
  MAX_ASSEMBLY_VOICE_NAME_LENGTH,
  parseVoiceName,
  parseVoiceProvider,
  shapeSavedAssemblyVideo,
  upsertConceptAssemblyFileRow,
  type AssemblyVoiceProvider,
} from "@/lib/assembly/server";
import {
  assemblyExperienceLevelSchema,
  VOICE_AUDIO_TIERS,
  type AssemblyExperienceLevel,
  type VoiceAudioTier,
} from "@/lib/assembly/types";
import { logEventIn, tx } from "@/lib/db";
import { fileSlug } from "@/lib/format";
import { sha256 } from "@/lib/hash";

type Ctx = { params: Promise<{ id: string }> };

const ALLOWED_VIDEO_MIMES = new Set(["video/webm", "video/mp4"]);

const jsonUploadSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  mime: z.string().trim().min(1).max(120).default("video/webm"),
  videoBase64: z.string().min(1),
  manifest: z.unknown().optional(),
  unitId: z.string().trim().min(1).max(64).default("main"),
  experienceLevel: assemblyExperienceLevelSchema.default("beginner"),
  designFingerprint: z.string().trim().min(8).max(128).optional(),
  durationSec: z.number().finite().positive().optional(),
  voiceTier: z.enum(VOICE_AUDIO_TIERS).optional(),
  voiceProvider: z.enum(ASSEMBLY_VOICE_PROVIDERS).optional().nullable(),
  voiceName: z.string().trim().max(MAX_ASSEMBLY_VOICE_NAME_LENGTH).optional().nullable(),
  replacePrevious: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
});

type InsertedFileRow = {
  id: string | number;
  name: string;
  mime: string;
  kind: string;
  size: number;
  sha256: string;
  meta: Record<string, unknown> | null;
  created_at: Date | string;
};

function baseMime(mime: string): string {
  return mime.split(";")[0]?.trim().toLowerCase() ?? "";
}

function defaultVideoName(unitId: string, level: AssemblyExperienceLevel, mime: string): string {
  const ext = baseMime(mime) === "video/mp4" ? "mp4" : "webm";
  const slug = fileSlug(`assembly-${unitId}-${level}`, "assembly-video");
  return `${slug}.${ext}`;
}

function sanitizeVideoFileName(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^\w.\- ]+/g, "_").slice(0, 180);
  return cleaned || fallback;
}

function parseOptionalNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.round(raw * 1000) / 1000;
  if (typeof raw === "string" && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return Math.round(n * 1000) / 1000;
  }
  return null;
}

function parseVoiceTier(raw: unknown): VoiceAudioTier | null {
  if (typeof raw === "string" && (VOICE_AUDIO_TIERS as readonly string[]).includes(raw)) {
    return raw as VoiceAudioTier;
  }
  return null;
}

function parseReplacePrevious(raw: unknown): boolean {
  return raw === true || (typeof raw === "string" && raw.trim().toLowerCase() === "true");
}

function toPositiveIntOrNull(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Lists saved Guided Assembly videos for a Shipwright concept, including
 * staleness flags compared against the concept's current `designFingerprint`.
 *
 * @param req Incoming HTTP request (optional `?unitId=` query filter).
 * @param ctx Route context containing the Shipwright concept `id`.
 * @returns JSON `{ projectId, designFingerprint, videos }`.
 */
export const GET = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const ctx = await loadProjectAssemblyContext(id);
  const unitFilter = new URL(req.url).searchParams.get("unitId")?.trim() || null;
  const videos = unitFilter
    ? ctx.savedVideos.filter((v) => v.unitId === unitFilter)
    : ctx.savedVideos;

  return NextResponse.json({
    projectId: ctx.project.id,
    designFingerprint: ctx.readiness.designFingerprint,
    videos,
  });
});

/**
 * Stores a recorded Guided Assembly video (`<= 25 MiB`) and optional JSON manifest
 * into PostgreSQL `files` (`kind: "assembly-video"` & `"assembly-manifest"`),
 * upserts a `concept/files` row with integer `fileId` in folder `"Assembly"`, and
 * logs `assembly.video.created` to `events` and `audit_log`.
 *
 * Accepts either `multipart/form-data` (`file`/`video` + optional `manifest` + fields)
 * or `application/json` (`videoBase64` + optional `manifest` + fields).
 *
 * @param req Incoming HTTP request containing the recorded video payload.
 * @param ctx Route context containing the Shipwright concept `id`.
 * @returns `201 Created` with `{ video, manifestFileId }`.
 */
export const POST = route(
  async (req: Request, { params }: Ctx) => {
    const { id } = await params;
    await requireProject(id);

    const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
    let videoBytes: Buffer;
    let videoMime: string;
    let fileName: string;
    let unitId = "main";
    let experienceLevel: AssemblyExperienceLevel = "beginner";
    let designFingerprint: string | null = null;
    let durationSec: number | null = null;
    let voiceTier: VoiceAudioTier | null = null;
    let voiceProvider: AssemblyVoiceProvider | null = null;
    let voiceName: string | null = null;
    let replacePrevious = false;
    let manifestJson: string | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      if (!form) {
        throw new HttpError(400, "Could not parse multipart upload for assembly video.");
      }
      const rawFile = form.get("file") ?? form.get("video");
      if (!(rawFile instanceof File)) {
        throw new HttpError(400, "A video file field (`file` or `video`) is required.");
      }
      if (rawFile.size <= 0) {
        throw new HttpError(400, "The uploaded assembly video is empty.");
      }
      if (rawFile.size > MAX_ASSEMBLY_VIDEO_BYTES) {
        throw new HttpError(413, "Assembly videos are limited to 25 MiB.");
      }

      const explicitMime = String(form.get("mime") ?? "").trim();
      videoMime = explicitMime || rawFile.type || "video/webm";
      unitId = String(form.get("unitId") ?? "main").trim().slice(0, 64) || "main";
      const parsedLevel = assemblyExperienceLevelSchema.safeParse(
        String(form.get("experienceLevel") ?? "beginner").trim()
      );
      experienceLevel = parsedLevel.success ? parsedLevel.data : "beginner";
      const fp = String(form.get("designFingerprint") ?? "").trim();
      designFingerprint = fp || null;
      durationSec = parseOptionalNumber(form.get("durationSec"));
      voiceTier = parseVoiceTier(form.get("voiceTier"));
      voiceProvider = parseVoiceProvider(form.get("voiceProvider"));
      voiceName = parseVoiceName(form.get("voiceName"));
      replacePrevious = parseReplacePrevious(form.get("replacePrevious"));
      const explicitName = String(form.get("name") ?? "").trim();
      fileName = sanitizeVideoFileName(
        explicitName || rawFile.name,
        defaultVideoName(unitId, experienceLevel, videoMime)
      );
      videoBytes = Buffer.from(await rawFile.arrayBuffer());

      const rawManifest = form.get("manifest");
      if (rawManifest instanceof File) {
        const text = await rawManifest.text();
        if (text.trim()) {
          try {
            JSON.parse(text);
          } catch {
            throw new HttpError(400, "manifest must be valid JSON.");
          }
          manifestJson = text;
        }
      } else if (typeof rawManifest === "string" && rawManifest.trim()) {
        try {
          JSON.parse(rawManifest);
        } catch {
          throw new HttpError(400, "manifest must be valid JSON.");
        }
        manifestJson = rawManifest;
      }
    } else {
      let rawJson: unknown;
      try {
        rawJson = await req.json();
      } catch {
        throw new HttpError(
          400,
          "Send the assembly video as multipart/form-data or application/json."
        );
      }
      const parsed = jsonUploadSchema.parse(rawJson);
      videoMime = parsed.mime;
      unitId = parsed.unitId;
      experienceLevel = parsed.experienceLevel;
      designFingerprint = parsed.designFingerprint ?? null;
      durationSec = parsed.durationSec ?? null;
      voiceTier = parsed.voiceTier ?? null;
      voiceProvider = parseVoiceProvider(parsed.voiceProvider);
      voiceName = parseVoiceName(parsed.voiceName);
      replacePrevious = parseReplacePrevious(parsed.replacePrevious);
      fileName = sanitizeVideoFileName(
        parsed.name ?? "",
        defaultVideoName(unitId, experienceLevel, videoMime)
      );

      const strippedB64 = parsed.videoBase64.replace(/^data:[^;]+;base64,/i, "").trim();
      videoBytes = Buffer.from(strippedB64, "base64");
      if (videoBytes.length === 0) {
        throw new HttpError(400, "videoBase64 decoded to 0 bytes.");
      }
      if (videoBytes.length > MAX_ASSEMBLY_VIDEO_BYTES) {
        throw new HttpError(413, "Assembly videos are limited to 25 MiB.");
      }
      if (parsed.manifest !== undefined) {
        manifestJson = JSON.stringify(parsed.manifest);
      }
    }

    if (!ALLOWED_VIDEO_MIMES.has(baseMime(videoMime))) {
      throw new HttpError(
        400,
        `Unsupported assembly video MIME type "${videoMime}". Upload video/webm or video/mp4.`
      );
    }

    const videoSha = sha256(videoBytes);
    const actor = currentActor();

    const stored = await tx(async (c) => {
      let replacedFileIds: number[] = [];
      if (replacePrevious) {
        const prevRes = await c.query<{ id: string | number; meta: Record<string, unknown> | null }>(
          `SELECT id, meta
             FROM files
            WHERE project_id = $1
              AND kind = 'assembly-video'
              AND meta->>'unitId' = $2`,
          [id, unitId]
        );
        if (prevRes.rows.length > 0) {
          const targets = prevRes.rows.map((row) => {
            const metaObj = row.meta && typeof row.meta === "object" ? row.meta : {};
            return {
              fileId: Number(row.id),
              manifestFileId: toPositiveIntOrNull(metaObj.manifestFileId),
            };
          });
          const deleted = await deleteAssemblyVideoRecords(c, id, targets);
          replacedFileIds = deleted.deletedFileIds;
        }
      }

      let manifestFileId: number | null = null;
      if (manifestJson) {
        const manifestBuf = Buffer.from(manifestJson, "utf8");
        if (manifestBuf.length > MAX_ASSEMBLY_VIDEO_BYTES) {
          throw new HttpError(413, "Assembly manifest exceeds 25 MiB.");
        }
        const manifestSha = sha256(manifestBuf);
        const manifestName = `${fileName.replace(/\.[^.]+$/, "")}.manifest.json`;
        const manifestMeta = {
          unitId,
          experienceLevel,
          designFingerprint,
          videoSha256: videoSha,
        };
        const mRes = await c.query<{ id: string | number }>(
          `INSERT INTO files (project_id, name, mime, kind, size, sha256, bytes, meta)
           VALUES ($1,$2,'application/json','assembly-manifest',$3,$4,$5,$6)
           RETURNING id`,
          [
            id,
            manifestName,
            manifestBuf.length,
            manifestSha,
            manifestBuf,
            JSON.stringify(manifestMeta),
          ]
        );
        manifestFileId = Number(mRes.rows[0].id);
      }

      const videoMeta = {
        unitId,
        experienceLevel,
        designFingerprint,
        durationSec,
        voiceTier,
        voiceProvider,
        voiceName,
        manifestFileId,
        transcodedFromFileId: null,
      };

      const vRes = await c.query<InsertedFileRow>(
        `INSERT INTO files (project_id, name, mime, kind, size, sha256, bytes, meta)
         VALUES ($1,$2,$3,'assembly-video',$4,$5,$6,$7)
         RETURNING id, name, mime, kind, size, sha256, meta, created_at`,
        [id, fileName, videoMime, videoBytes.length, videoSha, videoBytes, JSON.stringify(videoMeta)]
      );
      const videoRow = vRes.rows[0];
      const videoFileId = Number(videoRow.id);

      await upsertConceptAssemblyFileRow(c, {
        projectId: id,
        fileId: videoFileId,
        fileName,
        mime: videoMime,
        size: videoBytes.length,
        sha256: videoSha,
        unitId,
        experienceLevel,
        designFingerprint,
        manifestFileId,
        durationSec,
        voiceTier,
        voiceProvider,
        voiceName,
        addedBy: actor,
      });

      await logEventIn(
        c,
        id,
        "assembly.video.created",
        `Saved assembly video ${fileName} (unit ${unitId}, ${experienceLevel})`,
        {
          fileId: videoFileId,
          manifestFileId,
          unitId,
          experienceLevel,
          designFingerprint,
          durationSec,
          voiceTier,
          voiceProvider,
          voiceName,
          ...(replacedFileIds.length > 0 ? { replacedFileIds } : {}),
          size: videoBytes.length,
          mime: videoMime,
          sha256: videoSha,
        }
      );

      return { videoRow, manifestFileId };
    });

    const video = shapeSavedAssemblyVideo(
      stored.videoRow,
      designFingerprint ?? ""
    );
    // A freshly uploaded video matching the submitted fingerprint is not stale.
    if (designFingerprint) {
      video.stale = false;
    }

    return NextResponse.json(
      {
        video,
        manifestFileId: stored.manifestFileId,
      },
      { status: 201 }
    );
  },
  {
    maxBodyBytes: MAX_ASSEMBLY_VIDEO_BYTES + ASSEMBLY_MULTIPART_OVERHEAD_BYTES,
    tooLarge: "Assembly videos are limited to 25 MiB.",
  }
);
