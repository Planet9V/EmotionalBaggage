/**
 * 2D + 3D Video Frame Compositor, HUD Renderer, Codec Negotiator & Bitrate Budget Calculator
 * for Shipwright Virtual Assembly & Guided Wiring Studio.
 *
 * Composites each live WebGL translucent top-down 3D frame onto a single 2D canvas together with:
 * - Non-overlapping 3D->2D pin callout pills laid out via `placeTags()` (`showcaseLogic.ts`)
 * - "FLIP BOARD — UNDERSIDE PADS" inset diagram whenever an active step touches a `bottom` pad
 * - Dual 4-band (5% tan) & 5-band (1% blue) 10kΩ resistor color-code badge on voltage-divider steps
 * - Workshop HUD (unit badge, step counter, wire color/AWG/cut/strip pill, safety banner,
 *   net-class timeline scrubber, and burned-in synchronized narration subtitles).
 */
import { placeTags, type TagSpot } from "@/components/three/showcaseLogic";
import { RESISTOR_10K_BANDS } from "@/lib/assembly/hardwareFootprints";
import type { AssemblyPhase, TimedTimeline } from "@/lib/assembly/timing";
import type {
  AssemblyExperienceLevel,
  AssemblyScriptStep,
  AssemblyStepSpec,
  AssemblyUnitPlan,
  PinPadSide,
  ResistorBandSpec,
  SafetyCallout,
  TerminationKind,
} from "@/lib/assembly/types";
import type { NetClass } from "@/lib/domain/schemas";

/** Hard PostgreSQL `files.size` limit (`CHECK (size <= 26214400)` = 25 MiB). */
export const MAX_POSTGRES_VIDEO_BYTES = 26_214_400;

/** Target ceiling leaving ~1.5 MiB headroom for container/muxer overhead. */
export const SAFE_VIDEO_BUDGET_BYTES = 24_600_000;

/** Default video bitrate (1.2 Mbps) keeping 720p exports well under 25 MiB for builds <= 2 min. */
export const DEFAULT_VIDEO_BITRATE_BPS = 1_200_000;

/** Stepped-down video bitrate (850 kbps) automatically applied to builds longer than 120 seconds. */
export const LONG_BUILD_VIDEO_BITRATE_BPS = 850_000;

/** Minimum video bitrate floor (320 kbps) when clamping very long videos to stay <= 25 MiB. */
export const MIN_VIDEO_BITRATE_BPS = 320_000;

/** Duration threshold (seconds) above which video bitrate automatically steps down. */
export const LONG_BUILD_THRESHOLD_SEC = 120;

/** Default audio bitrate (96 kbps Opus / AAC) for crisp spoken voice narration. */
export const DEFAULT_AUDIO_BITRATE_BPS = 96_000;

/** Maximum duration (seconds) eligible for 1080p export within the 25 MiB database limit. */
export const HD_1080P_MAX_DURATION_SEC = 90;

/** Muxing/container overhead multiplier applied when estimating final output file size. */
export const CONTAINER_OVERHEAD_FACTOR = 1.05;

/** Pixel dimensions for a composited video frame. */
export interface CompositorResolution {
  width: number;
  height: number;
}

/** Default 720p export resolution (Postgres 25 MiB safe). */
export const DEFAULT_VIDEO_RESOLUTION: CompositorResolution = { width: 1280, height: 720 };

/** Optional Full-HD 1080p resolution for short builds (<= 90 s). */
export const HD_VIDEO_RESOLUTION: CompositorResolution = { width: 1920, height: 1080 };

/** Projected 3D->2D pin callout anchor emitted by `AssemblyVideoCanvas`. */
export interface ActivePinOverlay {
  /** Stable numeric ID required by `placeTags()`. */
  id: number;
  ref: string;
  pin: string;
  label: string;
  role: "from" | "to" | "part";
  side: PinPadSide;
  /** Horizontal position normalized to `[0, 1]` of the WebGL viewport width. */
  screenX: number;
  /** Vertical position normalized to `[0, 1]` of the WebGL viewport height. */
  screenY: number;
  accentHex: string;
  visible: boolean;
}

/** Selected `MediaRecorder` codec metadata. */
export interface RecorderCodecSelection {
  mimeType: string;
  baseMime: "video/mp4" | "video/webm";
  extension: "mp4" | "webm";
}

/** Computed bitrate and file-size budget for a video recording session. */
export interface VideoBitrateBudget {
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
  totalBitsPerSecond: number;
  estimatedBytes: number;
  estimatedMb: number;
  maxBytes: number;
  withinLimit: boolean;
  recommendedWidth: number;
  recommendedHeight: number;
  steppedDown: boolean;
}

/** Options accepted by `computeVideoBitrateBudget()`. */
export interface BitrateBudgetOptions {
  prefer1080p?: boolean;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  maxBytes?: number;
}

/** Formatted wire specification pill data rendered on the workshop HUD. */
export interface WireSpecHudBadge {
  text: string;
  colorHex: string;
  colorName: string;
  awgLabel: string;
  cutStripLabel: string;
  terminationLabel: string;
  netLabel: string;
}

/** Result indicating whether the "FLIP BOARD — UNDERSIDE PADS" inset should be drawn. */
export interface UndersideFlipInsetState {
  show: boolean;
  partRef: string;
  partLabel: string;
  pins: string[];
}

/** Structured, formatted HUD strings for a single video frame. */
export interface StepHudSummary {
  unitBadge: string;
  stepCounter: string;
  stepTitle: string;
  phaseLabel: string;
  phaseColorHex: string;
  experienceLabel: string;
  timecode: string;
  wireBadge: WireSpecHudBadge | null;
  safetyBanner: SafetyCallout | null;
  subtitleLines: string[];
  checkLabel: string | null;
}

/** Parameters passed into `AssemblyVideoCompositor.compositeFrame()`. */
export interface CompositeFrameParams {
  /** Source WebGL canvas (rendered with `preserveDrawingBuffer: true`). */
  webglCanvas: HTMLCanvasElement;
  unit: AssemblyUnitPlan;
  timeline: TimedTimeline;
  timeSec: number;
  stepIndex: number;
  step: AssemblyStepSpec;
  scriptStep?: AssemblyScriptStep | null;
  phase: AssemblyPhase;
  phaseU: number;
  experienceLevel: AssemblyExperienceLevel;
  pinOverlays: readonly ActivePinOverlay[];
  showSubtitles?: boolean;
}

/** Constructor options for `AssemblyVideoCompositor`. */
export interface AssemblyVideoCompositorOptions {
  canvas?: HTMLCanvasElement;
  width?: number;
  height?: number;
}

/** Ordered codec candidates negotiated against `MediaRecorder.isTypeSupported()`. */
export const PREFERRED_RECORDER_MIME_TYPES: readonly RecorderCodecSelection[] = [
  {
    mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    baseMime: "video/mp4",
    extension: "mp4",
  },
  {
    mimeType: "video/webm;codecs=vp9,opus",
    baseMime: "video/webm",
    extension: "webm",
  },
  {
    mimeType: "video/webm;codecs=vp8,opus",
    baseMime: "video/webm",
    extension: "webm",
  },
  {
    mimeType: "video/webm",
    baseMime: "video/webm",
    extension: "webm",
  },
];

const NET_CLASS_BAR_HEX: Record<NetClass, string> = {
  ground: "#94a3b8",
  power: "#ef4444",
  signal: "#38bdf8",
  audio: "#a855f7",
};

const TERMINATION_LABELS: Record<TerminationKind, string> = {
  solder: "Solder",
  dupont: "Dupont Plug",
  "jst-xh": "JST-XH Plug",
  "jst-ph": "JST-PH 2.0 Plug",
  "molex-kk": "Molex KK Plug",
  ferrule: "Ferrule",
  screw: "Screw Terminal",
  lug: "Solder Lug",
};

const EXPERIENCE_LABELS: Record<AssemblyExperienceLevel, string> = {
  beginner: "Beginner Guide",
  standard: "Standard Bench",
  quick: "Quick Bench",
};

const LEVEL_RANK: Record<AssemblyExperienceLevel, number> = {
  quick: 0,
  standard: 1,
  beginner: 2,
};

/**
 * Formats seconds into a crisp `MM:SS` workshop timecode.
 *
 * @param seconds - Duration or cursor position in seconds.
 * @returns Zero-padded `MM:SS` string.
 */
export function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Negotiates the best supported `MediaRecorder` codec in strict priority order:
 * `video/mp4;codecs=avc1.42E01E,mp4a.40.2` -> `video/webm;codecs=vp9,opus` ->
 * `video/webm;codecs=vp8,opus` -> `video/webm`.
 *
 * @param isTypeSupported - Optional predicate override (defaults to `MediaRecorder.isTypeSupported`).
 * @returns Best matching codec metadata, or `null` if no candidate is supported.
 */
export function selectRecorderMimeType(
  isTypeSupported?: (mimeType: string) => boolean
): RecorderCodecSelection | null {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);

  if (!checker) return null;

  for (const candidate of PREFERRED_RECORDER_MIME_TYPES) {
    try {
      if (checker(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // Ignore browser-specific query exceptions and try next candidate.
    }
  }
  return null;
}

/**
 * Computes video/audio bitrates, recommended export resolution, and estimated output size
 * constrained to Shipwright's PostgreSQL 25 MiB (`26_214_400` bytes) `files` budget.
 *
 * - Default: `1_200_000 bps` video + `96_000 bps` audio at `1280×720`.
 * - Auto-steps down to `850_000 bps` when `durationSec > 120`.
 * - Dynamically clamps video bitrate further if needed to keep estimated size under `SAFE_VIDEO_BUDGET_BYTES`.
 * - Enables `1920×1080` only when `prefer1080p` is requested AND `durationSec <= 90`.
 *
 * @param durationSec - Total timeline duration in seconds.
 * @param options - Optional resolution preference, bitrate overrides, or byte limit override.
 * @returns Complete `VideoBitrateBudget` for recorder configuration and live UI metering.
 */
export function computeVideoBitrateBudget(
  durationSec: number,
  options?: BitrateBudgetOptions
): VideoBitrateBudget {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
  const maxBytes = options?.maxBytes ?? MAX_POSTGRES_VIDEO_BYTES;
  const targetCeilingBytes = Math.min(maxBytes, SAFE_VIDEO_BUDGET_BYTES);
  const audioBitsPerSecond =
    options?.audioBitsPerSecond && options.audioBitsPerSecond > 0
      ? Math.round(options.audioBitsPerSecond)
      : DEFAULT_AUDIO_BITRATE_BPS;

  let steppedDown = false;
  let videoBitsPerSecond: number;

  if (options?.videoBitsPerSecond && options.videoBitsPerSecond > 0) {
    videoBitsPerSecond = Math.round(options.videoBitsPerSecond);
  } else if (safeDuration > LONG_BUILD_THRESHOLD_SEC) {
    videoBitsPerSecond = LONG_BUILD_VIDEO_BITRATE_BPS;
    steppedDown = true;
  } else {
    videoBitsPerSecond = DEFAULT_VIDEO_BITRATE_BPS;
  }

  const estimateBytesFor = (vBps: number): number =>
    Math.ceil(((vBps + audioBitsPerSecond) / 8) * safeDuration * CONTAINER_OVERHEAD_FACTOR);

  if (estimateBytesFor(videoBitsPerSecond) > targetCeilingBytes) {
    const maxTotalBps = Math.floor((targetCeilingBytes * 8) / (safeDuration * CONTAINER_OVERHEAD_FACTOR));
    const clampedVideo = Math.max(MIN_VIDEO_BITRATE_BPS, maxTotalBps - audioBitsPerSecond);
    if (clampedVideo < videoBitsPerSecond) {
      videoBitsPerSecond = clampedVideo;
      steppedDown = true;
    }
  }

  const totalBitsPerSecond = videoBitsPerSecond + audioBitsPerSecond;
  const estimatedBytes = estimateBytesFor(videoBitsPerSecond);
  const estimatedMb = Math.round((estimatedBytes / (1024 * 1024)) * 100) / 100;

  const allow1080p = Boolean(options?.prefer1080p) && safeDuration <= HD_1080P_MAX_DURATION_SEC && !steppedDown;
  const recommendedWidth = allow1080p ? HD_VIDEO_RESOLUTION.width : DEFAULT_VIDEO_RESOLUTION.width;
  const recommendedHeight = allow1080p ? HD_VIDEO_RESOLUTION.height : DEFAULT_VIDEO_RESOLUTION.height;

  return {
    videoBitsPerSecond,
    audioBitsPerSecond,
    totalBitsPerSecond,
    estimatedBytes,
    estimatedMb,
    maxBytes,
    withinLimit: estimatedBytes <= maxBytes,
    recommendedWidth,
    recommendedHeight,
    steppedDown,
  };
}

/**
 * Formats the wire specification pill for `wire_solder` and `wire_connect` steps.
 *
 * @param step - Active assembly step.
 * @returns Structured wire spec badge, or `null` for non-wiring steps.
 */
export function formatWireSpecBadge(step: AssemblyStepSpec): WireSpecHudBadge | null {
  if (step.kind !== "wire_solder" && step.kind !== "wire_connect") {
    return null;
  }

  const cutLabel =
    step.cutLengthMm !== null
      ? `${Math.round(step.cutLengthMm)} mm${step.lengthSource === "estimate" ? " est." : ""}`
      : "Length TBD";
  const stripVal = step.stripFromMm ?? step.stripToMm;
  const stripLabel = stripVal !== null ? `Strip ${stripVal} mm` : "";
  const cutStripLabel = stripLabel ? `${cutLabel} · ${stripLabel}` : cutLabel;

  const termFrom = TERMINATION_LABELS[step.terminationFrom] ?? step.terminationFrom;
  const termTo = TERMINATION_LABELS[step.terminationTo] ?? step.terminationTo;
  const terminationLabel = termFrom === termTo ? termFrom : `${termFrom} → ${termTo}`;
  const netLabel = step.net || step.netClass.toUpperCase();

  const text = `${step.wireColorName} · ${step.awgLabel} · ${cutStripLabel} · ${terminationLabel}`;

  return {
    text,
    colorHex: step.wireColorHex,
    colorName: step.wireColorName,
    awgLabel: step.awgLabel,
    cutStripLabel,
    terminationLabel,
    netLabel,
  };
}

/**
 * Determines whether the active step touches any underside (`side: "bottom"`) PCB pad
 * such as XIAO `BAT+` / `BAT-` pads, triggering the "FLIP BOARD — UNDERSIDE PADS" inset.
 *
 * @param step - Active assembly step.
 * @param unit - Parent assembly unit plan containing placed parts.
 * @returns Inset display metadata with affected part reference and underside pin names.
 */
export function shouldShowUndersideFlipInset(
  step: AssemblyStepSpec,
  unit: AssemblyUnitPlan
): UndersideFlipInsetState {
  const bottomPins: string[] = [];
  let partRef = "";

  if (step.kind === "wire_solder" || step.kind === "wire_connect") {
    if (step.fromPadSide === "bottom") {
      partRef = step.fromRef;
      bottomPins.push(step.fromPin);
    }
    if (step.toPadSide === "bottom") {
      if (!partRef) partRef = step.toRef;
      if (!bottomPins.includes(step.toPin)) bottomPins.push(step.toPin);
    }
  } else if (step.kind === "place_part" && step.involvesBottomPad) {
    partRef = step.partRef;
  }

  if (step.involvesBottomPad && bottomPins.length === 0) {
    const candidatePart =
      (partRef ? unit.parts.find((p) => p.ref === partRef) : null) ??
      unit.parts.find((p) => Object.values(p.pins).some((pin) => pin.side === "bottom"));
    if (candidatePart) {
      partRef = candidatePart.ref;
      for (const pin of Object.values(candidatePart.pins)) {
        if (pin.side === "bottom") bottomPins.push(pin.name);
      }
    }
  }

  const show = Boolean(step.involvesBottomPad || bottomPins.length > 0);
  const matchedPart = partRef ? unit.parts.find((p) => p.ref === partRef) : undefined;

  return {
    show,
    partRef: partRef || matchedPart?.ref || "MCU",
    partLabel: matchedPart?.title || "Controller PCB",
    pins: bottomPins.length > 0 ? bottomPins : ["BAT+", "BAT-"],
  };
}

/**
 * Determines whether the 10kΩ resistor dual color-band badge (4-band 5% tan & 5-band 1% blue)
 * should be displayed for the active step.
 *
 * @param step - Active assembly step.
 * @param unit - Parent assembly unit plan.
 * @returns Matching `ResistorBandSpec`, or `null` when the step does not involve the divider resistor.
 */
export function shouldShowResistorBandBadge(
  step: AssemblyStepSpec,
  unit: AssemblyUnitPlan
): ResistorBandSpec | null {
  const refsToCheck: string[] = [];
  if (step.kind === "place_part") {
    refsToCheck.push(step.partRef);
  } else if (step.kind === "wire_solder" || step.kind === "wire_connect") {
    refsToCheck.push(step.fromRef, step.toRef);
  }

  for (const ref of refsToCheck) {
    const part = unit.parts.find((p) => p.ref === ref);
    if (part?.resistorBands) return part.resistorBands;
    if (part && (part.footprintId === "resistor_10k_axial" || part.footprintId === "fsr_408")) {
      return RESISTOR_10K_BANDS;
    }
  }

  const textHay = `${step.title} ${step.summary} ${step.narrationCueText}`.toLowerCase();
  if (textHay.includes("10k") || textHay.includes("10 k") || textHay.includes("voltage divider")) {
    return RESISTOR_10K_BANDS;
  }
  return null;
}

/**
 * Wraps a text string cleanly into lines not exceeding `maxCharsPerLine` characters,
 * capped at `maxLines` with an ellipsis if overflow occurs.
 *
 * @param text - Input text to wrap.
 * @param maxCharsPerLine - Maximum approximate characters per line.
 * @param maxLines - Maximum number of output lines.
 * @returns Wrapped lines ready for 2D canvas rendering.
 */
export function wrapTextLines(text: string, maxCharsPerLine: number, maxLines = 2): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const limit = Math.max(12, Math.floor(maxCharsPerLine));
  const words = cleaned.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= limit) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines) {
    const joined = lines.join(" ");
    if (joined.length < cleaned.length) {
      const last = lines[maxLines - 1] ?? "";
      lines[maxLines - 1] =
        last.length >= limit - 1 ? `${last.slice(0, Math.max(1, limit - 2)).trimEnd()}…` : `${last}…`;
    }
  }

  return lines;
}

/**
 * Truncates a string with an ellipsis (`…`) so its rendered pixel width never exceeds `maxWidthPx`.
 *
 * @param text - Candidate label string.
 * @param maxWidthPx - Available horizontal width in pixels.
 * @param measureWidth - Text-width measurement function (e.g. `ctx.measureText(s).width`).
 * @returns Clipped string guaranteed to fit within `maxWidthPx` (unless `maxWidthPx <= 0`).
 */
export function truncateTextToWidth(
  text: string,
  maxWidthPx: number,
  measureWidth: (candidate: string) => number
): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned || maxWidthPx <= 0) return "";
  if (measureWidth(cleaned) <= maxWidthPx) return cleaned;

  let lo = 1;
  let hi = cleaned.length;
  let best = "…";
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = `${cleaned.slice(0, mid).trimEnd()}…`;
    if (measureWidth(candidate) <= maxWidthPx) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * Selects the highest-priority safety callout eligible for display at the given experience tier.
 *
 * @param callouts - Candidate callouts from the step and script.
 * @param experienceLevel - Active user verbosity tier.
 * @returns The most urgent visible `SafetyCallout`, or `null` if none qualify.
 */
export function selectVisibleSafetyCallout(
  callouts: readonly (SafetyCallout | null | undefined)[],
  experienceLevel: AssemblyExperienceLevel
): SafetyCallout | null {
  const userRank = LEVEL_RANK[experienceLevel];
  const severityWeight: Record<SafetyCallout["severity"], number> = {
    critical: 3,
    caution: 2,
    tip: 1,
  };

  let best: SafetyCallout | null = null;
  let bestScore = -1;

  for (const c of callouts) {
    if (!c) continue;
    const requiredRank = LEVEL_RANK[c.minLevel];
    if (userRank < requiredRank) continue;
    if (experienceLevel === "quick" && c.severity !== "critical") continue;
    if (experienceLevel === "standard" && c.severity === "tip") continue;

    const score = severityWeight[c.severity];
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/**
 * Produces all formatted HUD strings and badges for a single video frame.
 *
 * @param params - Frame metadata without canvas dependency (pure & unit-testable).
 * @returns Structured `StepHudSummary` consumed by `AssemblyVideoCompositor`.
 */
export function formatStepHudSummary(params: {
  unit: AssemblyUnitPlan;
  timeline: TimedTimeline;
  timeSec: number;
  stepIndex: number;
  step: AssemblyStepSpec;
  scriptStep?: AssemblyScriptStep | null;
  phase: AssemblyPhase;
  experienceLevel: AssemblyExperienceLevel;
  showSubtitles?: boolean;
  subtitleMaxChars?: number;
}): StepHudSummary {
  const { unit, timeline, timeSec, stepIndex, step, scriptStep, phase, experienceLevel } = params;

  const phaseMeta: Record<AssemblyPhase, { label: string; hex: string }> = {
    focus: { label: "FOCUS", hex: "#22d3ee" },
    callout: { label: step.kind === "place_part" ? "PLACE PART" : "INSPECT PINS", hex: "#38bdf8" },
    trace: { label: step.kind === "wire_connect" ? "ROUTE CABLE" : "ROUTE WIRE", hex: "#f59e0b" },
    join: {
      label:
        step.kind === "wire_connect"
          ? "CONNECT"
          : step.kind === "close_enclosure"
            ? "CLOSE LID"
            : "SOLDER JOINT",
      hex: step.kind === "wire_connect" ? "#10b981" : "#f97316",
    },
    verify: { label: "VERIFY ✓", hex: "#10b981" },
  };

  const safetyBanner = selectVisibleSafetyCallout(
    [step.safetyCallout, ...(scriptStep?.safetyCallouts ?? [])],
    experienceLevel
  );

  const rawSubtitle = scriptStep?.subtitleText || step.narrationCueText || step.summary;
  const subtitleLines =
    params.showSubtitles === false
      ? []
      : wrapTextLines(rawSubtitle, params.subtitleMaxChars ?? 92, 2);

  return {
    unitBadge: unit.label,
    stepCounter: `Step ${stepIndex + 1} / ${Math.max(1, unit.steps.length)}`,
    stepTitle: step.title,
    phaseLabel: phaseMeta[phase].label,
    phaseColorHex: phaseMeta[phase].hex,
    experienceLabel: EXPERIENCE_LABELS[experienceLevel],
    timecode: `${formatTimecode(timeSec)} / ${formatTimecode(timeline.totalDurationSec)}`,
    wireBadge: formatWireSpecBadge(step),
    safetyBanner,
    subtitleLines,
    checkLabel: phase === "verify" ? step.checkText : null,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * 2D + 3D Video Frame Compositor for Shipwright Guided Assembly.
 *
 * Blits the top-down translucent WebGL stage frame onto a 2D `<canvas>`, overlays crisp
 * non-overlapping pin callout pills (`placeTags()`), underside flip inset, 10kΩ resistor band
 * badge, safety banners, timeline scrubber, and burned-in synchronized subtitles, and exposes
 * `captureStream(fps)` for `MediaRecorder` and `toPngDataUrl()` for printable keyframe sheets.
 */
export class AssemblyVideoCompositor {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private width: number;
  private height: number;
  private previousTags: Map<number, TagSpot> = new Map();

  constructor(options?: AssemblyVideoCompositorOptions) {
    this.width = options?.width ?? DEFAULT_VIDEO_RESOLUTION.width;
    this.height = options?.height ?? DEFAULT_VIDEO_RESOLUTION.height;

    if (options?.canvas) {
      this.canvas = options.canvas;
    } else if (typeof document !== "undefined") {
      this.canvas = document.createElement("canvas");
    } else {
      throw new Error("AssemblyVideoCompositor requires a browser DOM or an injected HTMLCanvasElement.");
    }

    this.canvas.width = this.width;
    this.canvas.height = this.height;

    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to acquire 2D rendering context for AssemblyVideoCompositor.");
    }
    this.ctx = ctx;
  }

  /** Returns the underlying 2D compositor `<canvas>`. */
  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Returns current frame pixel dimensions. */
  public getResolution(): CompositorResolution {
    return { width: this.width, height: this.height };
  }

  /**
   * Resizes the compositor canvas and clears smoothed tag history so callouts reposition cleanly.
   *
   * @param width - Target frame width in pixels.
   * @param height - Target frame height in pixels.
   */
  public resize(width: number, height: number): void {
    const nextW = Math.max(320, Math.round(width));
    const nextH = Math.max(180, Math.round(height));
    if (nextW === this.width && nextH === this.height) return;
    this.width = nextW;
    this.height = nextH;
    this.canvas.width = nextW;
    this.canvas.height = nextH;
    this.previousTags.clear();
  }

  /** Resets smoothed pin callout positions (e.g. when switching units or jumping steps). */
  public resetTagLayout(): void {
    this.previousTags.clear();
  }

  /**
   * Composites one complete 2D+3D video frame onto the compositor canvas.
   *
   * @param params - Active frame inputs from `AssemblyVideoCanvas` and timeline clock.
   */
  public compositeFrame(params: CompositeFrameParams): void {
    const { ctx, width, height } = this;
    const scale = width / 1280;

    // 1. Background & WebGL 3D translucent top-down stage blit (aspect-preserving contain).
    ctx.save();
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 0, width, height);

    const src = params.webglCanvas;
    if (src.width > 0 && src.height > 0) {
      const srcAspect = src.width / src.height;
      const dstAspect = width / height;
      let drawW = width;
      let drawH = height;
      let drawX = 0;
      let drawY = 0;
      if (srcAspect > dstAspect) {
        drawH = width / srcAspect;
        drawY = (height - drawH) / 2;
      } else if (srcAspect < dstAspect) {
        drawW = height * srcAspect;
        drawX = (width - drawW) / 2;
      }
      ctx.drawImage(src, drawX, drawY, drawW, drawH);

      // 2. Non-overlapping 3D->2D pin callout pills via `placeTags()`.
      this.drawPinCallouts(params.pinOverlays, params.phase, drawX, drawY, drawW, drawH, scale);
    }

    // 3. Formatted HUD summary.
    const hud = formatStepHudSummary({
      unit: params.unit,
      timeline: params.timeline,
      timeSec: params.timeSec,
      stepIndex: params.stepIndex,
      step: params.step,
      scriptStep: params.scriptStep,
      phase: params.phase,
      experienceLevel: params.experienceLevel,
      showSubtitles: params.showSubtitles,
      subtitleMaxChars: Math.round(92 * (width >= 1600 ? 1.1 : 1)),
    });

    // 4. Top-left Workshop Header & Wire Spec Pill.
    this.drawTopLeftHud(hud, scale);

    // 5. Contextual Safety Banner (top-center/right).
    if (hud.safetyBanner) {
      this.drawSafetyBanner(hud.safetyBanner, scale);
    }

    // 6. "FLIP BOARD — UNDERSIDE PADS" inset diagram when touching bottom pads.
    const underside = shouldShowUndersideFlipInset(params.step, params.unit);
    if (underside.show) {
      this.drawUndersideFlipInset(underside, scale, Boolean(hud.safetyBanner));
    }

    // 7. 10kΩ Resistor 4-band & 5-band badge when touching the voltage divider.
    const resistor = shouldShowResistorBandBadge(params.step, params.unit);
    if (resistor) {
      this.drawResistorBandBadge(resistor, scale, hud.subtitleLines.length > 0);
    }

    // 8. Bottom Subtitle Bar & Net-Class Timeline Scrubber.
    this.drawBottomDock(hud, params.unit, params.timeline, params.timeSec, scale);

    ctx.restore();
  }

  /**
   * Captures a live `MediaStream` of the composited 2D canvas for `MediaRecorder`.
   *
   * @param fps - Target frame rate (default `30`).
   * @returns Browser `MediaStream` containing the composited video track.
   */
  public captureStream(fps = 30): MediaStream {
    if (typeof this.canvas.captureStream !== "function") {
      throw new Error("HTMLCanvasElement.captureStream() is not supported in this browser.");
    }
    return this.canvas.captureStream(fps);
  }

  /**
   * Exports the current composited frame as a PNG data URL (ideal for printable keyframe sheets).
   *
   * @returns Base64-encoded `data:image/png;base64,...` string.
   */
  public toPngDataUrl(): string {
    return this.canvas.toDataURL("image/png");
  }

  private drawPinCallouts(
    overlays: readonly ActivePinOverlay[],
    phase: AssemblyPhase,
    drawX: number,
    drawY: number,
    drawW: number,
    drawH: number,
    scale: number
  ): void {
    const visible = overlays.filter((o) => o.visible);
    if (visible.length === 0) return;

    const at = new Map<number, { x: number; y: number }>();
    const byId = new Map<number, ActivePinOverlay>();
    for (const o of visible) {
      const px = drawX + o.screenX * drawW;
      const py = drawY + o.screenY * drawH;
      at.set(o.id, { x: px, y: py });
      byId.set(o.id, o);
    }

    const layout = placeTags(
      at,
      this.previousTags,
      { width: this.width, height: this.height },
      0.35,
      Math.round(36 * scale),
      Math.round(118 * scale)
    );
    this.previousTags = layout.spots;

    const { ctx } = this;
    const fontSize = Math.round(13 * scale);
    const subFontSize = Math.round(10 * scale);
    ctx.textBaseline = "middle";

    for (const [id, spot] of layout.spots) {
      const anchor = at.get(id);
      const item = byId.get(id);
      if (!anchor || !item) continue;

      const accent = phase === "verify" ? "#10b981" : item.accentHex;
      const rolePrefix = item.role === "from" ? "FROM · " : item.role === "to" ? "TO · " : "";
      const mainText = `${rolePrefix}${item.label}`;
      const subText = item.side === "bottom" ? "UNDERSIDE PAD" : "";

      ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const mainW = ctx.measureText(mainText).width;
      ctx.font = `700 ${subFontSize}px ui-sans-serif, system-ui, sans-serif`;
      const subW = subText ? ctx.measureText(subText).width : 0;

      const padX = Math.round(10 * scale);
      const pillW = Math.max(mainW, subW) + padX * 2;
      const pillH = Math.round((subText ? 36 : 26) * scale);
      const pillX = spot.side < 0 ? Math.max(12 * scale, spot.x - pillW) : Math.min(this.width - pillW - 12 * scale, spot.x);
      const pillY = Math.max(96 * scale, Math.min(this.height - 130 * scale, spot.y - pillH / 2));

      const attachX = spot.side < 0 ? pillX + pillW : pillX;
      const attachY = pillY + pillH / 2;

      // Leader line with crisp elbow.
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      const elbowX = anchor.x + (attachX - anchor.x) * 0.45;
      ctx.lineTo(elbowX, attachY);
      ctx.lineTo(attachX, attachY);
      ctx.stroke();

      // Target pad anchor dot.
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 4.2 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0b1120";
      ctx.lineWidth = 1.5 * scale;
      ctx.stroke();

      // Pill body.
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6 * scale);
      ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(1.5, 1.75 * scale);
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(mainText, pillX + padX, subText ? pillY + 12 * scale : pillY + pillH / 2);

      if (subText) {
        ctx.fillStyle = "#fbbf24";
        ctx.font = `700 ${subFontSize}px ui-sans-serif, system-ui, sans-serif`;
        ctx.fillText(subText, pillX + padX, pillY + 26 * scale);
      }
      ctx.restore();
    }
  }

  private drawTopLeftHud(hud: StepHudSummary, scale: number): void {
    const { ctx } = this;
    const x = Math.round(20 * scale);
    const y = Math.round(18 * scale);

    ctx.save();
    // Header card background.
    const cardW = Math.round(520 * scale);
    const cardH = Math.round((hud.wireBadge ? 98 : 66) * scale);
    drawRoundedRect(ctx, x, y, cardW, cardH, 10 * scale);
    ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();

    // Row 1: Unit badge + Step counter + Phase badge + Experience badge (never collide).
    const row1Y = y + Math.round(20 * scale);
    ctx.textBaseline = "middle";
    const rightRow1Label = `${hud.stepCounter} · ${hud.experienceLabel}`;
    ctx.font = `600 ${Math.round(12 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const rightRow1W = ctx.measureText(rightRow1Label).width;
    const stepTextX = x + cardW - 14 * scale;
    ctx.textAlign = "right";
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(rightRow1Label, stepTextX, row1Y);
    ctx.textAlign = "left";

    const maxUnitW = Math.max(120 * scale, cardW - rightRow1W - 40 * scale);
    ctx.font = `700 ${Math.round(11 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#38bdf8";
    const clippedUnit = truncateTextToWidth(
      hud.unitBadge.toUpperCase(),
      maxUnitW,
      (s) => ctx.measureText(s).width
    );
    ctx.fillText(clippedUnit, x + 14 * scale, row1Y);

    // Phase pill on right of row 2 (measured first so title clips cleanly before pill).
    const row2Y = y + Math.round(46 * scale);
    ctx.font = `700 ${Math.round(10.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const phaseW = ctx.measureText(hud.phaseLabel).width + 16 * scale;
    const phaseH = 20 * scale;
    const phaseX = x + cardW - phaseW - 12 * scale;
    const phaseY = row2Y - phaseH / 2;
    drawRoundedRect(ctx, phaseX, phaseY, phaseW, phaseH, 10 * scale);
    ctx.fillStyle = hud.phaseColorHex;
    ctx.fill();
    ctx.fillStyle = "#0b1120";
    ctx.textAlign = "center";
    ctx.fillText(hud.phaseLabel, phaseX + phaseW / 2, row2Y + 0.5 * scale);
    ctx.textAlign = "left";

    // Row 2: Step title clipped strictly before phase pill.
    ctx.font = `700 ${Math.round(16 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#f8fafc";
    const maxTitleW = Math.max(140 * scale, phaseX - (x + 14 * scale) - 12 * scale);
    const clippedTitle = truncateTextToWidth(
      hud.stepTitle,
      maxTitleW,
      (s) => ctx.measureText(s).width
    );
    ctx.fillText(clippedTitle, x + 14 * scale, row2Y);

    // Row 3: Wire spec pill (color swatch + AWG + cut/strip mm + termination).
    if (hud.wireBadge) {
      const row3Y = y + Math.round(78 * scale);
      const swatchR = 6.5 * scale;
      const swatchX = x + 21 * scale;

      ctx.beginPath();
      ctx.arc(swatchX, row3Y, swatchR, 0, Math.PI * 2);
      ctx.fillStyle = hud.wireBadge.colorHex;
      ctx.fill();
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 1.4 * scale;
      ctx.stroke();

      ctx.font = `600 ${Math.round(12 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(hud.wireBadge.text, x + 36 * scale, row3Y);
    }

    ctx.restore();
  }

  private drawSafetyBanner(callout: SafetyCallout, scale: number): void {
    const { ctx, width } = this;
    const palette =
      callout.severity === "critical"
        ? { bg: "rgba(127, 29, 29, 0.92)", border: "#ef4444", badge: "#fca5a5", icon: "⚠ CRITICAL" }
        : callout.severity === "caution"
          ? { bg: "rgba(120, 53, 15, 0.92)", border: "#f59e0b", badge: "#fde68a", icon: "⚡ CAUTION" }
          : { bg: "rgba(12, 74, 110, 0.9)", border: "#38bdf8", badge: "#bae6fd", icon: "ℹ BENCH TIP" };

    const cardW = Math.round(390 * scale);
    const x = width - cardW - Math.round(20 * scale);
    const y = Math.round(18 * scale);
    const bodyLines = wrapTextLines(callout.body, 52, 2);
    const cardH = Math.round((44 + bodyLines.length * 15) * scale);

    ctx.save();
    drawRoundedRect(ctx, x, y, cardW, cardH, 10 * scale);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();

    ctx.textBaseline = "middle";
    ctx.font = `800 ${Math.round(10.5 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = palette.badge;
    ctx.fillText(`${palette.icon} · ${callout.title.toUpperCase()}`, x + 12 * scale, y + 18 * scale);

    ctx.font = `500 ${Math.round(11.5 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#f8fafc";
    bodyLines.forEach((line, idx) => {
      ctx.fillText(line, x + 12 * scale, y + (36 + idx * 15) * scale);
    });
    ctx.restore();
  }

  private drawUndersideFlipInset(
    inset: UndersideFlipInsetState,
    scale: number,
    hasSafetyBanner: boolean
  ): void {
    const { ctx, width } = this;
    const cardW = Math.round(224 * scale);
    const cardH = Math.round(154 * scale);
    const x = width - cardW - Math.round(20 * scale);
    const y = Math.round((hasSafetyBanner ? 110 : 18) * scale);

    ctx.save();
    drawRoundedRect(ctx, x, y, cardW, cardH, 10 * scale);
    ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
    ctx.fill();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();

    ctx.textBaseline = "middle";
    ctx.font = `800 ${Math.round(10.5 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#fbbf24";
    ctx.fillText("↻ FLIP BOARD — UNDERSIDE PADS", x + 12 * scale, y + 18 * scale);

    ctx.font = `500 ${Math.round(10 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(`${inset.partRef} bottom view`, x + 12 * scale, y + 34 * scale);

    // Draw mini bottom-view XIAO PCB diagram.
    const pcbW = Math.round(78 * scale);
    const pcbH = Math.round(86 * scale);
    const pcbX = x + Math.round(20 * scale);
    const pcbY = y + Math.round(48 * scale);

    drawRoundedRect(ctx, pcbX, pcbY, pcbW, pcbH, 5 * scale);
    ctx.fillStyle = "#18181b";
    ctx.fill();
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();

    // USB-C edge indicator at top.
    drawRoundedRect(ctx, pcbX + pcbW * 0.28, pcbY - 3 * scale, pcbW * 0.44, 12 * scale, 2 * scale);
    ctx.fillStyle = "#94a3b8";
    ctx.fill();

    // Gold BAT+ and BAT- underside pads.
    const padY = pcbY + Math.round(30 * scale);
    const batPlusX = pcbX + pcbW * 0.34;
    const batMinusX = pcbX + pcbW * 0.66;
    const padSize = Math.round(13 * scale);

    // BAT+ pad (red highlight ring)
    ctx.fillStyle = "#eab308";
    ctx.fillRect(batPlusX - padSize / 2, padY - padSize / 2, padSize, padSize);
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 2 * scale;
    ctx.strokeRect(batPlusX - padSize / 2 - 2 * scale, padY - padSize / 2 - 2 * scale, padSize + 4 * scale, padSize + 4 * scale);

    // BAT- pad (slate highlight ring)
    ctx.fillStyle = "#eab308";
    ctx.fillRect(batMinusX - padSize / 2, padY - padSize / 2, padSize, padSize);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2 * scale;
    ctx.strokeRect(batMinusX - padSize / 2 - 2 * scale, padY - padSize / 2 - 2 * scale, padSize + 4 * scale, padSize + 4 * scale);

    ctx.textAlign = "center";
    ctx.font = `700 ${Math.round(9.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = "#fca5a5";
    ctx.fillText("BAT+", batPlusX, padY + 18 * scale);
    ctx.fillStyle = "#93c5fd";
    ctx.fillText("BAT-", batMinusX, padY + 18 * scale);
    ctx.textAlign = "left";

    // Legend on right side of inset.
    const legX = pcbX + pcbW + Math.round(12 * scale);
    ctx.font = `700 ${Math.round(10.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = "#fca5a5";
    ctx.fillText("BAT+  RED (+)", legX, pcbY + 24 * scale);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText("BAT-  BLK (-)", legX, pcbY + 42 * scale);

    ctx.font = `500 ${Math.round(9.5 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("Verify polarity", legX, pcbY + 64 * scale);
    ctx.fillText("before power!", legX, pcbY + 77 * scale);

    ctx.restore();
  }

  private drawResistorBandBadge(
    spec: ResistorBandSpec,
    scale: number,
    hasSubtitles: boolean
  ): void {
    const { ctx, width, height } = this;
    const cardW = Math.round(288 * scale);
    const cardH = Math.round(112 * scale);
    const x = width - cardW - Math.round(20 * scale);
    const bottomOffset = hasSubtitles ? 108 : 54;
    const y = height - cardH - Math.round(bottomOffset * scale);

    ctx.save();
    drawRoundedRect(ctx, x, y, cardW, cardH, 10 * scale);
    ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
    ctx.fill();
    ctx.strokeStyle = "rgba(210, 180, 140, 0.75)";
    ctx.lineWidth = 1.5 * scale;
    ctx.stroke();

    ctx.textBaseline = "middle";
    ctx.font = `800 ${Math.round(11 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#fde68a";
    ctx.fillText(`${spec.label} DIVIDER RESISTOR`, x + 12 * scale, y + 18 * scale);

    ctx.font = `600 ${Math.round(9.5 * scale)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "#34d399";
    ctx.fillText("Non-polarized — either direction works", x + 12 * scale, y + 34 * scale);

    const drawMiniResistor = (
      rowY: number,
      bodyHex: string,
      bandHexes: readonly string[],
      caption: string
    ) => {
      const leadX0 = x + 14 * scale;
      const bodyX = x + 28 * scale;
      const bodyW = 64 * scale;
      const bodyH = 16 * scale;

      // Axial leads.
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.moveTo(leadX0, rowY);
      ctx.lineTo(bodyX + bodyW + 14 * scale, rowY);
      ctx.stroke();

      // Resistor body.
      drawRoundedRect(ctx, bodyX, rowY - bodyH / 2, bodyW, bodyH, 5 * scale);
      ctx.fillStyle = bodyHex;
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.5)";
      ctx.lineWidth = 1 * scale;
      ctx.stroke();

      // Color bands.
      const bandW = 5.2 * scale;
      const spacing = (bodyW - 14 * scale) / Math.max(1, bandHexes.length - 1);
      bandHexes.forEach((hex, idx) => {
        const bx = bodyX + 7 * scale + idx * spacing - bandW / 2;
        ctx.fillStyle = hex;
        ctx.fillRect(bx, rowY - bodyH / 2 + 1 * scale, bandW, bodyH - 2 * scale);
      });

      // Text label.
      ctx.font = `600 ${Math.round(9.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(caption, bodyX + bodyW + 22 * scale, rowY);
    };

    drawMiniResistor(
      y + 62 * scale,
      spec.fourBand.bodyColorHex,
      spec.fourBand.bandHexes,
      `4-band (${spec.fourBand.tolerancePct}%): ${spec.fourBand.bands.map((b) => b.slice(0, 3)).join("-")}`
    );

    drawMiniResistor(
      y + 90 * scale,
      spec.fiveBand.bodyColorHex,
      spec.fiveBand.bandHexes,
      `5-band (${spec.fiveBand.tolerancePct}%): ${spec.fiveBand.bands.map((b) => b.slice(0, 3)).join("-")}`
    );

    ctx.restore();
  }

  private drawBottomDock(
    hud: StepHudSummary,
    unit: AssemblyUnitPlan,
    timeline: TimedTimeline,
    timeSec: number,
    scale: number
  ): void {
    const { ctx, width, height } = this;
    const marginX = Math.round(20 * scale);
    const barW = width - marginX * 2;

    ctx.save();

    // Burned-in synchronized narration subtitle bar.
    if (hud.subtitleLines.length > 0) {
      const subH = Math.round((hud.subtitleLines.length > 1 ? 54 : 36) * scale);
      const subY = height - Math.round(42 * scale) - subH;
      const subW = Math.min(barW, Math.round(940 * scale));
      const subX = (width - subW) / 2;

      drawRoundedRect(ctx, subX, subY, subW, subH, 8 * scale);
      ctx.fillStyle = "rgba(2, 6, 23, 0.86)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 1 * scale;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `500 ${Math.round(14.5 * scale)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = "#f8fafc";

      if (hud.subtitleLines.length === 1) {
        ctx.fillText(hud.subtitleLines[0], width / 2, subY + subH / 2);
      } else {
        ctx.fillText(hud.subtitleLines[0], width / 2, subY + subH * 0.34);
        ctx.fillText(hud.subtitleLines[1], width / 2, subY + subH * 0.7);
      }
      ctx.textAlign = "left";
    }

    // Continuity verify chip when in verify phase.
    if (hud.checkLabel) {
      ctx.font = `700 ${Math.round(11 * scale)}px ui-sans-serif, system-ui, sans-serif`;
      const trimmedCheck =
        hud.checkLabel.length > 64 ? `${hud.checkLabel.slice(0, 63).trimEnd()}…` : hud.checkLabel;
      const chipText = `✓ ${trimmedCheck}`;
      const chipW = Math.min(barW, ctx.measureText(chipText).width + 24 * scale);
      const chipH = 24 * scale;
      const chipX = marginX;
      const chipY = height - Math.round((hud.subtitleLines.length > 0 ? 128 : 74) * scale);
      drawRoundedRect(ctx, chipX, chipY, chipW, chipH, 12 * scale);
      ctx.fillStyle = "rgba(6, 78, 59, 0.92)";
      ctx.fill();
      ctx.strokeStyle = "#10b981";
      ctx.lineWidth = 1.2 * scale;
      ctx.stroke();
      ctx.fillStyle = "#d1fae5";
      ctx.textBaseline = "middle";
      ctx.fillText(chipText, chipX + 12 * scale, chipY + chipH / 2);
    }

    // Bottom timeline bar.
    const trackY = height - Math.round(24 * scale);
    const trackH = Math.round(8 * scale);
    const timecodeW = Math.round(108 * scale);
    const trackW = Math.max(120, barW - timecodeW - 12 * scale);

    drawRoundedRect(ctx, marginX, trackY, trackW, trackH, 4 * scale);
    ctx.fillStyle = "rgba(30, 41, 59, 0.9)";
    ctx.fill();

    const total = Math.max(0.001, timeline.totalDurationSec);
    for (let i = 0; i < timeline.steps.length; i++) {
      const ts = timeline.steps[i];
      const spec = unit.steps[i];
      const segX = marginX + (ts.tStart / total) * trackW;
      const segW = Math.max(2, ((ts.tEnd - ts.tStart) / total) * trackW - 1.5);
      let segColor = "#10b981";
      if (spec && (spec.kind === "wire_solder" || spec.kind === "wire_connect")) {
        segColor = NET_CLASS_BAR_HEX[spec.netClass] ?? "#38bdf8";
      } else if (spec?.kind === "prep") {
        segColor = "#64748b";
      } else if (spec?.kind === "check_power") {
        segColor = "#f59e0b";
      }
      ctx.fillStyle = timeSec >= ts.tStart ? segColor : "rgba(100, 116, 139, 0.35)";
      ctx.fillRect(segX, trackY, segW, trackH);
    }

    // Playhead dot.
    const progressRatio = Math.max(0, Math.min(1, timeSec / total));
    const headX = marginX + progressRatio * trackW;
    ctx.beginPath();
    ctx.arc(headX, trackY + trackH / 2, 5.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
    ctx.strokeStyle = "#0ea5e9";
    ctx.lineWidth = 2 * scale;
    ctx.stroke();

    // Timecode readout on bottom-right.
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${Math.round(12 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(hud.timecode, width - marginX, trackY + trackH / 2);
    ctx.textAlign = "left";

    ctx.restore();
  }
}
