import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { z } from "zod";
import { currentActor } from "@/lib/actor";
import { body, HttpError, notFound, route } from "@/lib/api/route";
import { generateAssemblyScript } from "@/lib/assembly/script";
import { hasLocalEspeakBinary, loadProjectAssemblyContext } from "@/lib/assembly/server";
import { buildTimedTimeline, estimateSpeechSeconds } from "@/lib/assembly/timing";
import {
  assemblyExperienceLevelSchema,
  assemblyScriptSchema,
  VOICE_AUDIO_TIERS,
  type AssemblyScript,
  type StepVoiceClip,
  type StepVoiceManifest,
  type VoiceAudioTier,
} from "@/lib/assembly/types";
import { q } from "@/lib/db";
import { sha256 } from "@/lib/hash";
import { proxyTwinscanRequest, resolveTwinscanUrl } from "@/lib/twinscan/client";
import { decodeAudio } from "@/lib/voice/decode";
import { envelopeOf } from "@/lib/voice/envelope";
import { integratedLoudness } from "@/lib/voice/loudness";
import { getSpeechSynthesizer, SpeechError, type SpeechSynthesizer } from "@/lib/voice/speech";

const execFileAsync = promisify(execFile);

type Ctx = { params: Promise<{ id: string }> };

const narrateRequestSchema = z.object({
  unitId: z.string().trim().min(1).max(64).optional(),
  experienceLevel: assemblyExperienceLevelSchema.default("beginner"),
  script: assemblyScriptSchema.optional(),
  voiceChoice: z
    .object({
      model: z.string().trim().min(1).max(120).optional(),
      voice: z.string().trim().min(1).max(120).optional(),
      speed: z.number().finite().min(0.25).max(4).optional(),
    })
    .optional(),
  preferredTier: z.enum(["auto", ...VOICE_AUDIO_TIERS]).default("auto"),
});

type CachedAudioRow = {
  id: string | number;
  mime: string;
  meta: Record<string, unknown> | null;
};

const MAX_TTS_ATTEMPTS = 3;
const MAX_ENVELOPE_POINTS = 120;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildCacheKey(params: {
  spokenText: string;
  provider: string;
  model: string;
  voice: string;
  speed: number;
}): string {
  return createHash("sha256")
    .update(
      `${params.spokenText}\u0000${params.provider}\u0000${params.model}\u0000${params.voice}\u0000${params.speed}`
    )
    .digest("hex");
}

function downsampleEnvelope(env: Uint8Array): number[] {
  if (!env.length) return [];
  const step = Math.max(1, Math.ceil(env.length / MAX_ENVELOPE_POINTS));
  const out: number[] = [];
  for (let i = 0; i < env.length; i += step) {
    let peak = 0;
    const end = Math.min(env.length, i + step);
    for (let j = i; j < end; j++) {
      if (env[j]! > peak) peak = env[j]!;
    }
    out.push(Math.round((peak / 255) * 1000) / 1000);
  }
  return out;
}

async function lookupCachedAudio(
  projectId: string,
  cacheKey: string
): Promise<{
  fileId: number;
  mime: string;
  seconds: number;
  lufs: number | null;
  envelope: number[];
} | null> {
  const rows = await q<CachedAudioRow>(
    `SELECT id, mime, meta
       FROM files
      WHERE project_id=$1 AND kind='assembly-audio' AND meta->>'cacheKey'=$2
      ORDER BY id DESC
      LIMIT 1`,
    [projectId, cacheKey]
  );
  if (!rows.length) return null;
  const row = rows[0];
  const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
  const seconds = typeof meta.seconds === "number" && Number.isFinite(meta.seconds) && meta.seconds > 0
    ? meta.seconds
    : null;
  if (seconds === null) return null;
  const lufs = typeof meta.lufs === "number" && Number.isFinite(meta.lufs) ? meta.lufs : null;
  const envelope = Array.isArray(meta.envelope)
    ? (meta.envelope as unknown[]).filter((n): n is number => typeof n === "number" && Number.isFinite(n))
    : [];
  return {
    fileId: Number(row.id),
    mime: row.mime,
    seconds,
    lufs,
    envelope,
  };
}

async function storeCachedAudio(params: {
  projectId: string;
  stepId: string;
  unitId: string;
  experienceLevel: string;
  cacheKey: string;
  provider: string;
  model: string;
  voice: string;
  speed: number;
  audioBytes: Uint8Array;
}): Promise<{
  fileId: number;
  mime: string;
  seconds: number;
  lufs: number | null;
  envelope: number[];
}> {
  const decoded = await decodeAudio(params.audioBytes);
  const seconds = Math.round(decoded.seconds * 1000) / 1000;
  const lufs = integratedLoudness(decoded.samples, decoded.sampleRate);
  const envelope = downsampleEnvelope(envelopeOf(decoded.samples, decoded.sampleRate));
  const ext = decoded.mime === "audio/wav" ? "wav" : "mp3";
  const safeStep = params.stepId.replace(/[^\w.-]+/g, "_");
  const fileName = `assembly-${safeStep}-${params.cacheKey.slice(0, 10)}.${ext}`;
  const buf = Buffer.from(params.audioBytes);
  const digest = sha256(buf);
  const meta = {
    cacheKey: params.cacheKey,
    stepId: params.stepId,
    unitId: params.unitId,
    experienceLevel: params.experienceLevel,
    provider: params.provider,
    model: params.model,
    voice: params.voice,
    speed: params.speed,
    seconds,
    lufs,
    envelope,
  };

  const rows = await q<{ id: string | number }>(
    `INSERT INTO files (project_id, name, mime, kind, size, sha256, bytes, meta)
     VALUES ($1,$2,$3,'assembly-audio',$4,$5,$6,$7)
     RETURNING id`,
    [params.projectId, fileName, decoded.mime, buf.length, digest, buf, JSON.stringify(meta)]
  );

  return {
    fileId: Number(rows[0].id),
    mime: decoded.mime,
    seconds,
    lufs,
    envelope,
  };
}

async function synthesizeTier1WithRetry(
  synth: SpeechSynthesizer,
  spokenText: string,
  speed?: number
): Promise<Uint8Array> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= MAX_TTS_ATTEMPTS; attempt++) {
    try {
      const result = await synth.synthesize(spokenText, {
        ...(speed !== undefined ? { speed } : {}),
        timeoutMs: 30_000,
      });
      return result.audio;
    } catch (err) {
      lastError = err;
      const status = err instanceof SpeechError ? err.status : undefined;
      console.error(`[assembly.narrate] Tier 1 TTS attempt ${attempt}/${MAX_TTS_ATTEMPTS} failed:`, err);
      // Do not retry non-transient 4xx errors (except 429 rate limiting)
      if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
        break;
      }
      if (attempt < MAX_TTS_ATTEMPTS) {
        await sleep(250 * 2 ** (attempt - 1));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Tier 1 speech synthesis failed.");
}

async function synthesizeEspeakAudio(params: {
  projectId: string;
  spokenText: string;
  speed: number;
  twinscanUrl: string | null;
  localEspeakAvailable: boolean;
  engineEspeakDisabled: { value: boolean };
}): Promise<Uint8Array | null> {
  if (params.twinscanUrl && !params.engineEspeakDisabled.value) {
    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({ text: params.spokenText, speed: params.speed, format: "wav" })
      );
      const res = await proxyTwinscanRequest(
        "POST",
        "/api/integrations/shipwright/media/espeak",
        { body: payload, contentType: "application/json", accept: "audio/wav" },
        {
          workspaceId: "default",
          projectId: params.projectId,
          actor: currentActor(),
          apiUrl: params.twinscanUrl,
          maxRetries: MAX_TTS_ATTEMPTS,
          timeoutMs: 20_000,
        }
      );
      if (res.status >= 200 && res.status < 300 && res.body.byteLength > 44) {
        return res.body;
      }
      if (res.status === 404 || res.status === 501) {
        params.engineEspeakDisabled.value = true;
      }
      console.error(
        `[assembly.narrate] Hardware Engine espeak returned HTTP ${res.status}; falling back.`
      );
    } catch (err) {
      console.error("[assembly.narrate] Hardware Engine espeak request failed:", err);
    }
  }

  if (params.localEspeakAvailable) {
    try {
      const wpm = Math.round(Math.max(80, Math.min(320, 165 * params.speed)));
      const { stdout } = await execFileAsync(
        "espeak-ng",
        ["--stdout", "-s", String(wpm), params.spokenText],
        { encoding: "buffer", maxBuffer: 4 * 1024 * 1024, timeout: 15_000 }
      );
      if (stdout.byteLength > 44) {
        return new Uint8Array(stdout);
      }
    } catch (err) {
      console.error("[assembly.narrate] Local espeak-ng invocation failed:", err);
    }
  }

  return null;
}

/**
 * Synthesizes or retrieves cached step-by-step voice narration for an assembly unit
 * using the 3-tier offline-friendly fallback ladder:
 * - Tier 1 (`tier1_admin_tts`): Admin -> Voice synthesizer (local Kokoro or OpenRouter),
 *   decoded via `decodeAudio()`, analyzed with `envelopeOf()` + `integratedLoudness()`,
 *   and content-addressed in PostgreSQL `files` (`kind: "assembly-audio"`).
 * - Tier 2 (`tier2_espeak`): Optional offline `espeak-ng` via unified Hardware Engine
 *   or local `espeak-ng` binary, also decoded and cached in `files`.
 * - Tier 3 (`tier3_captions_chimes`): Clean offline captions + Web Audio chimes manifest.
 *
 * @param req Incoming HTTP request with `{ unitId?, experienceLevel?, script?, voiceChoice?, preferredTier? }`.
 * @param ctx Route context containing the Shipwright concept `id`.
 * @returns JSON `StepVoiceManifest` with `audioTier`, `clips`, `totalDurationSec`, and monotonic `timeline`.
 */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const parsed = await body(req, narrateRequestSchema);
  const ctx = await loadProjectAssemblyContext(id);

  if (!ctx.plan.units.length && !parsed.script) {
    throw new HttpError(400, "This concept does not have any hardware units to narrate yet.");
  }

  let script: AssemblyScript;
  if (parsed.script) {
    script = parsed.script;
  } else {
    const unit = parsed.unitId
      ? ctx.plan.units.find((u) => u.unitId === parsed.unitId)
      : ctx.plan.units[0];
    if (!unit) throw notFound(`Unit ${parsed.unitId}`);
    script = generateAssemblyScript(unit, parsed.experienceLevel, {
      designFingerprint: ctx.readiness.designFingerprint,
      ercWarnings: ctx.ercWarnings,
    });
  }

  const allowTier1 =
    parsed.preferredTier === "auto" || parsed.preferredTier === "tier1_admin_tts";
  const allowTier2 =
    parsed.preferredTier === "auto" || parsed.preferredTier === "tier2_espeak";

  const tier1Setup = allowTier1
    ? await getSpeechSynthesizer(parsed.voiceChoice ?? {}).catch((err) => {
        console.error("[assembly.narrate] Failed to load speech synthesizer:", err);
        return { configured: false as const, reason: "Speech synthesizer could not be loaded." };
      })
    : { configured: false as const, reason: "Tier 1 skipped by caller preference." };

  const twinscanUrl = allowTier2
    ? await resolveTwinscanUrl().catch((err) => {
        console.error("[assembly.narrate] Failed to resolve TwinScan URL:", err);
        return null;
      })
    : null;
  const localEspeakAvailable = allowTier2 ? await hasLocalEspeakBinary() : false;
  const engineEspeakDisabled = { value: false };

  const clips: StepVoiceClip[] = [];
  const notices: string[] = [];
  let tier1Failed = false;

  for (const step of script.steps) {
    let clip: StepVoiceClip | null = null;

    // Tier 1: Configured Admin -> Voice (Kokoro or OpenRouter)
    if (tier1Setup.configured && !tier1Failed) {
      const provider = tier1Setup.settings.provider;
      const model = tier1Setup.settings.model;
      const voice = tier1Setup.settings.voice;
      const speed =
        provider === "kokoro"
          ? tier1Setup.settings.speed
          : parsed.voiceChoice?.speed ?? 1;
      const cacheKey = buildCacheKey({
        spokenText: step.spokenText,
        provider,
        model,
        voice,
        speed,
      });

      try {
        const hit = await lookupCachedAudio(id, cacheKey);
        if (hit) {
          clip = {
            stepId: step.stepId,
            contentHash: step.contentHash,
            tier: "tier1_admin_tts",
            fileId: hit.fileId,
            audioUrl: `/api/files/${hit.fileId}?inline=1`,
            mime: hit.mime,
            seconds: hit.seconds,
            lufs: hit.lufs,
            envelope: hit.envelope,
            cached: true,
          };
        } else {
          const audioBytes = await synthesizeTier1WithRetry(
            tier1Setup.synth,
            step.spokenText,
            provider === "openrouter" ? parsed.voiceChoice?.speed : undefined
          );
          const stored = await storeCachedAudio({
            projectId: id,
            stepId: step.stepId,
            unitId: script.unitId,
            experienceLevel: script.experienceLevel,
            cacheKey,
            provider,
            model,
            voice,
            speed,
            audioBytes,
          });
          clip = {
            stepId: step.stepId,
            contentHash: step.contentHash,
            tier: "tier1_admin_tts",
            fileId: stored.fileId,
            audioUrl: `/api/files/${stored.fileId}?inline=1`,
            mime: stored.mime,
            seconds: stored.seconds,
            lufs: stored.lufs,
            envelope: stored.envelope,
            cached: false,
          };
        }
      } catch (err) {
        tier1Failed = true;
        const msg = err instanceof Error ? err.message : "Voice synthesis failed.";
        console.error(
          `[assembly.narrate] Tier 1 synthesis failed on step ${step.stepId}; falling back:`,
          err
        );
        notices.push(`Configured voice provider failed (${msg}); fell back to offline narration.`);
      }
    }

    // Tier 2: Offline espeak-ng via unified Hardware Engine or local binary
    if (!clip && allowTier2 && (twinscanUrl || localEspeakAvailable)) {
      const speed = parsed.voiceChoice?.speed ?? 1;
      const cacheKey = buildCacheKey({
        spokenText: step.spokenText,
        provider: "espeak-ng",
        model: "espeak-ng",
        voice: "en",
        speed,
      });

      try {
        const hit = await lookupCachedAudio(id, cacheKey);
        if (hit) {
          clip = {
            stepId: step.stepId,
            contentHash: step.contentHash,
            tier: "tier2_espeak",
            fileId: hit.fileId,
            audioUrl: `/api/files/${hit.fileId}?inline=1`,
            mime: hit.mime,
            seconds: hit.seconds,
            lufs: hit.lufs,
            envelope: hit.envelope,
            cached: true,
          };
        } else {
          const wavBytes = await synthesizeEspeakAudio({
            projectId: id,
            spokenText: step.spokenText,
            speed,
            twinscanUrl,
            localEspeakAvailable,
            engineEspeakDisabled,
          });
          if (wavBytes) {
            const stored = await storeCachedAudio({
              projectId: id,
              stepId: step.stepId,
              unitId: script.unitId,
              experienceLevel: script.experienceLevel,
              cacheKey,
              provider: "espeak-ng",
              model: "espeak-ng",
              voice: "en",
              speed,
              audioBytes: wavBytes,
            });
            clip = {
              stepId: step.stepId,
              contentHash: step.contentHash,
              tier: "tier2_espeak",
              fileId: stored.fileId,
              audioUrl: `/api/files/${stored.fileId}?inline=1`,
              mime: stored.mime,
              seconds: stored.seconds,
              lufs: stored.lufs,
              envelope: stored.envelope,
              cached: false,
            };
          }
        }
      } catch (err) {
        console.error(`[assembly.narrate] Tier 2 espeak failed on step ${step.stepId}:`, err);
      }
    }

    // Tier 3: Clean offline captions + Web Audio step-transition chimes
    if (!clip) {
      const estimated = estimateSpeechSeconds(step.wordCount);
      clip = {
        stepId: step.stepId,
        contentHash: step.contentHash,
        tier: "tier3_captions_chimes",
        fileId: null,
        audioUrl: null,
        mime: null,
        seconds: estimated > 0 ? estimated : step.defaultDurationSec,
        lufs: null,
        cached: false,
      };
    }

    clips.push(clip);
  }

  const audioDurationsByStepId: Record<string, number | null> = {};
  for (const clip of clips) {
    audioDurationsByStepId[clip.stepId] = clip.fileId !== null ? clip.seconds : null;
  }

  const timeline = buildTimedTimeline(
    script.steps.map((s) => ({
      id: s.stepId,
      index: s.index,
      defaultDurationSec: s.defaultDurationSec,
      wordCount: s.wordCount,
    })),
    audioDurationsByStepId
  );

  const resolvedTier: VoiceAudioTier = clips.some((c) => c.tier === "tier1_admin_tts")
    ? "tier1_admin_tts"
    : clips.some((c) => c.tier === "tier2_espeak")
      ? "tier2_espeak"
      : "tier3_captions_chimes";

  if (resolvedTier === "tier3_captions_chimes" && !notices.length && !tier1Setup.configured) {
    notices.push(
      `${tier1Setup.reason} Playing with synchronized captions and Web Audio step chimes.`
    );
  }

  const manifest: StepVoiceManifest = {
    projectId: id,
    unitId: script.unitId,
    experienceLevel: script.experienceLevel,
    designFingerprint: script.designFingerprint,
    tier: resolvedTier,
    ...(notices.length ? { notice: notices[0] } : {}),
    clips,
    totalDurationSec: timeline.totalDurationSec,
  };

  const resolvedProvider =
    resolvedTier === "tier1_admin_tts" && tier1Setup.configured
      ? tier1Setup.settings.provider
      : resolvedTier === "tier2_espeak"
        ? "espeak"
        : "browser";
  const resolvedVoiceName =
    resolvedTier === "tier1_admin_tts" && tier1Setup.configured
      ? tier1Setup.settings.voice
      : resolvedTier === "tier2_espeak"
        ? "en"
        : null;

  return NextResponse.json({
    ...manifest,
    audioTier: manifest.tier,
    provider: resolvedProvider,
    voice: resolvedVoiceName,
    timeline,
  });
});
