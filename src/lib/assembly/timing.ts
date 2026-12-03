/**
 * Single source of truth for Guided Assembly step timing, audio pre/post-roll,
 * and normalized 5-phase visual progress `u ∈ [0, 1]`.
 *
 * Shared by both the Three.js 3D stage clock and the Web Audio `AudioContext`
 * narration scheduler so spoken audio and visual cues never drift or overlap.
 */

/** Silence padding before step narration begins, giving the camera time to settle (seconds). */
export const PRE_ROLL_SEC = 0.5;

/** Silence padding after step narration ends, holding the verified continuity cue (seconds). */
export const POST_ROLL_SEC = 0.9;

/** Default speech pacing fallback (words per second) when no synthesized audio duration exists. */
export const WORDS_PER_SECOND = 2.3;

/** Hard lower bound on any step duration so visual phases remain legible (seconds). */
export const MIN_STEP_DURATION_SEC = 2.5;

/** Ordered animation phases spanning normalized step progress `u ∈ [0, 1]`. */
export const ASSEMBLY_PHASES = ["focus", "callout", "trace", "join", "verify"] as const;
export type AssemblyPhase = (typeof ASSEMBLY_PHASES)[number];

/** Normalized `[start, end]` intervals for the 5 animation phases of a step. */
export const PHASE_BOUNDARIES: Record<AssemblyPhase, readonly [number, number]> = {
  focus: [0.0, 0.18],
  callout: [0.18, 0.32],
  trace: [0.32, 0.68],
  join: [0.68, 0.88],
  verify: [0.88, 1.0],
};

/** Phase state evaluated at normalized step progress `u ∈ [0, 1]`. */
export interface PhaseSnapshot {
  phase: AssemblyPhase;
  /** Global step progress clamped to `[0, 1]`. */
  u: number;
  /** Progress within the active phase clamped to `[0, 1]`. */
  localProgress: number;
}

/** Input descriptor needed to schedule a step onto the master timeline. */
export interface TimelineStepInput {
  id: string;
  index?: number;
  defaultDurationSec: number;
  wordCount?: number;
}

/** Scheduled monotonic window for one step on the master audio-visual timeline. */
export interface TimedStep {
  stepId: string;
  index: number;
  durationSec: number;
  tStart: number;
  tEnd: number;
  /** Exact wall-clock offset where narration audio begins (`tStart + PRE_ROLL_SEC`). */
  audioStartSec: number;
  /** Latest wall-clock offset where narration audio finishes (`tEnd - POST_ROLL_SEC`). */
  audioEndSec: number;
}

/** Complete monotonic timeline across all steps of an assembly unit. */
export interface TimedTimeline {
  steps: TimedStep[];
  totalDurationSec: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Estimates spoken narration duration from a word count using `WORDS_PER_SECOND`.
 *
 * @param wordCount - Number of words in the step's spoken script.
 * @returns Estimated narration length in seconds (`0` for non-positive inputs).
 */
export function estimateSpeechSeconds(wordCount: number): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 0;
  return round3(wordCount / WORDS_PER_SECOND);
}

/**
 * Computes the locked visual+audio duration for a single assembly step.
 *
 * Applies `max(MIN_STEP_DURATION_SEC, defaultDurationSec, spokenSec + PRE_ROLL_SEC + POST_ROLL_SEC)`
 * where `spokenSec` uses `audioSeconds` when provided and positive, otherwise falls back to
 * `wordCount / WORDS_PER_SECOND`.
 *
 * @param defaultDurationSec - Baseline visual animation duration in seconds.
 * @param audioSeconds - Measured audio clip duration in seconds, if synthesized.
 * @param wordCount - Optional spoken word count fallback when audio duration is absent.
 * @returns Locked step duration in seconds rounded to milliseconds.
 */
export function computeStepDurationSec(
  defaultDurationSec: number,
  audioSeconds?: number | null,
  wordCount?: number
): number {
  const baseDefault =
    Number.isFinite(defaultDurationSec) && defaultDurationSec > 0
      ? defaultDurationSec
      : MIN_STEP_DURATION_SEC;

  let spokenSec = 0;
  if (typeof audioSeconds === "number" && Number.isFinite(audioSeconds) && audioSeconds > 0) {
    spokenSec = audioSeconds;
  } else if (typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount > 0) {
    spokenSec = wordCount / WORDS_PER_SECOND;
  }

  const paddedSpoken = spokenSec > 0 ? spokenSec + PRE_ROLL_SEC + POST_ROLL_SEC : 0;
  return round3(Math.max(MIN_STEP_DURATION_SEC, baseDefault, paddedSpoken));
}

/**
 * Builds a contiguous, strictly monotonic `[tStart, tEnd]` master timeline for a sequence of steps.
 *
 * @param steps - Ordered step timing descriptors.
 * @param audioDurationsSec - Optional map (`stepId -> seconds`) or positional array of measured audio durations.
 * @returns Monotonic `TimedTimeline` with per-step audio start/end anchors and total duration.
 */
export function buildTimedTimeline(
  steps: readonly TimelineStepInput[],
  audioDurationsSec?: Record<string, number | null | undefined> | readonly (number | null | undefined)[]
): TimedTimeline {
  const timed: TimedStep[] = [];
  let cursor = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const measured = Array.isArray(audioDurationsSec)
      ? audioDurationsSec[i]
      : (audioDurationsSec as Record<string, number | null | undefined> | undefined)?.[step.id];

    const durationSec = computeStepDurationSec(step.defaultDurationSec, measured, step.wordCount);
    const tStart = round3(cursor);
    const tEnd = round3(cursor + durationSec);
    const audioStartSec = round3(tStart + PRE_ROLL_SEC);
    const audioEndSec = round3(Math.max(audioStartSec, tEnd - POST_ROLL_SEC));

    timed.push({
      stepId: step.id,
      index: step.index ?? i + 1,
      durationSec,
      tStart,
      tEnd,
      audioStartSec,
      audioEndSec,
    });

    cursor = tEnd;
  }

  return {
    steps: timed,
    totalDurationSec: round3(cursor),
  };
}

/**
 * Resolves the active 5-phase animation state for a normalized step progress `u ∈ [0, 1]`.
 *
 * Phases:
 * - `0.00..0.18`: `focus` (camera glide + target pad highlight)
 * - `0.18..0.32`: `callout` (part placement / pin callout pills)
 * - `0.32..0.68`: `trace` (wire sweep + stripped tips / connector housing)
 * - `0.68..0.88`: `join` (solder iron fillet glow OR plug-in seating click)
 * - `0.88..1.00`: `verify` (continuity emerald pulse + checkmark lock)
 *
 * @param u - Normalized step progress (clamped to `[0, 1]`).
 * @returns Active phase name, clamped global `u`, and normalized `localProgress ∈ [0, 1]`.
 */
export function phaseAt(u: number): PhaseSnapshot {
  const clamped = Number.isFinite(u) ? Math.max(0, Math.min(1, u)) : 0;

  for (let i = 0; i < ASSEMBLY_PHASES.length; i++) {
    const phase = ASSEMBLY_PHASES[i];
    const [start, end] = PHASE_BOUNDARIES[phase];
    const isLast = i === ASSEMBLY_PHASES.length - 1;
    if (clamped < end || isLast) {
      const span = Math.max(1e-6, end - start);
      const localProgress = Math.max(0, Math.min(1, (clamped - start) / span));
      return { phase, u: clamped, localProgress };
    }
  }

  return { phase: "verify", u: 1, localProgress: 1 };
}

/**
 * Looks up the active `TimedStep`, normalized progress `u`, and animation phase at any playback time.
 *
 * @param timeline - Master timeline returned by `buildTimedTimeline`.
 * @param timeSec - Current playback clock time in seconds.
 * @returns Active step snapshot, or `null` when the timeline has no steps.
 */
export function stepAtTime(
  timeline: TimedTimeline,
  timeSec: number
): { step: TimedStep; stepIndex: number; u: number; phase: PhaseSnapshot } | null {
  if (!timeline.steps.length) return null;
  const clampedTime = Number.isFinite(timeSec)
    ? Math.max(0, Math.min(timeline.totalDurationSec, timeSec))
    : 0;

  for (let i = 0; i < timeline.steps.length; i++) {
    const step = timeline.steps[i];
    const isLast = i === timeline.steps.length - 1;
    if (clampedTime < step.tEnd || isLast) {
      const span = Math.max(1e-6, step.tEnd - step.tStart);
      const u = Math.max(0, Math.min(1, (clampedTime - step.tStart) / span));
      return { step, stepIndex: i, u, phase: phaseAt(u) };
    }
  }

  const last = timeline.steps[timeline.steps.length - 1];
  return { step: last, stepIndex: timeline.steps.length - 1, u: 1, phase: phaseAt(1) };
}
