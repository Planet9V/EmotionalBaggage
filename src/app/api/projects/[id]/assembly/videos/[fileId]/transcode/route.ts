import { NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { HttpError, notFound, recordId, requireProject, route } from "@/lib/api/route";
import {
  MAX_ASSEMBLY_VIDEO_BYTES,
  parseVoiceName,
  parseVoiceProvider,
  shapeSavedAssemblyVideo,
  upsertConceptAssemblyFileRow,
} from "@/lib/assembly/server";
import {
  ASSEMBLY_EXPERIENCE_LEVELS,
  VOICE_AUDIO_TIERS,
  type AssemblyExperienceLevel,
  type VoiceAudioTier,
} from "@/lib/assembly/types";
import { logEventIn, q, tx } from "@/lib/db";
import { sha256 } from "@/lib/hash";
import { proxyTwinscanRequest, resolveTwinscanUrl } from "@/lib/twinscan/client";

type Ctx = { params: Promise<{ id: string; fileId: string }> };

type SourceVideoRow = {
  id: string | number;
  name: string;
  mime: string;
  kind: string;
  size: number;
  sha256: string;
  bytes: Buffer;
  meta: Record<string, unknown> | null;
  created_at: Date | string;
};

type InsertedVideoRow = Omit<SourceVideoRow, "bytes">;

function baseMime(mime: string): string {
  return mime.split(";")[0]?.trim().toLowerCase() ?? "";
}

function parseExperienceLevel(val: unknown): AssemblyExperienceLevel {
  return typeof val === "string" && (ASSEMBLY_EXPERIENCE_LEVELS as readonly string[]).includes(val)
    ? (val as AssemblyExperienceLevel)
    : "beginner";
}

function parseVoiceTier(val: unknown): VoiceAudioTier | null {
  return typeof val === "string" && (VOICE_AUDIO_TIERS as readonly string[]).includes(val)
    ? (val as VoiceAudioTier)
    : null;
}

/**
 * Optionally transcodes a saved `.webm` assembly video into `.mp4` (H.264/AAC)
 * via the unified Hardware Engine (`TWINSCAN_API_URL`) ffmpeg endpoint, storing
 * the resulting MP4 as a new `assembly-video` file and `concept/files` row.
 *
 * Cleanly returns `501 Not Implemented` or `503 Service Unavailable` when running
 * standalone or when the Hardware Engine does not expose ffmpeg transcoding.
 *
 * @param _req Incoming HTTP request.
 * @param ctx Route context containing the concept `id` and numeric `fileId`.
 * @returns `201 Created` with `{ video, sourceFileId }`, or `200` if already MP4.
 */
export const POST = route(async (_req: Request, { params }: Ctx) => {
  const { id, fileId: rawFileId } = await params;
  await requireProject(id);
  const fileId = recordId(rawFileId, "That assembly video");

  const rows = await q<SourceVideoRow>(
    `SELECT id, name, mime, kind, size, sha256, bytes, meta, created_at
       FROM files
      WHERE id=$1 AND project_id=$2 AND kind='assembly-video'`,
    [fileId, id]
  );
  if (!rows.length) throw notFound("That assembly video");
  const source = rows[0];
  const sourceMeta = source.meta && typeof source.meta === "object" ? source.meta : {};
  const designFingerprint =
    typeof sourceMeta.designFingerprint === "string" && sourceMeta.designFingerprint.trim()
      ? sourceMeta.designFingerprint.trim()
      : null;

  if (baseMime(source.mime) === "video/mp4") {
    const existing = shapeSavedAssemblyVideo(source, designFingerprint ?? "");
    if (designFingerprint) existing.stale = false;
    return NextResponse.json({
      alreadyMp4: true,
      sourceFileId: fileId,
      video: existing,
    });
  }

  const twinscanUrl = await resolveTwinscanUrl().catch((err) => {
    console.error("[assembly.transcode] Failed to resolve TwinScan URL:", err);
    return null;
  });
  if (!twinscanUrl) {
    return NextResponse.json(
      {
        error:
          "Server .webm -> .mp4 transcoding is unavailable in standalone mode (TWINSCAN_API_URL is not configured). Your WebM video is already playable and downloadable.",
        configured: false,
        available: false,
      },
      { status: 501 }
    );
  }

  const actor = currentActor();
  const proxyRes = await proxyTwinscanRequest(
    "POST",
    "/api/integrations/shipwright/media/transcode?from=webm&to=mp4",
    {
      body: new Uint8Array(source.bytes),
      contentType: source.mime,
      accept: "video/mp4",
    },
    {
      workspaceId: "default",
      projectId: id,
      actor,
      apiUrl: twinscanUrl,
      maxRetries: 3,
      timeoutMs: 120_000,
    }
  );

  if (proxyRes.status === 404 || proxyRes.status === 501) {
    return NextResponse.json(
      {
        error:
          "The connected Hardware Engine does not expose ffmpeg .webm -> .mp4 transcoding yet. Keep using the WebM recording or enable ffmpeg on the Hardware Engine.",
        configured: true,
        available: false,
      },
      { status: 501 }
    );
  }

  if (proxyRes.status < 200 || proxyRes.status >= 300) {
    console.error(
      `[assembly.transcode] Hardware Engine transcode failed for file ${fileId} (HTTP ${proxyRes.status}):`,
      proxyRes.error ?? new TextDecoder().decode(proxyRes.body.subarray(0, 300))
    );
    return NextResponse.json(
      {
        error: `Hardware Engine transcode service is currently unavailable (HTTP ${proxyRes.status}).`,
        configured: true,
        available: false,
      },
      { status: 503 }
    );
  }

  const mp4Bytes = Buffer.from(proxyRes.body);
  if (mp4Bytes.length === 0) {
    throw new HttpError(502, "Hardware Engine returned an empty MP4 stream.");
  }
  if (mp4Bytes.length > MAX_ASSEMBLY_VIDEO_BYTES) {
    throw new HttpError(413, "Transcoded MP4 video exceeds the 25 MiB file store limit.");
  }

  const mp4Sha = sha256(mp4Bytes);
  const mp4Name = /\.webm$/i.test(source.name)
    ? source.name.replace(/\.webm$/i, ".mp4")
    : `${source.name}.mp4`;
  const unitId =
    typeof sourceMeta.unitId === "string" && sourceMeta.unitId.trim()
      ? sourceMeta.unitId.trim()
      : "main";
  const experienceLevel = parseExperienceLevel(sourceMeta.experienceLevel);
  const voiceTier = parseVoiceTier(sourceMeta.voiceTier);
  const voiceProvider = parseVoiceProvider(sourceMeta.voiceProvider);
  const voiceName = parseVoiceName(sourceMeta.voiceName);
  const manifestFileId =
    typeof sourceMeta.manifestFileId === "number" && Number.isInteger(sourceMeta.manifestFileId)
      ? sourceMeta.manifestFileId
      : null;
  const durationSec =
    typeof sourceMeta.durationSec === "number" && Number.isFinite(sourceMeta.durationSec)
      ? sourceMeta.durationSec
      : null;

  const mp4Meta = {
    ...sourceMeta,
    unitId,
    experienceLevel,
    designFingerprint,
    manifestFileId,
    durationSec,
    voiceTier,
    voiceProvider,
    voiceName,
    transcodedFromFileId: fileId,
    format: "mp4",
  };

  const inserted = await tx(async (c) => {
    const res = await c.query<InsertedVideoRow>(
      `INSERT INTO files (project_id, name, mime, kind, size, sha256, bytes, meta)
       VALUES ($1,$2,'video/mp4','assembly-video',$3,$4,$5,$6)
       RETURNING id, name, mime, kind, size, sha256, meta, created_at`,
      [id, mp4Name, mp4Bytes.length, mp4Sha, mp4Bytes, JSON.stringify(mp4Meta)]
    );
    const row = res.rows[0];
    const newFileId = Number(row.id);

    await upsertConceptAssemblyFileRow(c, {
      projectId: id,
      fileId: newFileId,
      fileName: mp4Name,
      mime: "video/mp4",
      size: mp4Bytes.length,
      sha256: mp4Sha,
      unitId,
      experienceLevel,
      designFingerprint,
      manifestFileId,
      durationSec,
      voiceTier,
      voiceProvider,
      voiceName,
      transcodedFromFileId: fileId,
      addedBy: actor,
    });

    await logEventIn(
      c,
      id,
      "assembly.video.transcoded",
      `Transcoded ${source.name} to ${mp4Name} (${mp4Bytes.length} bytes)`,
      {
        fileId: newFileId,
        sourceFileId: fileId,
        unitId,
        designFingerprint,
        size: mp4Bytes.length,
        sha256: mp4Sha,
      }
    );

    return row;
  });

  const video = shapeSavedAssemblyVideo(inserted, designFingerprint ?? "");
  if (designFingerprint) video.stale = false;

  return NextResponse.json(
    {
      sourceFileId: fileId,
      video,
    },
    { status: 201 }
  );
});
