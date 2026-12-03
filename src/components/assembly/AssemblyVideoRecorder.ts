/**
 * Frame-Locked AudioContext + MediaRecorder Video Exporter for Shipwright Guided Assembly.
 *
 * Eliminates A/V drift by making the Web Audio `AudioContext` hardware clock the single master
 * timeline:
 * 1. Fetches & decodes Tier 1/2 step narration clips upfront (`decodeAudioData`), normalizes each
 *    clip to `-16 LUFS` via a `GainNode`, and schedules them at `t0 + step.tStart + PRE_ROLL_SEC`.
 * 2. In Tier 3 (or for any step without an audio blob), synthesizes gentle Web Audio
 *    `OscillatorNode` step-transition & verify chimes so exported videos always carry clean audio.
 * 3. Drives `stageHandle.renderAtTime(audioCtx.currentTime - t0)` -> `compositor.compositeFrame()`
 *    inside `requestAnimationFrame`, muxed with `MediaStreamAudioDestinationNode` via `MediaRecorder`.
 * 4. Guards against backgrounded tabs (`visibilitychange`) and enforces Shipwright's <= 25 MiB
 *    PostgreSQL bitrate budget.
 */
import { PRE_ROLL_SEC, stepAtTime, type TimedTimeline } from "@/lib/assembly/timing";
import type {
  AssemblyExperienceLevel,
  AssemblyScript,
  AssemblyUnitPlan,
  StepVoiceClip,
  StepVoiceManifest,
  VoiceAudioTier,
} from "@/lib/assembly/types";
import type { AssemblyVideoCanvasHandle } from "./AssemblyVideoCanvas";
import {
  AssemblyVideoCompositor,
  computeVideoBitrateBudget,
  selectRecorderMimeType,
  type CompositorResolution,
  type VideoBitrateBudget,
} from "./AssemblyVideoCompositor";

/** Target loudness normalization level (LUFS) for exported voiceover audio. */
export const TARGET_NARRATION_LUFS = -16;

/** Live recording progress update emitted during audio prep, frame capture, and finalization. */
export interface RecordingProgress {
  phase: "preparing_audio" | "recording" | "finalizing";
  /** Percentage complete in `[0, 100]`. */
  pct: number;
  elapsedSec: number;
  totalDurationSec: number;
  stepIndex: number;
  stepCount: number;
  estimatedMb: number;
  audioTier: VoiceAudioTier;
}

/** Options accepted by `recordAssemblyVideo()`. */
export interface RecordAssemblyVideoOptions {
  unit: AssemblyUnitPlan;
  script: AssemblyScript;
  timeline: TimedTimeline;
  voiceManifest?: StepVoiceManifest | null;
  stageHandle: AssemblyVideoCanvasHandle;
  compositor: AssemblyVideoCompositor;
  experienceLevel: AssemblyExperienceLevel;
  showSubtitles?: boolean;
  fps?: number;
  resolution?: CompositorResolution;
  prefer1080p?: boolean;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  signal?: AbortSignal;
  onProgress?: (progress: RecordingProgress) => void;
}

/** Final muxed video output ready for preview playback, download, or Postgres upload. */
export interface RecordedAssemblyVideo {
  blob: Blob;
  mimeType: string;
  baseMime: "video/mp4" | "video/webm";
  extension: "mp4" | "webm";
  durationSec: number;
  width: number;
  height: number;
  sizeBytes: number;
  audioTier: VoiceAudioTier;
  stepCount: number;
  bitrateBudget: VideoBitrateBudget;
}

/** Scheduled Web Audio cue for Tier 3 step-transition & verify chimes. */
export interface StepChimeCue {
  stepId: string;
  offsetSec: number;
  freqHz: number;
  durationSec: number;
  gain: number;
  kind: "step_start" | "verify";
}

/** Typed error thrown when recording is aborted by tab backgrounding or an `AbortSignal`. */
export class AssemblyRecordingAbortedError extends Error {
  public readonly reason: "tab_hidden" | "user_abort";

  constructor(message: string, reason: "tab_hidden" | "user_abort") {
    super(message);
    this.name = "AssemblyRecordingAbortedError";
    this.reason = reason;
  }
}

/**
 * Computes linear gain multiplier to normalize a clip from `measuredLufs` to `targetLufs`
 * (defaults to `-16 LUFS`), clamped safely to `[0.25, 3.0]` to avoid distortion.
 *
 * @param measuredLufs - Measured integrated loudness in LUFS, or `null`/`undefined` if unknown.
 * @param targetLufs - Target loudness in LUFS (default `-16`).
 * @returns Clamped linear Web Audio `GainNode.gain` value.
 */
export function computeLufsGain(
  measuredLufs: number | null | undefined,
  targetLufs = TARGET_NARRATION_LUFS
): number {
  if (typeof measuredLufs !== "number" || !Number.isFinite(measuredLufs)) {
    return 1.0;
  }
  const deltaDb = targetLufs - measuredLufs;
  const linear = Math.pow(10, deltaDb / 20);
  const clamped = Math.max(0.25, Math.min(3.0, linear));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Builds deterministic subtle Web Audio step-transition and verify chime cues for Tier 3
 * (or for any step that lacks a synthesized voice blob).
 *
 * @param timeline - Master timeline across all unit steps.
 * @param stepIdsWithAudio - Optional set of step IDs that already have decoded speech audio.
 * @returns Ordered list of gentle sine-wave `StepChimeCue` entries.
 */
export function buildStepChimeSchedule(
  timeline: TimedTimeline,
  stepIdsWithAudio?: ReadonlySet<string>
): StepChimeCue[] {
  const cues: StepChimeCue[] = [];
  for (const step of timeline.steps) {
    if (stepIdsWithAudio?.has(step.stepId)) continue;
    // Soft two-note ascending marimba-like cue at step start.
    cues.push({
      stepId: step.stepId,
      offsetSec: Math.round((step.tStart + 0.08) * 1000) / 1000,
      freqHz: 440,
      durationSec: 0.18,
      gain: 0.075,
      kind: "step_start",
    });
    cues.push({
      stepId: step.stepId,
      offsetSec: Math.round((step.tStart + 0.24) * 1000) / 1000,
      freqHz: 554.37,
      durationSec: 0.22,
      gain: 0.065,
      kind: "step_start",
    });
    // Gentle verification chime when continuity check locks in (`u = 0.88`).
    const verifyOffset = step.tStart + step.durationSec * 0.88;
    if (verifyOffset < step.tEnd - 0.15) {
      cues.push({
        stepId: step.stepId,
        offsetSec: Math.round(verifyOffset * 1000) / 1000,
        freqHz: 659.25,
        durationSec: 0.2,
        gain: 0.055,
        kind: "verify",
      });
    }
  }
  return cues;
}

async function fetchAudioBufferWithRetry(url: string, attempts = 3, signal?: AbortSignal): Promise<ArrayBuffer> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) {
      throw new AssemblyRecordingAbortedError("Assembly video export cancelled.", "user_abort");
    }
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching voice clip ${url}`);
      }
      return await response.arrayBuffer();
    } catch (err) {
      if (signal?.aborted) {
        throw new AssemblyRecordingAbortedError("Assembly video export cancelled.", "user_abort");
      }
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }
  throw lastError;
}

function scheduleChimeCue(
  audioCtx: AudioContext,
  targetNode: AudioNode,
  t0: number,
  cue: StepChimeCue
): OscillatorNode {
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(cue.freqHz, t0 + cue.offsetSec);

  const start = t0 + cue.offsetSec;
  const end = start + cue.durationSec;
  gainNode.gain.setValueAtTime(0.0001, start);
  gainNode.gain.exponentialRampToValueAtTime(Math.max(0.001, cue.gain), start + 0.02);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gainNode);
  gainNode.connect(targetNode);
  osc.start(start);
  osc.stop(end + 0.02);
  return osc;
}

/**
 * Records a complete, frame-locked 2D+3D Guided Assembly video with synchronized voice narration
 * (or Tier 3 chimes) using `AudioContext` as the master clock and `MediaRecorder` for encoding.
 *
 * @param options - Unit plan, script, timeline, optional voice manifest, stage handle, and compositor.
 * @returns Promise resolving to the recorded `Blob` and full video metadata.
 */
export async function recordAssemblyVideo(
  options: RecordAssemblyVideoOptions
): Promise<RecordedAssemblyVideo> {
  const {
    unit,
    script,
    timeline,
    voiceManifest,
    stageHandle,
    compositor,
    experienceLevel,
    showSubtitles = true,
    fps = 30,
    signal,
    onProgress,
  } = options;

  if (!timeline.steps.length || timeline.totalDurationSec <= 0) {
    throw new Error("Cannot record assembly video: timeline has no steps.");
  }

  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("Video export is not supported in this environment (MediaRecorder unavailable).");
  }

  const codec = selectRecorderMimeType();
  if (!codec) {
    throw new Error("No supported MP4 or WebM codec found in MediaRecorder.");
  }

  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    throw new AssemblyRecordingAbortedError(
      "Cannot start export while the browser tab is in the background. Keep this tab active during export.",
      "tab_hidden"
    );
  }

  const budget = computeVideoBitrateBudget(timeline.totalDurationSec, {
    prefer1080p: options.prefer1080p,
    videoBitsPerSecond: options.videoBitsPerSecond,
    audioBitsPerSecond: options.audioBitsPerSecond,
  });

  const targetWidth = options.resolution?.width ?? budget.recommendedWidth;
  const targetHeight = options.resolution?.height ?? budget.recommendedHeight;
  compositor.resize(targetWidth, targetHeight);
  compositor.resetTagLayout();

  const audioTier: VoiceAudioTier = voiceManifest?.tier ?? "tier3_captions_chimes";

  const AudioCtxCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) {
    throw new Error("Web Audio AudioContext is unavailable in this browser.");
  }

  const audioCtx = new AudioCtxCtor();
  const activeNodes: Array<{ stop?: () => void; disconnect: () => void }> = [];
  let mediaStream: MediaStream | null = null;
  let canvasStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let rafId: number | null = null;

  const cleanup = async () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    for (const node of activeNodes) {
      try {
        node.stop?.();
      } catch {
        // Ignore already-stopped nodes.
      }
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes.
      }
    }
    activeNodes.length = 0;

    if (canvasStream) {
      canvasStream.getTracks().forEach((t) => t.stop());
      canvasStream = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    if (audioCtx.state !== "closed") {
      try {
        await audioCtx.close();
      } catch {
        // Ignore close races.
      }
    }
  };

  try {
    if (audioCtx.state === "suspended") {
      await audioCtx.resume();
    }

    // 1. Upfront Tier 1 / Tier 2 audio fetch & decode.
    const clipsByStepId = new Map<string, StepVoiceClip>();
    if (voiceManifest) {
      for (const clip of voiceManifest.clips) {
        if (clip.audioUrl) {
          clipsByStepId.set(clip.stepId, clip);
        }
      }
    }

    const decodedByStepId = new Map<string, { buffer: AudioBuffer; lufs: number | null | undefined }>();
    const totalToFetch = clipsByStepId.size;
    let fetchedCount = 0;

    onProgress?.({
      phase: "preparing_audio",
      pct: 0,
      elapsedSec: 0,
      totalDurationSec: timeline.totalDurationSec,
      stepIndex: 0,
      stepCount: timeline.steps.length,
      estimatedMb: budget.estimatedMb,
      audioTier,
    });

    for (const [stepId, clip] of clipsByStepId.entries()) {
      if (signal?.aborted) {
        throw new AssemblyRecordingAbortedError("Assembly video export cancelled.", "user_abort");
      }
      if (!clip.audioUrl) continue;
      try {
        const raw = await fetchAudioBufferWithRetry(clip.audioUrl, 3, signal);
        const decoded = await audioCtx.decodeAudioData(raw.slice(0));
        decodedByStepId.set(stepId, { buffer: decoded, lufs: clip.lufs });
      } catch (err) {
        if (err instanceof AssemblyRecordingAbortedError) throw err;
        console.error(`[AssemblyVideoRecorder] Voice clip decode failed for ${stepId}; using step chime fallback:`, err);
      }
      fetchedCount += 1;
      onProgress?.({
        phase: "preparing_audio",
        pct: Math.round((fetchedCount / Math.max(1, totalToFetch)) * 10),
        elapsedSec: 0,
        totalDurationSec: timeline.totalDurationSec,
        stepIndex: 0,
        stepCount: timeline.steps.length,
        estimatedMb: budget.estimatedMb,
        audioTier,
      });
    }

    // 2. Build AudioContext master routing graph: Sources -> LUFS Gain -> Limiter -> MediaStreamDestination.
    const dest = audioCtx.createMediaStreamDestination();
    const limiter = audioCtx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2, audioCtx.currentTime);
    limiter.knee.setValueAtTime(6, audioCtx.currentTime);
    limiter.ratio.setValueAtTime(8, audioCtx.currentTime);
    limiter.attack.setValueAtTime(0.005, audioCtx.currentTime);
    limiter.release.setValueAtTime(0.08, audioCtx.currentTime);
    limiter.connect(dest);
    activeNodes.push(limiter);

    const t0 = audioCtx.currentTime + 0.12;

    // Near-silent keepalive carrier across totalDurationSec so MediaRecorder always receives audio packets.
    const keepaliveOsc = audioCtx.createOscillator();
    const keepaliveGain = audioCtx.createGain();
    keepaliveOsc.frequency.setValueAtTime(30, t0);
    keepaliveGain.gain.setValueAtTime(0.00001, t0);
    keepaliveOsc.connect(keepaliveGain);
    keepaliveGain.connect(limiter);
    keepaliveOsc.start(t0);
    keepaliveOsc.stop(t0 + timeline.totalDurationSec + 0.25);
    activeNodes.push(keepaliveOsc, keepaliveGain);

    // Schedule decoded Tier 1 / Tier 2 voice narration clips at `t0 + step.tStart + PRE_ROLL_SEC`.
    const stepIdsWithAudio = new Set<string>();
    for (const timedStep of timeline.steps) {
      const entry = decodedByStepId.get(timedStep.stepId);
      if (!entry) continue;
      const src = audioCtx.createBufferSource();
      src.buffer = entry.buffer;
      const gainNode = audioCtx.createGain();
      gainNode.gain.setValueAtTime(computeLufsGain(entry.lufs, TARGET_NARRATION_LUFS), t0);
      src.connect(gainNode);
      gainNode.connect(limiter);
      src.start(t0 + timedStep.tStart + PRE_ROLL_SEC);
      activeNodes.push(src, gainNode);
      stepIdsWithAudio.add(timedStep.stepId);
    }

    // Schedule subtle Tier 3 (or missing-clip) step-transition chimes into `dest`.
    const chimeCues = buildStepChimeSchedule(timeline, stepIdsWithAudio);
    for (const cue of chimeCues) {
      const osc = scheduleChimeCue(audioCtx, limiter, t0, cue);
      activeNodes.push(osc);
    }

    // 3. Render initial frame at t = 0 before starting MediaRecorder.
    const scriptByStepId = new Map(script.steps.map((s) => [s.stepId, s]));
    const compositeAt = (elapsedSec: number) => {
      const snapshot = stageHandle.renderAtTime(elapsedSec);
      const webglCanvas = stageHandle.getWebGLCanvas();
      if (snapshot && webglCanvas) {
        compositor.compositeFrame({
          webglCanvas,
          unit,
          timeline,
          timeSec: elapsedSec,
          stepIndex: snapshot.stepIndex,
          step: snapshot.step,
          scriptStep: scriptByStepId.get(snapshot.step.id) ?? null,
          phase: snapshot.phase,
          phaseU: snapshot.u,
          experienceLevel,
          pinOverlays: snapshot.activePinOverlays,
          showSubtitles,
        });
      }
      return snapshot;
    };

    compositeAt(0);

    // 4. Combine composited 2D video track + AudioContext MediaStream audio track.
    canvasStream = compositor.captureStream(fps);
    const tracks: MediaStreamTrack[] = [
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ];
    mediaStream = new MediaStream(tracks);

    const chunks: Blob[] = [];
    let recordedBytes = 0;

    recorder = new MediaRecorder(mediaStream, {
      mimeType: codec.mimeType,
      videoBitsPerSecond: budget.videoBitsPerSecond,
      audioBitsPerSecond: budget.audioBitsPerSecond,
    });

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
        recordedBytes += ev.data.size;
      }
    };

    // 5. Run frame-locked RAF loop synchronized to `audioCtx.currentTime - t0` with visibilitychange guard.
    const blob = await new Promise<Blob>((resolve, reject) => {
      let settled = false;

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        detachListeners();
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        try {
          if (recorder && recorder.state !== "inactive") {
            recorder.stop();
          }
        } catch {
          // Ignore recorder stop race during abort.
        }
        reject(err);
      };

      const onVisibilityChange = () => {
        if (document.visibilityState === "hidden") {
          fail(
            new AssemblyRecordingAbortedError(
              "Export aborted because the browser tab moved to the background. Keep this tab active while exporting.",
              "tab_hidden"
            )
          );
        }
      };

      const onSignalAbort = () => {
        fail(new AssemblyRecordingAbortedError("Assembly video export cancelled.", "user_abort"));
      };

      const detachListeners = () => {
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onVisibilityChange);
        }
        signal?.removeEventListener("abort", onSignalAbort);
      };

      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibilityChange);
      }
      signal?.addEventListener("abort", onSignalAbort, { once: true });

      if (!recorder) {
        fail(new Error("MediaRecorder failed to initialize."));
        return;
      }

      recorder.onerror = (ev) => {
        const errMsg =
          (ev as Event & { error?: DOMException }).error?.message || "MediaRecorder encoding error.";
        fail(new Error(errMsg));
      };

      recorder.onstop = () => {
        if (settled) return;
        settled = true;
        detachListeners();
        resolve(new Blob(chunks, { type: codec.baseMime }));
      };

      recorder.start(500);

      const tick = () => {
        if (settled) return;
        const elapsed = Math.max(0, audioCtx.currentTime - t0);
        const clamped = Math.min(timeline.totalDurationSec, elapsed);
        const snapshot = compositeAt(clamped);
        const active = stepAtTime(timeline, clamped);

        const pct = Math.min(
          99,
          Math.round(10 + (clamped / Math.max(0.001, timeline.totalDurationSec)) * 89)
        );
        const liveMb =
          recordedBytes > 0
            ? Math.round((recordedBytes / (1024 * 1024)) * 100) / 100
            : Math.round(
                ((clamped / Math.max(0.001, timeline.totalDurationSec)) * budget.estimatedMb) * 100
              ) / 100;

        onProgress?.({
          phase: clamped >= timeline.totalDurationSec ? "finalizing" : "recording",
          pct,
          elapsedSec: Math.round(clamped * 100) / 100,
          totalDurationSec: timeline.totalDurationSec,
          stepIndex: snapshot?.stepIndex ?? active?.stepIndex ?? 0,
          stepCount: timeline.steps.length,
          estimatedMb: liveMb,
          audioTier,
        });

        if (elapsed >= timeline.totalDurationSec) {
          rafId = null;
          if (recorder && recorder.state !== "inactive") {
            recorder.stop();
          }
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    });

    onProgress?.({
      phase: "finalizing",
      pct: 100,
      elapsedSec: timeline.totalDurationSec,
      totalDurationSec: timeline.totalDurationSec,
      stepIndex: timeline.steps.length - 1,
      stepCount: timeline.steps.length,
      estimatedMb: Math.round((blob.size / (1024 * 1024)) * 100) / 100,
      audioTier,
    });

    return {
      blob,
      mimeType: codec.mimeType,
      baseMime: codec.baseMime,
      extension: codec.extension,
      durationSec: timeline.totalDurationSec,
      width: targetWidth,
      height: targetHeight,
      sizeBytes: blob.size,
      audioTier,
      stepCount: timeline.steps.length,
      bitrateBudget: budget,
    };
  } finally {
    await cleanup();
  }
}
