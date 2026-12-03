"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Film,
  Layers,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Tag,
  Video,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/switch";
import { ErrorLine } from "@/components/ui/states";
import {
  AssemblyVideoCanvas,
  type AssemblyCameraMode,
  type AssemblyFrameSnapshot,
  type AssemblyVideoCanvasHandle,
  type EnclosureViewMode,
} from "./AssemblyVideoCanvas";
import {
  AssemblyVideoCompositor,
  DEFAULT_VIDEO_RESOLUTION,
  formatTimecode,
  formatWireSpecBadge,
  selectVisibleSafetyCallout,
  shouldShowResistorBandBadge,
  shouldShowUndersideFlipInset,
  type ActivePinOverlay,
} from "./AssemblyVideoCompositor";
import { LivePinCalloutOverlay } from "./LivePinCalloutOverlay";
import {
  AssemblyRecordingAbortedError,
  recordAssemblyVideo,
  type RecordingProgress,
} from "./AssemblyVideoRecorder";
import {
  fetchAssemblyJson,
  readinessBadgeMeta,
  SavedAssemblyVideosGallery,
  voiceTierLabel,
  type AssemblyReadinessPayload,
  type SavedAssemblyVideoClient,
} from "./SavedAssemblyVideosBanner";
import {
  buildTimedTimeline,
  stepAtTime,
  type AssemblyPhase,
  type TimedTimeline,
} from "@/lib/assembly/timing";
import type {
  AssemblyExperienceLevel,
  AssemblyScript,
  AssemblyStepSpec,
  AssemblyUnitPlan,
  SafetyCallout,
  StepVoiceManifest,
  VoiceAudioTier,
} from "@/lib/assembly/types";
import type { NetClass } from "@/lib/domain/schemas";

const EXPERIENCE_STORAGE_KEY = "shipwright.assembly.experienceLevel";
const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5] as const;

const EXPERIENCE_OPTIONS: ReadonlyArray<{
  value: AssemblyExperienceLevel;
  label: string;
  hint: string;
}> = [
  { value: "beginner", label: "Beginner", hint: "Full technique tips & safety callouts" },
  { value: "standard", label: "Standard", hint: "Clear step cues & key cautions" },
  { value: "quick", label: "Quick Bench", hint: "Concise pin-to-pin & critical alerts only" },
];

const VIEW_MODE_OPTIONS: ReadonlyArray<{
  value: EnclosureViewMode;
  label: string;
}> = [
  { value: "xray", label: "X-Ray Enclosure" },
  { value: "electronics", label: "Electronics Only" },
  { value: "solid", label: "Solid Shell" },
];

const NET_SEGMENT_BG: Record<NetClass, string> = {
  ground: "bg-slate-400",
  power: "bg-red-500",
  signal: "bg-sky-400",
  audio: "bg-purple-500",
};

/** Printable safety summary emitted alongside captured top-down keyframe PNGs. */
export interface PrintableSafetySummary {
  unitLabel: string;
  experienceLevel: AssemblyExperienceLevel;
  partCount: number;
  wireCount: number;
  callouts: SafetyCallout[];
  capturedAt: string;
}

/** External step-jump request triggered by `StepCard` ("Watch in 3D"). */
export interface AssemblyFocusRequest {
  /** Wire item ID, step ID, wire name, or part reference to locate in the 3D timeline. */
  token: string;
  /** Monotonic nonce so repeated clicks on the same step re-trigger focus. */
  nonce: number;
}

/** Props accepted by `VirtualAssemblyStudio`. */
export interface VirtualAssemblyStudioProps {
  projectId: string;
  projectName?: string;
  /** Jump to a specific wire/step from the Build Sheet StepCard list. */
  focusRequest?: AssemblyFocusRequest | null;
  /** Callback delivering an annotated top-down PNG data URL + safety summary for `@media print`. */
  onCaptureKeyframe?: (dataUrl: string, summary: PrintableSafetySummary) => void;
  /** Initial expanded state (defaults to `true`). */
  defaultOpen?: boolean;
}

interface ScriptApiResponse {
  script: AssemblyScript;
  polished: boolean;
  polishFallbackReason: string | null;
}

interface NarrateApiResponse extends StepVoiceManifest {
  audioTier: VoiceAudioTier;
  provider: "kokoro" | "openrouter" | "espeak" | "browser";
  voice?: string | null;
  timeline: TimedTimeline;
}

function arePinOverlaysEqual(
  a: readonly ActivePinOverlay[],
  b: readonly ActivePinOverlay[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (
      !right ||
      left.id !== right.id ||
      left.label !== right.label ||
      left.role !== right.role ||
      left.side !== right.side ||
      left.visible !== right.visible ||
      left.accentHex !== right.accentHex ||
      Math.abs(left.screenX - right.screenX) >= 0.002 ||
      Math.abs(left.screenY - right.screenY) >= 0.002
    ) {
      return false;
    }
  }
  return true;
}

function readPersistedExperience(): AssemblyExperienceLevel {
  if (typeof window === "undefined") return "beginner";
  try {
    const raw = window.localStorage.getItem(EXPERIENCE_STORAGE_KEY);
    if (raw === "beginner" || raw === "standard" || raw === "quick") {
      return raw;
    }
  } catch {
    // ignore storage read errors
  }
  return "beginner";
}

function formatUnitTabLabel(unit: AssemblyUnitPlan): string {
  if (/^unit\s+/i.test(unit.label.trim())) {
    return unit.label.trim();
  }
  if (unit.unitId.toLowerCase() === "main") {
    return unit.label || "Main Unit";
  }
  return `Unit ${unit.unitId} — ${unit.label}`;
}

function stepSegmentColorClass(step: AssemblyStepSpec): string {
  if (step.kind === "wire_solder" || step.kind === "wire_connect") {
    return NET_SEGMENT_BG[step.netClass] ?? "bg-sky-400";
  }
  if (step.kind === "check_power") return "bg-amber-400";
  if (step.kind === "close_enclosure") return "bg-emerald-500";
  return "bg-zinc-400";
}

function findMatchingStepInPlan(
  units: readonly AssemblyUnitPlan[],
  token: string
): { unitId: string; stepIndex: number } | null {
  const needle = token.trim().toLowerCase();
  if (!needle) return null;

  for (const unit of units) {
    for (let i = 0; i < unit.steps.length; i++) {
      const step = unit.steps[i];
      if (step.id.toLowerCase() === needle) {
        return { unitId: unit.unitId, stepIndex: i };
      }
      if (step.kind === "wire_solder" || step.kind === "wire_connect") {
        if (step.wireItemId !== undefined && String(step.wireItemId) === needle) {
          return { unitId: unit.unitId, stepIndex: i };
        }
        const sig = `${step.fromRef}-${step.fromPin}-${step.toRef}-${step.toPin}`.toLowerCase();
        if (sig === needle) {
          return { unitId: unit.unitId, stepIndex: i };
        }
      }
    }
  }

  for (const unit of units) {
    for (let i = 0; i < unit.steps.length; i++) {
      const step = unit.steps[i];
      if (step.kind === "wire_solder" || step.kind === "wire_connect") {
        if (
          step.fromRef.toLowerCase() === needle ||
          step.toRef.toLowerCase() === needle ||
          step.title.toLowerCase().includes(needle)
        ) {
          return { unitId: unit.unitId, stepIndex: i };
        }
      } else if (step.kind === "place_part" && step.partRef.toLowerCase() === needle) {
        return { unitId: unit.unitId, stepIndex: i };
      }
    }
  }

  return null;
}

function collectUnitSafetyCallouts(
  unit: AssemblyUnitPlan,
  script: AssemblyScript | null
): SafetyCallout[] {
  const seen = new Set<string>();
  const out: SafetyCallout[] = [];
  const push = (c: SafetyCallout | null | undefined) => {
    if (!c || seen.has(c.id)) return;
    seen.add(c.id);
    out.push(c);
  };

  if (script) {
    for (const c of script.globalSafetyCallouts) push(c);
    for (const s of script.steps) {
      for (const c of s.safetyCallouts) push(c);
    }
  }
  for (const s of unit.steps) {
    push(s.safetyCallout);
  }
  return out;
}

/**
 * Interactive Virtual Assembly & Guided Wiring Studio mounted at `#virtual-assembly`
 * above Section 01 of `BuildSheetView`.
 *
 * Features readiness verification, Pro Duo multi-unit tabs & batch video export,
 * persisted experience level (`beginner` | `standard` | `quick`) with optional AI script polish,
 * top-down translucent 3D `AssemblyVideoCanvas`, frame-locked `MediaRecorder` video export
 * with 25 MiB metering, saved video Range playback & `.webm -> .mp4` transcoding,
 * bench auto-pause, keyboard shortcuts, and printable keyframe capture.
 *
 * @param props - Concept ID, optional step focus request, and print keyframe callback.
 * @returns Collapsible studio panel, or `null` when the concept is not applicable.
 */
export function VirtualAssemblyStudio({
  projectId,
  projectName,
  focusRequest,
  onCaptureKeyframe,
  defaultOpen = true,
}: VirtualAssemblyStudioProps): React.JSX.Element | null {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<AssemblyVideoCanvasHandle | null>(null);
  const lastFrameRef = useRef<AssemblyFrameSnapshot | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const lastSpokenStepIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const liveNarrateAbortRef = useRef<AbortController | null>(null);
  const narrateCacheKeyRef = useRef<string | null>(null);
  const lastOverlaySyncRef = useRef<{ phase: AssemblyPhase; overlays: ActivePinOverlay[] }>({
    phase: "focus",
    overlays: [],
  });
  const autoCapturedKeyRef = useRef<string>("");
  const lastHandledFocusNonceRef = useRef<number | null>(null);

  const [open, setOpen] = useState<boolean>(defaultOpen);
  const [pendingFocusStep, setPendingFocusStep] = useState<{
    unitId: string;
    stepIndex: number;
  } | null>(null);
  const [readinessData, setReadinessData] = useState<AssemblyReadinessPayload | null>(null);
  const [loadingReadiness, setLoadingReadiness] = useState<boolean>(true);
  const [readinessError, setReadinessError] = useState<string | null>(null);

  const [selectedUnitId, setSelectedUnitId] = useState<string>("");
  const [experienceLevel, setExperienceLevel] = useState<AssemblyExperienceLevel>("beginner");
  const [experienceHydrated, setExperienceHydrated] = useState<boolean>(false);
  const [preferredVoiceTier, setPreferredVoiceTier] = useState<"auto" | VoiceAudioTier>("auto");
  const [polishWithAi, setPolishWithAi] = useState<boolean>(false);

  const [script, setScript] = useState<AssemblyScript | null>(null);
  const [scriptLoading, setScriptLoading] = useState<boolean>(false);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [polishNote, setPolishNote] = useState<string | null>(null);

  const [voiceManifest, setVoiceManifest] = useState<StepVoiceManifest | null>(null);
  const [narratedTimeline, setNarratedTimeline] = useState<TimedTimeline | null>(null);
  const [liveVoiceLoading, setLiveVoiceLoading] = useState<boolean>(false);
  const [replacePreviousVideo, setReplacePreviousVideo] = useState<boolean>(true);

  const [viewMode, setViewMode] = useState<EnclosureViewMode>("xray");
  const [cameraMode, setCameraMode] = useState<AssemblyCameraMode>("guided");
  const [pinLabelsOn, setPinLabelsOn] = useState<boolean>(true);
  const [liveOverlays, setLiveOverlays] = useState<ActivePinOverlay[]>([]);
  const [livePhase, setLivePhase] = useState<AssemblyPhase>("focus");
  const [timeSec, setTimeSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [benchAutoPause, setBenchAutoPause] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [captionsOn, setCaptionsOn] = useState<boolean>(true);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const [recordingProgress, setRecordingProgress] = useState<RecordingProgress | null>(null);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [recordingBusy, setRecordingBusy] = useState<boolean>(false);
  const [recordingStatus, setRecordingStatus] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [keyframeStatus, setKeyframeStatus] = useState<string | null>(null);

  // Hydrate persisted experience mode & hash auto-expand without sync effect state cascade
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setExperienceLevel(readPersistedExperience());
      setExperienceHydrated(true);
      if (typeof window !== "undefined" && window.location.hash === "#virtual-assembly") {
        setOpen(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const fetchReadiness = useCallback(async () => {
    setLoadingReadiness(true);
    setReadinessError(null);
    try {
      const payload = await fetchAssemblyJson<AssemblyReadinessPayload>(
        `/api/projects/${encodeURIComponent(projectId)}/assembly/readiness`
      );
      setReadinessData(payload);
      setSelectedUnitId((prev) => {
        if (prev && payload.plan.units.some((u) => u.unitId === prev)) {
          return prev;
        }
        return payload.plan.units[0]?.unitId ?? "";
      });
    } catch (err) {
      setReadinessError(
        err instanceof Error ? err.message : "Failed to load Virtual Assembly readiness."
      );
    } finally {
      setLoadingReadiness(false);
    }
  }, [projectId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchReadiness();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchReadiness]);

  const units = useMemo(() => readinessData?.plan.units ?? [], [readinessData]);
  const activeUnit: AssemblyUnitPlan | null = useMemo(() => {
    if (!units.length) return null;
    return units.find((u) => u.unitId === selectedUnitId) ?? units[0] ?? null;
  }, [selectedUnitId, units]);

  const unitLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const u of units) {
      map[u.unitId] = formatUnitTabLabel(u);
    }
    return map;
  }, [units]);

  // Fetch script whenever active unit, experience mode, or AI polish toggles
  useEffect(() => {
    if (!experienceHydrated || !readinessData?.readiness.applicable || !activeUnit) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        setScriptLoading(true);
        setScriptError(null);
        setPolishNote(null);
        try {
          const res = await fetchAssemblyJson<ScriptApiResponse>(
            `/api/projects/${encodeURIComponent(projectId)}/assembly/script`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                unitId: activeUnit.unitId,
                experienceLevel,
                polishWithAi,
              }),
            }
          );
          if (!active) return;
          setScript(res.script);
          narrateCacheKeyRef.current = null;
          setVoiceManifest(null);
          setNarratedTimeline(null);
          if (polishWithAi) {
            if (res.polished) {
              setPolishNote("AI polished narration verified against every pin, gauge, and wire color.");
            } else if (res.polishFallbackReason) {
              setPolishNote(`Deterministic script used (${res.polishFallbackReason}).`);
            }
          }
        } catch (err) {
          if (!active) return;
          setScriptError(err instanceof Error ? err.message : "Failed to generate assembly script.");
        } finally {
          if (active) setScriptLoading(false);
        }
      })();
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    activeUnit,
    experienceHydrated,
    experienceLevel,
    polishWithAi,
    projectId,
    readinessData?.readiness.applicable,
  ]);

  // Master timeline (uses narrated manifest timeline when available, else unit + script word counts)
  const timeline: TimedTimeline = useMemo(() => {
    if (
      narratedTimeline &&
      voiceManifest &&
      activeUnit &&
      voiceManifest.unitId === activeUnit.unitId &&
      voiceManifest.experienceLevel === experienceLevel
    ) {
      return narratedTimeline;
    }
    if (!activeUnit) {
      return { steps: [], totalDurationSec: 0 };
    }
    const wordMap = new Map<string, number>();
    if (script && script.unitId === activeUnit.unitId) {
      for (const s of script.steps) {
        wordMap.set(s.stepId, s.wordCount);
      }
    }
    return buildTimedTimeline(
      activeUnit.steps.map((step) => ({
        id: step.id,
        index: step.index,
        defaultDurationSec: step.defaultDurationSec,
        wordCount: wordMap.get(step.id),
      }))
    );
  }, [activeUnit, experienceLevel, narratedTimeline, script, voiceManifest]);

  const currentSnapshot = useMemo(() => stepAtTime(timeline, timeSec), [timeSec, timeline]);
  const activeStepIndex = currentSnapshot?.stepIndex ?? 0;
  const activeStep: AssemblyStepSpec | null =
    activeUnit && activeUnit.steps[activeStepIndex] ? activeUnit.steps[activeStepIndex] : null;
  const activeScriptStep = useMemo(() => {
    if (!activeStep || !script || script.unitId !== activeUnit?.unitId) return null;
    return script.steps.find((s) => s.stepId === activeStep.id) ?? script.steps[activeStepIndex] ?? null;
  }, [activeStep, activeStepIndex, activeUnit?.unitId, script]);

  const wireBadge = useMemo(
    () => (activeStep ? formatWireSpecBadge(activeStep) : null),
    [activeStep]
  );

  const undersideAlert = useMemo(
    () => (activeStep && activeUnit ? shouldShowUndersideFlipInset(activeStep, activeUnit) : null),
    [activeStep, activeUnit]
  );

  const resistorBadge = useMemo(
    () => (activeStep && activeUnit ? shouldShowResistorBandBadge(activeStep, activeUnit) : null),
    [activeStep, activeUnit]
  );

  const activeSafetyCallout = useMemo(() => {
    if (!activeStep) return null;
    return selectVisibleSafetyCallout(
      [activeStep.safetyCallout, ...(activeScriptStep?.safetyCallouts ?? [])],
      experienceLevel
    );
  }, [activeScriptStep, activeStep, experienceLevel]);

  const stopLiveSpeech = useCallback(() => {
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
      } catch {
        // ignore audio pause errors
      }
      audioElRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech synth errors
      }
    }
  }, []);

  useEffect(
    () => () => {
      liveNarrateAbortRef.current?.abort();
      stopLiveSpeech();
    },
    [stopLiveSpeech]
  );

  // Speak active step when playing & unmuted (audio clip URL if narrated, else browser speechSynthesis)
  useEffect(() => {
    if (!isPlaying || muted || !activeStep) {
      stopLiveSpeech();
      if (!isPlaying) {
        lastSpokenStepIdRef.current = null;
      }
      return;
    }
    if (lastSpokenStepIdRef.current === activeStep.id) return;
    lastSpokenStepIdRef.current = activeStep.id;
    stopLiveSpeech();

    const clip = voiceManifest?.clips.find((c) => c.stepId === activeStep.id);
    if (clip?.audioUrl && typeof Audio !== "undefined") {
      try {
        const audio = new Audio(clip.audioUrl);
        audio.playbackRate = playbackRate;
        audioElRef.current = audio;
        void audio.play().catch(() => {
          // ignore autoplay restrictions
        });
        return;
      } catch {
        // fallback to browser speech
      }
    }

    const spokenText = activeScriptStep?.spokenText || activeStep.narrationCueText;
    if (
      spokenText &&
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        const utter = new SpeechSynthesisUtterance(spokenText);
        utter.rate = playbackRate;
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore headless browser speechSynthesis restrictions
      }
    }
  }, [activeScriptStep, activeStep, isPlaying, muted, playbackRate, stopLiveSpeech, voiceManifest]);

  // Interactive RAF playback loop with Bench Auto-Pause at step boundaries
  useEffect(() => {
    if (!isPlaying || timeline.totalDurationSec <= 0) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000)) * playbackRate;
      lastTs = now;

      setTimeSec((prev) => {
        const prevSnap = stepAtTime(timeline, prev);
        const next = prev + dtSec;

        if (benchAutoPause && prevSnap && next >= prevSnap.step.tEnd) {
          setIsPlaying(false);
          setLiveAnnouncement(
            `Step ${prevSnap.stepIndex + 1} complete — paused for bench work.`
          );
          return Math.max(prev, prevSnap.step.tEnd - 0.01);
        }

        if (next >= timeline.totalDurationSec) {
          setIsPlaying(false);
          setLiveAnnouncement("Assembly walkthrough complete.");
          return timeline.totalDurationSec;
        }
        return next;
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [benchAutoPause, isPlaying, playbackRate, timeline]);

  // Jump helpers
  const jumpToStepIndex = useCallback(
    (index: number, opts?: { autoplay?: boolean }) => {
      if (!timeline.steps.length) return;
      const clamped = Math.max(0, Math.min(timeline.steps.length - 1, index));
      const target = timeline.steps[clamped];
      if (!target) return;
      lastSpokenStepIdRef.current = null;
      stopLiveSpeech();
      setTimeSec(target.tStart);
      if (opts?.autoplay !== undefined) {
        setIsPlaying(opts.autoplay);
      }
      const stepObj = activeUnit?.steps[clamped];
      if (stepObj) {
        setLiveAnnouncement(
          `Step ${clamped + 1} of ${timeline.steps.length}: ${stepObj.title}`
        );
      }
    },
    [activeUnit, stopLiveSpeech, timeline.steps]
  );

  const handleReplayStep = useCallback(() => {
    jumpToStepIndex(activeStepIndex, { autoplay: true });
  }, [activeStepIndex, jumpToStepIndex]);

  const handleTogglePlay = useCallback(async () => {
    if (isPlaying || liveVoiceLoading) {
      liveNarrateAbortRef.current?.abort();
      liveNarrateAbortRef.current = null;
      setLiveVoiceLoading(false);
      setIsPlaying(false);
      return;
    }

    if (timeline.totalDurationSec <= 0 || !activeUnit) return;
    const restartFromZero = timeSec >= timeline.totalDurationSec - 0.05;
    const cacheKey = `${activeUnit.unitId}:${experienceLevel}:${preferredVoiceTier}`;
    const shouldFetchLiveVoice =
      !muted &&
      preferredVoiceTier !== "tier3_captions_chimes" &&
      Boolean(readinessData && readinessData.voice.tier !== "tier3_captions_chimes") &&
      (!voiceManifest || narrateCacheKeyRef.current !== cacheKey);

    if (shouldFetchLiveVoice) {
      const controller = new AbortController();
      liveNarrateAbortRef.current?.abort();
      liveNarrateAbortRef.current = controller;
      setLiveVoiceLoading(true);
      try {
        const unitScript =
          script &&
          script.unitId === activeUnit.unitId &&
          script.experienceLevel === experienceLevel
            ? script
            : undefined;
        const narrateRes = await fetchAssemblyJson<NarrateApiResponse>(
          `/api/projects/${encodeURIComponent(projectId)}/assembly/narrate`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              unitId: activeUnit.unitId,
              experienceLevel,
              ...(unitScript ? { script: unitScript } : {}),
              preferredTier: preferredVoiceTier,
            }),
            signal: controller.signal,
          }
        );
        if (controller.signal.aborted) return;
        narrateCacheKeyRef.current = cacheKey;
        setVoiceManifest(narrateRes);
        setNarratedTimeline(narrateRes.timeline);
        if (restartFromZero) {
          setTimeSec(0);
        } else if (activeStepIndex > 0) {
          const oldStep = timeline.steps[activeStepIndex];
          const newStep = narrateRes.timeline.steps[activeStepIndex];
          if (oldStep && newStep && Math.abs(timeSec - oldStep.tStart) < 0.1) {
            setTimeSec(newStep.tStart);
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(
          "[VirtualAssemblyStudio] Live voice narration unavailable; falling back to browser speech:",
          err
        );
        if (restartFromZero) {
          setTimeSec(0);
        }
      } finally {
        if (liveNarrateAbortRef.current === controller) {
          liveNarrateAbortRef.current = null;
        }
        setLiveVoiceLoading(false);
      }
      if (controller.signal.aborted) return;
      lastSpokenStepIdRef.current = null;
      setIsPlaying(true);
      return;
    }

    if (restartFromZero) {
      setTimeSec(0);
    }
    lastSpokenStepIdRef.current = null;
    setIsPlaying(true);
  }, [
    activeStepIndex,
    activeUnit,
    experienceLevel,
    isPlaying,
    liveVoiceLoading,
    muted,
    preferredVoiceTier,
    projectId,
    readinessData,
    script,
    timeSec,
    timeline.steps,
    timeline.totalDurationSec,
    voiceManifest,
  ]);

  // Handle StepCard "Watch in 3D" external focus requests (guarded by nonce so manual unit tab switches never snap back)
  useEffect(() => {
    if (!focusRequest || !units.length) return;
    if (lastHandledFocusNonceRef.current === focusRequest.nonce) return;
    lastHandledFocusNonceRef.current = focusRequest.nonce;

    const match = findMatchingStepInPlan(units, focusRequest.token);
    const timer = window.setTimeout(() => {
      setOpen(true);
      containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (!match) return;
      setSelectedUnitId(match.unitId);
      setPendingFocusStep({ unitId: match.unitId, stepIndex: match.stepIndex });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusRequest, units]);

  // Apply pending StepCard jump once the target unit's live script-backed timeline is active
  useEffect(() => {
    if (!pendingFocusStep || !activeUnit) return;
    if (activeUnit.unitId !== pendingFocusStep.unitId) return;
    // Wait for the unit's script to finish loading so timeline includes script wordCount durations
    if (scriptLoading) return;
    if (!script && !scriptError) return;
    if (script && script.unitId !== pendingFocusStep.unitId) return;

    const targetTimedStep = timeline.steps[pendingFocusStep.stepIndex];
    const stepObj = activeUnit.steps[pendingFocusStep.stepIndex];
    const timer = window.setTimeout(() => {
      if (targetTimedStep) {
        lastSpokenStepIdRef.current = null;
        stopLiveSpeech();
        setTimeSec(targetTimedStep.tStart);
        setIsPlaying(true);
        if (stepObj) {
          setLiveAnnouncement(
            `Jumped to step ${pendingFocusStep.stepIndex + 1} of ${activeUnit.steps.length}: ${stepObj.title}`
          );
        }
      }
      setPendingFocusStep(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeUnit, pendingFocusStep, script, scriptError, scriptLoading, stopLiveSpeech, timeline]);

  // Printable annotated keyframe capture
  const captureAnnotatedKeyframe = useCallback(
    (silent = false) => {
      if (!activeUnit || !onCaptureKeyframe) return;
      const stage = stageRef.current;
      if (!stage) return;

      let dataUrl: string | null = null;
      try {
        const webglCanvas = stage.getWebGLCanvas();
        const snap = lastFrameRef.current ?? stage.renderAtTime(timeSec);
        if (webglCanvas && snap) {
          const compositor = new AssemblyVideoCompositor({
            width: DEFAULT_VIDEO_RESOLUTION.width,
            height: DEFAULT_VIDEO_RESOLUTION.height,
          });
          compositor.compositeFrame({
            webglCanvas,
            unit: activeUnit,
            timeline,
            timeSec: snap.timeSec,
            stepIndex: snap.stepIndex,
            step: snap.step,
            scriptStep: activeScriptStep,
            phase: snap.phase,
            phaseU: snap.u,
            experienceLevel,
            pinOverlays: snap.activePinOverlays,
            showSubtitles: true,
          });
          dataUrl = compositor.toPngDataUrl();
        } else {
          dataUrl = stage.captureKeyframeDataUrl();
        }
      } catch (err) {
        console.error("[VirtualAssemblyStudio] keyframe capture failed:", err);
        dataUrl = stage.captureKeyframeDataUrl();
      }

      if (!dataUrl) return;
      const summary: PrintableSafetySummary = {
        unitLabel: formatUnitTabLabel(activeUnit),
        experienceLevel,
        partCount: activeUnit.totals.partCount,
        wireCount: activeUnit.totals.wireCount,
        callouts: collectUnitSafetyCallouts(activeUnit, script),
        capturedAt: new Date().toISOString(),
      };
      onCaptureKeyframe(dataUrl, summary);
      if (!silent) {
        setKeyframeStatus("Captured top-down annotated diagram for printing.");
      }
    },
    [activeScriptStep, activeUnit, experienceLevel, onCaptureKeyframe, script, timeSec, timeline]
  );

  const handleStageReady = useCallback(() => {
    if (!activeUnit || !onCaptureKeyframe) return;
    const key = `${activeUnit.unitId}:${experienceLevel}`;
    if (autoCapturedKeyRef.current === key) return;
    autoCapturedKeyRef.current = key;
    window.setTimeout(() => {
      captureAnnotatedKeyframe(true);
    }, 120);
  }, [activeUnit, captureAnnotatedKeyframe, experienceLevel, onCaptureKeyframe]);

  // Experience level switcher (persists to localStorage)
  const handleSelectExperience = useCallback((next: AssemblyExperienceLevel) => {
    setExperienceLevel(next);
    setTimeSec(0);
    setIsPlaying(false);
    try {
      window.localStorage.setItem(EXPERIENCE_STORAGE_KEY, next);
    } catch {
      // ignore storage write errors
    }
  }, []);

  // Keyboard shortcuts when studio container has focus
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        jumpToStepIndex(activeStepIndex - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        jumpToStepIndex(activeStepIndex + 1);
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        handleReplayStep();
      }
    },
    [activeStepIndex, handleReplayStep, handleTogglePlay, jumpToStepIndex]
  );

  // Core single-unit recording + upload pipeline
  const recordAndUploadSingleUnit = useCallback(
    async (
      unit: AssemblyUnitPlan,
      signal: AbortSignal,
      existingScript?: AssemblyScript | null
    ): Promise<SavedAssemblyVideoClient> => {
      let unitScript =
        existingScript &&
        existingScript.unitId === unit.unitId &&
        existingScript.experienceLevel === experienceLevel
          ? existingScript
          : null;

      if (!unitScript) {
        const scriptRes = await fetchAssemblyJson<ScriptApiResponse>(
          `/api/projects/${encodeURIComponent(projectId)}/assembly/script`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              unitId: unit.unitId,
              experienceLevel,
              polishWithAi,
            }),
            signal,
          }
        );
        unitScript = scriptRes.script;
      }

      const narrateRes = await fetchAssemblyJson<NarrateApiResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/assembly/narrate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unitId: unit.unitId,
            experienceLevel,
            script: unitScript,
            preferredTier: preferredVoiceTier,
          }),
          signal,
        }
      );

      if (unit.unitId === activeUnit?.unitId) {
        narrateCacheKeyRef.current = `${unit.unitId}:${experienceLevel}:${preferredVoiceTier}`;
      }
      setVoiceManifest(narrateRes);
      setNarratedTimeline(narrateRes.timeline);

      const stageHandle = stageRef.current;
      if (!stageHandle) {
        throw new Error("3D assembly stage is not ready yet. Please wait a moment and try again.");
      }

      const compositor = new AssemblyVideoCompositor({
        width: DEFAULT_VIDEO_RESOLUTION.width,
        height: DEFAULT_VIDEO_RESOLUTION.height,
      });

      const recorded = await recordAssemblyVideo({
        unit,
        script: unitScript,
        timeline: narrateRes.timeline,
        voiceManifest: narrateRes,
        stageHandle,
        compositor,
        experienceLevel,
        showSubtitles: captionsOn,
        signal,
        onProgress: (progress) => setRecordingProgress(progress),
      });

      const safeUnitSlug = unit.unitId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
      const fileName = `${projectId}-${safeUnitSlug}-${experienceLevel}.${recorded.extension}`;
      const formData = new FormData();
      formData.append(
        "file",
        new File([recorded.blob], fileName, { type: recorded.baseMime })
      );
      formData.append("name", fileName);
      formData.append("unitId", unit.unitId);
      formData.append("experienceLevel", experienceLevel);
      formData.append("designFingerprint", readinessData?.designFingerprint ?? unitScript.designFingerprint);
      formData.append("durationSec", String(recorded.durationSec));
      formData.append("voiceTier", recorded.audioTier);
      formData.append("replacePrevious", String(replacePreviousVideo));
      formData.append("voiceProvider", narrateRes.provider);
      formData.append("voiceName", narrateRes.voice ?? readinessData?.voice.voice ?? "");
      formData.append(
        "manifest",
        JSON.stringify({
          unitId: unit.unitId,
          experienceLevel,
          designFingerprint: readinessData?.designFingerprint ?? unitScript.designFingerprint,
          voiceManifest: narrateRes,
          timeline: narrateRes.timeline,
          resolution: { width: recorded.width, height: recorded.height },
          mimeType: recorded.mimeType,
        })
      );

      const uploaded = await fetchAssemblyJson<{ video: SavedAssemblyVideoClient }>(
        `/api/projects/${encodeURIComponent(projectId)}/assembly/videos`,
        {
          method: "POST",
          body: formData,
          signal,
        }
      );
      return uploaded.video;
    },
    [
      activeUnit?.unitId,
      captionsOn,
      experienceLevel,
      polishWithAi,
      preferredVoiceTier,
      projectId,
      readinessData?.designFingerprint,
      readinessData?.voice,
      replacePreviousVideo,
    ]
  );

  const handleGenerateVideo = useCallback(
    async (allUnits: boolean) => {
      if (!readinessData?.readiness.canGenerate) return;
      const targets = allUnits ? units : activeUnit ? [activeUnit] : [];
      if (!targets.length) return;

      setIsPlaying(false);
      stopLiveSpeech();
      setRecordingBusy(true);
      setRecordingError(null);
      setRecordingStatus(null);
      setRecordingProgress(null);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const uploadedNames: string[] = [];
        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          if (targets.length > 1) {
            setBatchLabel(`Unit ${i + 1} of ${targets.length} — ${formatUnitTabLabel(target)}`);
            if (target.unitId !== selectedUnitId) {
              setSelectedUnitId(target.unitId);
              // Give the 3D stage a brief frame to swap unit geometry before capture
              await new Promise((resolve) => setTimeout(resolve, 250));
            }
          } else {
            setBatchLabel(null);
          }

          const savedVideo = await recordAndUploadSingleUnit(
            target,
            controller.signal,
            target.unitId === activeUnit?.unitId ? script : null
          );
          uploadedNames.push(savedVideo.name);
        }

        await fetchReadiness();
        setRecordingStatus(
          uploadedNames.length > 1
            ? `Saved ${uploadedNames.length} assembly videos (${uploadedNames.join(", ")}).`
            : `Saved assembly video: ${uploadedNames[0]}.`
        );
      } catch (err) {
        if (err instanceof AssemblyRecordingAbortedError) {
          setRecordingError(
            err.reason === "tab_hidden"
              ? "Recording stopped because the browser tab was backgrounded. Keep this tab active and try again."
              : "Assembly video recording cancelled."
          );
        } else if (controller.signal.aborted) {
          setRecordingError("Assembly video recording cancelled.");
        } else {
          const msg = err instanceof Error ? err.message : "Failed to record assembly video.";
          setRecordingError(msg);
        }
      } finally {
        abortControllerRef.current = null;
        setRecordingBusy(false);
        setRecordingProgress(null);
        setBatchLabel(null);
      }
    },
    [
      activeUnit,
      fetchReadiness,
      readinessData?.readiness.canGenerate,
      recordAndUploadSingleUnit,
      script,
      selectedUnitId,
      stopLiveSpeech,
      units,
    ]
  );

  const handleCancelRecording = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  if (loadingReadiness) {
    return (
      <Card variant="flat" id="virtual-assembly" className="no-print p-4">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Checking Virtual Assembly readiness…
        </div>
      </Card>
    );
  }

  if (readinessError) {
    return (
      <Card variant="flat" id="virtual-assembly" className="no-print space-y-3 p-4">
        <ErrorLine>{readinessError}</ErrorLine>
        <Button type="button" variant="outline" size="xs" onClick={() => void fetchReadiness()}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          Retry
        </Button>
      </Card>
    );
  }

  if (!readinessData || !readinessData.readiness.applicable) {
    return null;
  }

  const { readiness, voice, transcode, savedVideos } = readinessData;
  const badge = readinessBadgeMeta(readiness.state);
  const unmetChecks = readiness.checks.filter((c) => !c.met);
  const staleVideos = savedVideos.filter((v) => v.stale);
  const isProDuo = units.length > 1;
  const subtitleText =
    activeScriptStep?.subtitleText || activeStep?.narrationCueText || "";

  return (
    <div
      id="virtual-assembly"
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={`Virtual Assembly Studio for ${projectName || readinessData.projectName}`}
      className="no-print rounded-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange"
    >
      <Card variant="flat" className="overflow-hidden">
        <Collapsible open={open} onOpenChange={setOpen}>
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-subtle px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Video className="h-4 w-4 text-link" aria-hidden />
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-link">
                Virtual Assembly Studio
              </p>
              <h3 className="text-sm font-semibold tracking-tight text-primary">
                Guided Top-Down 3D Wiring &amp; Video Export
              </h3>
            </div>
            <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            <Badge variant="outline" className="text-[11px]">
              {voiceTierLabel(voice)}
            </Badge>
            {staleVideos.length > 0 && (
              <StatusBadge tone="warning" className="gap-1">
                <AlertTriangle className="h-3 w-3" aria-hidden />
                {staleVideos.length} stale video{staleVideos.length > 1 ? "s" : ""}
              </StatusBadge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => void fetchReadiness()}
              aria-label="Refresh assembly readiness"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              Refresh
            </Button>
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-expanded={open}
              >
                {open ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                    Hide Studio
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                    Open Studio
                  </>
                )}
              </Button>
            </CollapsibleTrigger>
          </div>
        </div>

        <CollapsibleContent>
          <div className="space-y-4 p-4">
            {/* Screen-reader polite step & bench auto-pause announcements */}
            <div role="status" aria-live="polite" className="sr-only">
              {liveAnnouncement}
            </div>

            {/* Stale saved video alert */}
            {staleVideos.length > 0 && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                  Hardware parts, wiring, or enclosure changed since your last saved assembly video. Regenerate to match the latest design.
                </span>
              </div>
            )}

            {/* Readiness Checklist when not ready or warnings present */}
            {(readiness.state === "not_ready" || unmetChecks.length > 0) && (
              <div
                className={`rounded-lg border border-hairline p-3.5 space-y-2 ${
                  readiness.state === "not_ready" ? "bg-danger-soft" : "bg-warning-soft"
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
                  {readiness.state === "not_ready"
                    ? "Complete these checks before generating an assembly video:"
                    : "Recommended checks (you can still generate a video):"}
                </div>
                <ul className="space-y-1.5">
                  {unmetChecks.map((check) => (
                    <li
                      key={check.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-surface px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-primary">{check.label}</span>
                        {check.required && (
                          <Badge variant="destructive" className="ml-2 text-[10px]">
                            Required
                          </Badge>
                        )}
                        <p className="mt-0.5 text-[11px] text-secondary">{check.detail}</p>
                      </div>
                      <Link
                        href={check.fixHref}
                        className="shrink-0 font-medium text-link underline-offset-2 hover:underline"
                      >
                        Fix →
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Pro Duo Unit Selector + Experience Mode + Actions Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Unit Tabs (Pro Duo) */}
              {isProDuo && (
                <div
                  role="tablist"
                  aria-label="Hardware units"
                  className="inline-flex flex-wrap items-center gap-1 rounded-md border border-hairline bg-subtle p-1"
                >
                  {units.map((u) => {
                    const selected = u.unitId === activeUnit?.unitId;
                    return (
                      <button
                        key={u.unitId}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        disabled={recordingBusy}
                        onClick={() => {
                          liveNarrateAbortRef.current?.abort();
                          setLiveVoiceLoading(false);
                          setPendingFocusStep(null);
                          setSelectedUnitId(u.unitId);
                          setTimeSec(0);
                          setIsPlaying(false);
                          stopLiveSpeech();
                        }}
                        className={`rounded px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                          selected
                            ? "bg-surface text-primary shadow-xs"
                            : "text-secondary hover:text-primary"
                        }`}
                      >
                        {formatUnitTabLabel(u)}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Experience Mode Selector */}
              <div className="flex flex-wrap items-center gap-3">
                <div
                  role="group"
                  aria-label="Experience mode"
                  className="inline-flex rounded-md border border-hairline bg-subtle p-0.5"
                >
                  {EXPERIENCE_OPTIONS.map((opt) => {
                    const active = experienceLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        title={opt.hint}
                        disabled={recordingBusy}
                        onClick={() => handleSelectExperience(opt.value)}
                        className={`h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                          active
                            ? "bg-surface text-primary shadow-xs"
                            : "text-secondary hover:text-primary"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
                  <span>Voice:</span>
                  <select
                    aria-label="Voice engine"
                    value={preferredVoiceTier}
                    disabled={recordingBusy}
                    onChange={(e) => {
                      liveNarrateAbortRef.current?.abort();
                      setLiveVoiceLoading(false);
                      narrateCacheKeyRef.current = null;
                      setVoiceManifest(null);
                      setNarratedTimeline(null);
                      setPreferredVoiceTier(e.target.value as "auto" | VoiceAudioTier);
                    }}
                    className="h-7 rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange"
                  >
                    <option value="auto">Auto ({voiceTierLabel(voice)})</option>
                    <option value="tier1_admin_tts">Local Kokoro / Admin TTS</option>
                    <option value="tier2_espeak">Offline espeak-ng (Engine)</option>
                    <option value="tier3_captions_chimes">Captions + Chimes (Offline)</option>
                  </select>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-secondary">
                  <input
                    type="checkbox"
                    checked={polishWithAi}
                    disabled={recordingBusy}
                    onChange={(e) => setPolishWithAi(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-hairline accent-dutchOrange"
                  />
                  <Sparkles className="h-3.5 w-3.5 text-link" aria-hidden />
                  <span>Polish Script with AI</span>
                </label>
              </div>

              {/* Generate Video CTA(s) */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-secondary">
                  <input
                    type="checkbox"
                    checked={replacePreviousVideo}
                    disabled={recordingBusy}
                    onChange={(e) => setReplacePreviousVideo(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-hairline accent-dutchOrange"
                  />
                  <span>Replace previous video for this unit</span>
                </label>

                <Button
                  type="button"
                  size="sm"
                  disabled={!readiness.canGenerate || recordingBusy || !activeUnit}
                  onClick={() => void handleGenerateVideo(false)}
                >
                  {recordingBusy && !batchLabel ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Film className="h-3.5 w-3.5" aria-hidden />
                  )}
                  Generate Assembly Video
                </Button>

                {isProDuo && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!readiness.canGenerate || recordingBusy}
                    onClick={() => void handleGenerateVideo(true)}
                  >
                    {recordingBusy && batchLabel ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Layers className="h-3.5 w-3.5" aria-hidden />
                    )}
                    Generate Both Units
                  </Button>
                )}
              </div>
            </div>

            {polishNote && (
              <p className="text-[11px] text-secondary">{polishNote}</p>
            )}
            {scriptError && <ErrorLine>{scriptError}</ErrorLine>}
            {recordingError && <ErrorLine>{recordingError}</ErrorLine>}
            {recordingStatus && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-md border border-hairline bg-success-soft px-3 py-2 text-xs text-success"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                {recordingStatus}
              </p>
            )}

            {/* Live Video Recording Progress Bar */}
            {recordingBusy && (
              <Card variant="well" className="space-y-2.5 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-primary">
                    <Loader2 className="h-4 w-4 animate-spin text-link" aria-hidden />
                    <span>
                      {batchLabel ? `${batchLabel} · ` : ""}
                      {recordingProgress?.phase === "preparing_audio"
                        ? "Preparing narration audio…"
                        : recordingProgress?.phase === "finalizing"
                          ? "Finalizing & uploading video…"
                          : "Recording 3D assembly video…"}
                    </span>
                    {recordingProgress && (
                      <span className="font-mono text-[11px] text-secondary">
                        Step {Math.min(recordingProgress.stepCount, recordingProgress.stepIndex + 1)} / {recordingProgress.stepCount}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {recordingProgress && (
                      <span className="font-mono text-[11px] text-secondary">
                        {Math.round(recordingProgress.pct)}% · {recordingProgress.estimatedMb.toFixed(1)} / 25 MB
                      </span>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={handleCancelRecording}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                      Cancel
                    </Button>
                  </div>
                </div>
                <div
                  role="progressbar"
                  aria-label="Video recording progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(recordingProgress?.pct ?? 0)}
                  className="h-2 w-full overflow-hidden rounded-full bg-surface"
                >
                  <div
                    className="h-full bg-action transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(4, recordingProgress?.pct ?? 8))}%` }}
                  />
                </div>
                <p className="text-[11px] text-warning">
                  Keep this browser tab active while recording so frame timing stays locked.
                </p>
              </Card>
            )}

            {/* Main 3D Stage + Live Bench HUD */}
            {activeUnit && (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
                {/* Left: 3D Stage + Subtitles + Transport */}
                <div className="space-y-3">
                  {/* Stage Controls Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="group"
                      aria-label="Enclosure view mode"
                      className="inline-flex rounded-md border border-hairline bg-subtle p-0.5"
                    >
                      {VIEW_MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={viewMode === opt.value}
                          onClick={() => setViewMode(opt.value)}
                          className={`h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                            viewMode === opt.value
                              ? "bg-surface text-primary shadow-xs"
                              : "text-secondary hover:text-primary"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        role="group"
                        aria-label="Camera mode"
                        className="inline-flex rounded-md border border-hairline bg-subtle p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={cameraMode === "guided"}
                          onClick={() => setCameraMode("guided")}
                          className={`h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                            cameraMode === "guided"
                              ? "bg-surface text-primary shadow-xs"
                              : "text-secondary hover:text-primary"
                          }`}
                        >
                          Guided Zoom
                        </button>
                        <button
                          type="button"
                          aria-pressed={cameraMode === "locked"}
                          onClick={() => setCameraMode("locked")}
                          className={`h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                            cameraMode === "locked"
                              ? "bg-surface text-primary shadow-xs"
                              : "text-secondary hover:text-primary"
                          }`}
                        >
                          Locked Top-Down
                        </button>
                      </div>

                      <Button
                        type="button"
                        variant={pinLabelsOn ? "outline" : "ghost"}
                        size="xs"
                        aria-pressed={pinLabelsOn}
                        aria-label={pinLabelsOn ? "Hide pin labels" : "Show pin labels"}
                        onClick={() => setPinLabelsOn((prev) => !prev)}
                      >
                        <Tag className="h-3.5 w-3.5" aria-hidden />
                        Pin Labels
                      </Button>

                      {onCaptureKeyframe && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => captureAnnotatedKeyframe(false)}
                        >
                          <Camera className="h-3.5 w-3.5" aria-hidden />
                          Capture Print Diagram
                        </Button>
                      )}
                    </div>
                  </div>

                  {keyframeStatus && (
                    <p className="text-[11px] text-success">{keyframeStatus}</p>
                  )}

                  {/* 3D Canvas Viewport */}
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-hairline bg-slate-950">
                    <AssemblyVideoCanvas
                      ref={stageRef}
                      unit={activeUnit}
                      timeline={timeline}
                      timeSec={timeSec}
                      viewMode={viewMode}
                      cameraMode={cameraMode}
                      onReady={handleStageReady}
                      onFrameRendered={(snap) => {
                        lastFrameRef.current = snap;
                        const prev = lastOverlaySyncRef.current;
                        if (
                          prev.phase !== snap.phase ||
                          !arePinOverlaysEqual(prev.overlays, snap.activePinOverlays)
                        ) {
                          lastOverlaySyncRef.current = {
                            phase: snap.phase,
                            overlays: snap.activePinOverlays,
                          };
                          setLivePhase(snap.phase);
                          setLiveOverlays(snap.activePinOverlays);
                        }
                      }}
                      className="h-full w-full"
                    />

                    {/* Live 2D Pin Callout Leader Lines */}
                    <LivePinCalloutOverlay
                      overlays={liveOverlays}
                      phase={livePhase}
                      visible={pinLabelsOn}
                    />

                    {/* Top HUD Overlay */}
                    <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-slate-950/80 px-2.5 py-1 font-mono text-[11px] font-medium text-white">
                          {formatUnitTabLabel(activeUnit)} · Step {activeStepIndex + 1} / {Math.max(1, activeUnit.steps.length)}
                        </span>
                        {liveVoiceLoading && (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1.5 rounded-md bg-slate-950/90 px-2.5 py-1 font-mono text-[11px] text-amber-300 ring-1 ring-amber-400/40"
                          >
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                            {voice.provider === "espeak" && preferredVoiceTier !== "tier1_admin_tts"
                              ? "Loading offline voice…"
                              : "Loading Kokoro voice…"}
                          </span>
                        )}
                      </div>
                      <span className="rounded-md bg-slate-950/80 px-2.5 py-1 font-mono text-[11px] text-slate-200">
                        {formatTimecode(timeSec)} / {formatTimecode(timeline.totalDurationSec)}
                      </span>
                    </div>

                    {/* Synced Subtitles Overlay */}
                    {captionsOn && subtitleText && (
                      <div className="pointer-events-none absolute inset-x-4 bottom-3 flex justify-center">
                        <p className="max-w-2xl rounded-lg bg-slate-950/85 px-3.5 py-2 text-center text-xs leading-relaxed text-white shadow-sm">
                          {subtitleText}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Net-Class-Colored Timeline Scrubber */}
                  <div className="space-y-1.5">
                    <div
                      className="flex h-3 w-full overflow-hidden rounded-full border border-hairline bg-subtle"
                      role="group"
                      aria-label="Assembly steps timeline"
                    >
                      {timeline.steps.map((tStep, idx) => {
                        const stepSpec = activeUnit.steps[idx];
                        const widthPct =
                          timeline.totalDurationSec > 0
                            ? (tStep.durationSec / timeline.totalDurationSec) * 100
                            : 100 / Math.max(1, timeline.steps.length);
                        const isCurrent = idx === activeStepIndex;
                        const isPast = idx < activeStepIndex;
                        return (
                          <button
                            key={tStep.stepId}
                            type="button"
                            title={`Step ${idx + 1}: ${stepSpec?.title ?? tStep.stepId}`}
                            aria-label={`Jump to step ${idx + 1}: ${stepSpec?.title ?? tStep.stepId}`}
                            onClick={() => jumpToStepIndex(idx)}
                            style={{ width: `${widthPct}%` }}
                            className={`h-full border-r border-slate-950/40 last:border-r-0 transition-opacity focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                              stepSpec ? stepSegmentColorClass(stepSpec) : "bg-zinc-400"
                            } ${isCurrent ? "opacity-100 ring-1 ring-inset ring-white" : isPast ? "opacity-75" : "opacity-40 hover:opacity-70"}`}
                          />
                        );
                      })}
                    </div>

                    <input
                      type="range"
                      aria-label="Scrub assembly timeline"
                      min={0}
                      max={Math.max(0.1, timeline.totalDurationSec)}
                      step={0.1}
                      value={Math.min(timeSec, Math.max(0.1, timeline.totalDurationSec))}
                      onChange={(e) => {
                        const nextTime = Number(e.target.value);
                        if (Number.isFinite(nextTime)) {
                          lastSpokenStepIdRef.current = null;
                          stopLiveSpeech();
                          setTimeSec(nextTime);
                        }
                      }}
                      className="h-1.5 w-full cursor-pointer accent-dutchOrange"
                    />
                  </div>

                  {/* Bench Transport Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-subtle px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={activeStepIndex <= 0}
                        onClick={() => jumpToStepIndex(activeStepIndex - 1)}
                        aria-label="Previous step (Left Arrow)"
                        title="Previous step (Left Arrow)"
                      >
                        <SkipBack className="h-3.5 w-3.5" aria-hidden />
                        Prev
                      </Button>

                      <Button
                        type="button"
                        size="xs"
                        onClick={() => void handleTogglePlay()}
                        aria-label={isPlaying ? "Pause (Space)" : "Play (Space)"}
                        title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                      >
                        {liveVoiceLoading ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            Loading…
                          </>
                        ) : isPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" aria-hidden />
                            Play
                          </>
                        )}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={activeStepIndex >= timeline.steps.length - 1}
                        onClick={() => jumpToStepIndex(activeStepIndex + 1)}
                        aria-label="Next step (Right Arrow)"
                        title="Next step (Right Arrow)"
                      >
                        Next
                        <SkipForward className="h-3.5 w-3.5" aria-hidden />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={handleReplayStep}
                        aria-label="Replay step (R)"
                        title="Replay step (R)"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                        Replay
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {/* Speed Picker */}
                      <div className="inline-flex items-center gap-0.5 rounded border border-hairline bg-surface p-0.5">
                        {PLAYBACK_SPEEDS.map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            aria-pressed={playbackRate === spd}
                            onClick={() => setPlaybackRate(spd)}
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                              playbackRate === spd
                                ? "bg-action text-white"
                                : "text-secondary hover:text-primary"
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>

                      {/* Bench Auto-Pause */}
                      <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
                        <Switch
                          size="sm"
                          checked={benchAutoPause}
                          onCheckedChange={setBenchAutoPause}
                          aria-label="Bench Auto-Pause"
                        />
                        <span>Bench Auto-Pause</span>
                      </label>

                      {/* Mute & Captions */}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? "Unmute narration" : "Mute narration"}
                        title={muted ? "Unmute narration" : "Mute narration"}
                      >
                        {muted ? (
                          <VolumeX className="h-3.5 w-3.5" aria-hidden />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden />
                        )}
                      </Button>

                      <Button
                        type="button"
                        variant={captionsOn ? "outline" : "ghost"}
                        size="icon-xs"
                        onClick={() => setCaptionsOn((c) => !c)}
                        aria-pressed={captionsOn}
                        aria-label={captionsOn ? "Hide captions" : "Show captions"}
                        title={captionsOn ? "Hide captions" : "Show captions"}
                      >
                        <Subtitles className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Right: Active Step HUD, Safety Callout, Wire Spec, Underside Flip & Resistor Badge */}
                <div className="space-y-3">
                  {/* Active Step Card */}
                  <Card variant="well" className="space-y-2.5 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-link">
                        Active Step {activeStepIndex + 1} / {Math.max(1, activeUnit.steps.length)}
                      </span>
                      {scriptLoading && (
                        <Loader2 className="h-3 w-3 animate-spin text-muted" aria-hidden />
                      )}
                    </div>
                    <h4 className="text-sm font-semibold text-primary">
                      {activeStep?.title || "Ready to begin"}
                    </h4>
                    <p className="text-xs leading-relaxed text-secondary">
                      {activeStep?.summary || "Press Play to step through the top-down wiring sequence."}
                    </p>
                    {activeStep?.checkText && (
                      <div className="border-t border-hairline pt-2">
                        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-link">
                          Bench Check
                        </p>
                        <p className="mt-0.5 text-xs text-primary">{activeStep.checkText}</p>
                      </div>
                    )}
                  </Card>

                  {/* Active Safety Callout Banner */}
                  {activeSafetyCallout && (
                    <div
                      role="note"
                      className={`rounded-xl border border-hairline p-3 text-xs space-y-1 ${
                        activeSafetyCallout.severity === "critical"
                          ? "bg-danger-soft text-danger"
                          : activeSafetyCallout.severity === "caution"
                            ? "bg-warning-soft text-warning"
                            : "bg-info-soft text-info"
                      }`}
                    >
                      <p className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {activeSafetyCallout.title}
                      </p>
                      <p className="leading-relaxed text-primary">{activeSafetyCallout.body}</p>
                    </div>
                  )}

                  {/* Wire Spec Card */}
                  {wireBadge && activeStep && (activeStep.kind === "wire_solder" || activeStep.kind === "wire_connect") && (
                    <Card variant="well" className="space-y-2 p-3.5">
                      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-link">
                        Wire Specification
                      </p>
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-hairline"
                          style={{ backgroundColor: wireBadge.colorHex }}
                          aria-hidden
                        />
                        <span className="text-xs font-semibold text-primary">
                          {wireBadge.colorName} · {wireBadge.awgLabel}
                        </span>
                        <Badge variant="outline" className="ml-auto text-[10px]">
                          {wireBadge.terminationLabel}
                        </Badge>
                      </div>
                      <p className="font-mono text-[11px] text-secondary">
                        {activeStep.fromRef}.{activeStep.fromPin} → {activeStep.toRef}.{activeStep.toPin}
                      </p>
                      <p className="font-mono text-[11px] text-primary">
                        {wireBadge.cutStripLabel}
                      </p>
                    </Card>
                  )}

                  {/* Underside BAT+ / BAT- Flip Alert */}
                  {undersideAlert?.show && (
                    <div
                      role="alert"
                      className="rounded-xl border border-hairline bg-warning-soft p-3 text-xs space-y-1"
                    >
                      <p className="flex items-center gap-1.5 font-semibold text-warning">
                        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        Flip Board — Underside Pads ({undersideAlert.pins.join(" / ")})
                      </p>
                      <p className="text-primary leading-relaxed">
                        Turn <span className="font-mono font-semibold">{undersideAlert.partRef}</span> ({undersideAlert.partLabel}) upside down onto a silicone mat to solder the underside pads, then insulate with Kapton tape.
                      </p>
                    </div>
                  )}

                  {/* 10kΩ 4-Band & 5-Band Resistor Color Badge */}
                  {resistorBadge && (
                    <Card variant="well" className="space-y-2 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-link">
                          {resistorBadge.label} Resistor
                        </p>
                        <Badge variant="secondary" className="text-[10px]">
                          Non-Polarized
                        </Badge>
                      </div>

                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-secondary">
                            4-band ({resistorBadge.fourBand.tolerancePct}%):
                          </span>
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 border border-hairline bg-surface">
                            {resistorBadge.fourBand.bandHexes.map((hex, i) => (
                              <span
                                key={`4b-${i}`}
                                title={resistorBadge.fourBand.bands[i]}
                                className="inline-block h-3 w-2 rounded-xs border border-black/20"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-muted">
                          {resistorBadge.fourBand.bands.join(" · ")}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-secondary">
                            5-band ({resistorBadge.fiveBand.tolerancePct}%):
                          </span>
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 border border-hairline bg-surface">
                            {resistorBadge.fiveBand.bandHexes.map((hex, i) => (
                              <span
                                key={`5b-${i}`}
                                title={resistorBadge.fiveBand.bands[i]}
                                className="inline-block h-3 w-2 rounded-xs border border-black/20"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-muted">
                          {resistorBadge.fiveBand.bands.join(" · ")}
                        </p>
                      </div>
                    </Card>
                  )}
                </div>
              </div>
            )}

            {/* Saved Videos Gallery */}
            <div className="space-y-2.5 border-t border-hairline pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-link">
                    Saved Assembly Videos
                  </p>
                  <h4 className="text-sm font-semibold text-primary">
                    Playback, Download &amp; MP4 Conversion
                  </h4>
                </div>
                <span className="text-[11px] text-muted">
                  Keyboard: Space (Play/Pause) · ←/→ (Steps) · R (Replay)
                </span>
              </div>

              <SavedAssemblyVideosGallery
                projectId={projectId}
                videos={savedVideos}
                transcode={transcode}
                unitLabels={unitLabels}
                onTranscoded={() => void fetchReadiness()}
                onDeleted={() => void fetchReadiness()}
              />
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
      </Card>
    </div>
  );
}
