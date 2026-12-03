import { describe, expect, it } from "vitest";
import { HARDWARE_FOOTPRINTS, RESISTOR_10K_BANDS } from "@/lib/assembly/hardwareFootprints";
import { buildTimedTimeline } from "@/lib/assembly/timing";
import type {
  AssemblyStepSpec,
  AssemblyUnitPlan,
  SafetyCallout,
  WireConnectStepSpec,
  WireSolderStepSpec,
} from "@/lib/assembly/types";
import {
  computeVideoBitrateBudget,
  DEFAULT_AUDIO_BITRATE_BPS,
  DEFAULT_VIDEO_BITRATE_BPS,
  DEFAULT_VIDEO_RESOLUTION,
  formatStepHudSummary,
  formatTimecode,
  formatWireSpecBadge,
  HD_VIDEO_RESOLUTION,
  LONG_BUILD_VIDEO_BITRATE_BPS,
  MAX_POSTGRES_VIDEO_BYTES,
  selectRecorderMimeType,
  selectVisibleSafetyCallout,
  shouldShowResistorBandBadge,
  shouldShowUndersideFlipInset,
  truncateTextToWidth,
  wrapTextLines,
} from "./AssemblyVideoCompositor";
import { buildStepChimeSchedule, computeLufsGain } from "./AssemblyVideoRecorder";

function makeFixtureUnit(): {
  unit: AssemblyUnitPlan;
  solderStep: WireSolderStepSpec;
  bottomPadStep: WireSolderStepSpec;
  connectStep: WireConnectStepSpec;
  resistorStep: WireSolderStepSpec;
} {
  const xiao = HARDWARE_FOOTPRINTS.xiao_esp32s3;
  const amp = HARDWARE_FOOTPRINTS.max98357a;
  const res = HARDWARE_FOOTPRINTS.resistor_10k_axial;
  const lipo = HARDWARE_FOOTPRINTS.lipo_1000mah_jst_ph;

  const solderStep: WireSolderStepSpec = {
    kind: "wire_solder",
    id: "step-wire-bclk",
    index: 2,
    unitId: "A",
    title: "Solder I2S BCLK from A-U1.D1 to A-M1.BCLK",
    summary: "Route 26 AWG blue hookup wire from XIAO D1 to MAX98357A BCLK.",
    focusBoxMm: { min: [-15, 0, -15], max: [15, 10, 15], center: [0, 5, 0], size: [30, 10, 30] },
    defaultDurationSec: 5.5,
    narrationCueText: "Solder the blue 26 AWG wire from U1 pin D1 to M1 pin BCLK.",
    checkText: "Verify continuity between A-U1.D1 and A-M1.BCLK.",
    safetyCallout: {
      id: "iron-temp",
      severity: "tip",
      title: "Soldering Iron Temp",
      body: "Set iron to 320–350°C for lead-free solder and heat pad and wire together for 2–3 seconds.",
      minLevel: "beginner",
    },
    wireOrder: 1,
    fromRef: "A-U1",
    fromPin: "D1",
    fromPadSide: "top",
    toRef: "A-M1",
    toPin: "BCLK",
    toPadSide: "top",
    net: "I2S_BCLK",
    netClass: "audio",
    wireColorName: "Blue",
    wireColorHex: "#3b82f6",
    awg: 26,
    awgLabel: "26 AWG",
    cutLengthMm: 45,
    lengthSource: "routed",
    stripFromMm: 5,
    stripToMm: 5,
    terminationFrom: "solder",
    terminationTo: "solder",
    pathMm: [
      [-7.62, 3.6, -5.08],
      [0, 6, -5],
      [12, 3.2, -7.6],
    ],
    sharedJointFrom: 1,
    sharedJointTo: 1,
    wireStatus: "planned",
  };

  const bottomPadStep: WireSolderStepSpec = {
    ...solderStep,
    id: "step-wire-bat-plus",
    index: 3,
    title: "Solder LiPo BAT+ underside pad on A-U1",
    involvesBottomPad: true,
    fromRef: "A-U1",
    fromPin: "BAT+",
    fromPadSide: "bottom",
    toRef: "A-BT1",
    toPin: "+",
    toPadSide: "top",
    net: "VBAT",
    netClass: "power",
    wireColorName: "Red",
    wireColorHex: "#ef4444",
    safetyCallout: {
      id: "lipo-polarity",
      severity: "critical",
      title: "LiPo Polarity Warning",
      body: "Double-check red (+) to BAT+ and black (-) to BAT- before connecting power.",
      minLevel: "quick",
    },
  };

  const connectStep: WireConnectStepSpec = {
    ...solderStep,
    kind: "wire_connect",
    id: "step-connect-lipo",
    index: 4,
    title: "Plug 3.7V LiPo JST-PH 2.0 connector",
    fromRef: "A-BT1",
    fromPin: "+",
    fromPadSide: "top",
    toRef: "A-U1",
    toPin: "BAT+",
    toPadSide: "top",
    net: "VBAT",
    netClass: "power",
    wireColorName: "Red",
    wireColorHex: "#ef4444",
    terminationFrom: "jst-ph",
    terminationTo: "jst-ph",
    stripFromMm: null,
    stripToMm: null,
    cutLengthMm: 60,
    lengthSource: "estimate",
  };

  const resistorStep: WireSolderStepSpec = {
    ...solderStep,
    id: "step-wire-divider",
    index: 5,
    title: "Solder 10kΩ voltage divider resistor A-R1 to GND",
    fromRef: "A-R1",
    fromPin: "2",
    fromPadSide: "top",
    toRef: "A-U1",
    toPin: "GND",
    toPadSide: "top",
    net: "GND",
    netClass: "ground",
    wireColorName: "Black",
    wireColorHex: "#18181b",
  };

  const prepStep: AssemblyStepSpec = {
    kind: "prep",
    id: "step-prep",
    index: 1,
    unitId: "A",
    title: "Bench Prep & Safety Briefing",
    summary: "Check parts, clear bench, and review polarity safety.",
    focusBoxMm: { min: [-35, 0, -25], max: [35, 16, 25], center: [0, 8, 0], size: [70, 16, 50] },
    defaultDurationSec: 4,
    narrationCueText: "Prepare your bench, verify tools, and inspect every component before soldering.",
    checkText: "All BOM parts accounted for and safety gear ready.",
    checklist: ["Fume extractor on", "Safety glasses on"],
    toolsRequired: ["Soldering iron", "Wire stripper"],
    wireCount: 4,
    partCount: 4,
  };

  const unit: AssemblyUnitPlan = {
    unitId: "A",
    label: "Unit A — Carry-On Pro",
    boardId: "xiao_esp32s3",
    centerOffsetMm: [0, 0, 0],
    enclosureBoundsMm: { min: [-35, 0, -25], max: [35, 16, 25], center: [0, 8, 0], size: [70, 16, 50] },
    enclosureMesh: null,
    parts: [
      {
        ref: "A-U1",
        title: xiao.label,
        role: "mcu",
        footprintId: xiao.id,
        connection: "solder",
        dimsMm: xiao.dimsMm,
        worldPosMm: [-12, 3.6, 0],
        rotationDeg: [0, 0, 0],
        pins: xiao.pins,
        isHub: true,
      },
      {
        ref: "A-M1",
        title: amp.label,
        role: "module",
        footprintId: amp.id,
        connection: "solder",
        dimsMm: amp.dimsMm,
        worldPosMm: [14, 1.6, 0],
        rotationDeg: [0, 0, 0],
        pins: amp.pins,
        isHub: false,
      },
      {
        ref: "A-R1",
        title: res.label,
        role: "passive",
        footprintId: res.id,
        connection: "solder",
        dimsMm: res.dimsMm,
        worldPosMm: [0, 1.25, 12],
        rotationDeg: [0, 0, 0],
        pins: res.pins,
        isHub: false,
        resistorBands: RESISTOR_10K_BANDS,
      },
      {
        ref: "A-BT1",
        title: lipo.label,
        role: "power",
        footprintId: lipo.id,
        connection: "jst-ph",
        dimsMm: lipo.dimsMm,
        worldPosMm: [0, 3, -14],
        rotationDeg: [0, 0, 0],
        pins: lipo.pins,
        isHub: false,
      },
    ],
    steps: [prepStep, solderStep, bottomPadStep, connectStep, resistorStep],
    totals: {
      partCount: 4,
      wireCount: 4,
      totalWireLengthMm: 195,
      estimatedDurationSec: 26,
    },
  };

  return { unit, solderStep, bottomPadStep, connectStep, resistorStep };
}

describe("AssemblyVideoCompositor — bitrate & 25 MiB Postgres budget", () => {
  it("uses 1.2 Mbps video + 96 kbps audio at 720p for standard builds <= 120s", () => {
    const budget = computeVideoBitrateBudget(60);
    expect(budget.videoBitsPerSecond).toBe(DEFAULT_VIDEO_BITRATE_BPS);
    expect(budget.audioBitsPerSecond).toBe(DEFAULT_AUDIO_BITRATE_BPS);
    expect(budget.steppedDown).toBe(false);
    expect(budget.withinLimit).toBe(true);
    expect(budget.estimatedBytes).toBeLessThan(MAX_POSTGRES_VIDEO_BYTES);
    expect(budget.recommendedWidth).toBe(DEFAULT_VIDEO_RESOLUTION.width);
    expect(budget.recommendedHeight).toBe(DEFAULT_VIDEO_RESOLUTION.height);
  });

  it("auto-steps down to 850 kbps when build duration exceeds 120 seconds", () => {
    const budget = computeVideoBitrateBudget(150);
    expect(budget.videoBitsPerSecond).toBe(LONG_BUILD_VIDEO_BITRATE_BPS);
    expect(budget.steppedDown).toBe(true);
    expect(budget.withinLimit).toBe(true);
    expect(budget.estimatedBytes).toBeLessThanOrEqual(MAX_POSTGRES_VIDEO_BYTES);
  });

  it("dynamically clamps bitrate for very long builds to stay within 25 MiB", () => {
    const budget = computeVideoBitrateBudget(300);
    expect(budget.steppedDown).toBe(true);
    expect(budget.videoBitsPerSecond).toBeLessThan(LONG_BUILD_VIDEO_BITRATE_BPS);
    expect(budget.withinLimit).toBe(true);
    expect(budget.estimatedBytes).toBeLessThanOrEqual(MAX_POSTGRES_VIDEO_BYTES);
  });

  it("grants 1080p only for short builds <= 90s when requested", () => {
    const shortHd = computeVideoBitrateBudget(75, { prefer1080p: true });
    expect(shortHd.recommendedWidth).toBe(HD_VIDEO_RESOLUTION.width);
    expect(shortHd.recommendedHeight).toBe(HD_VIDEO_RESOLUTION.height);

    const longHd = computeVideoBitrateBudget(105, { prefer1080p: true });
    expect(longHd.recommendedWidth).toBe(DEFAULT_VIDEO_RESOLUTION.width);
    expect(longHd.recommendedHeight).toBe(DEFAULT_VIDEO_RESOLUTION.height);
  });
});

describe("AssemblyVideoCompositor — codec negotiation priority", () => {
  it("prefers H.264/AAC MP4 over VP9 and VP8 when supported", () => {
    const codec = selectRecorderMimeType(() => true);
    expect(codec).toEqual({
      mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      baseMime: "video/mp4",
      extension: "mp4",
    });
  });

  it("falls back to VP9 Opus WebM when MP4 is unsupported", () => {
    const codec = selectRecorderMimeType((mime) => mime.includes("vp9"));
    expect(codec).toEqual({
      mimeType: "video/webm;codecs=vp9,opus",
      baseMime: "video/webm",
      extension: "webm",
    });
  });

  it("falls back to VP8 Opus WebM when MP4 and VP9 are unsupported", () => {
    const codec = selectRecorderMimeType((mime) => mime.includes("vp8"));
    expect(codec).toEqual({
      mimeType: "video/webm;codecs=vp8,opus",
      baseMime: "video/webm",
      extension: "webm",
    });
  });

  it("returns null when no codec is supported", () => {
    expect(selectRecorderMimeType(() => false)).toBeNull();
  });
});

describe("AssemblyVideoCompositor — HUD overlays, badges & formatting", () => {
  it("formats wire spec pills for solder and connector steps and returns null for prep steps", () => {
    const { unit, solderStep, connectStep } = makeFixtureUnit();
    expect(formatWireSpecBadge(unit.steps[0])).toBeNull();

    const solderBadge = formatWireSpecBadge(solderStep);
    expect(solderBadge).not.toBeNull();
    expect(solderBadge?.text).toContain("Blue");
    expect(solderBadge?.text).toContain("26 AWG");
    expect(solderBadge?.text).toContain("45 mm");
    expect(solderBadge?.text).toContain("Strip 5 mm");
    expect(solderBadge?.text).toContain("Solder");

    const connectBadge = formatWireSpecBadge(connectStep);
    expect(connectBadge?.text).toContain("60 mm est.");
    expect(connectBadge?.text).toContain("JST-PH 2.0 Plug");
  });

  it("triggers FLIP BOARD — UNDERSIDE PADS inset only when a bottom pad is involved", () => {
    const { unit, solderStep, bottomPadStep } = makeFixtureUnit();

    expect(shouldShowUndersideFlipInset(solderStep, unit).show).toBe(false);

    const inset = shouldShowUndersideFlipInset(bottomPadStep, unit);
    expect(inset.show).toBe(true);
    expect(inset.partRef).toBe("A-U1");
    expect(inset.pins).toContain("BAT+");
  });

  it("triggers dual 4-band & 5-band 10kΩ resistor badge on divider steps", () => {
    const { unit, solderStep, resistorStep } = makeFixtureUnit();

    expect(shouldShowResistorBandBadge(solderStep, unit)).toBeNull();

    const spec = shouldShowResistorBandBadge(resistorStep, unit);
    expect(spec).not.toBeNull();
    expect(spec?.fourBand.bands).toEqual(["Brown", "Black", "Orange", "Gold"]);
    expect(spec?.fiveBand.bands).toEqual(["Brown", "Black", "Black", "Red", "Brown"]);
    expect(spec?.nonPolarized).toBe(true);
  });

  it("filters safety banners by experience level and formats HUD summary cleanly", () => {
    const { unit, solderStep, bottomPadStep } = makeFixtureUnit();
    const timeline = buildTimedTimeline(unit.steps);

    const tipCallout: SafetyCallout = solderStep.safetyCallout!;
    const criticalCallout: SafetyCallout = bottomPadStep.safetyCallout!;

    expect(selectVisibleSafetyCallout([tipCallout], "beginner")).toEqual(tipCallout);
    expect(selectVisibleSafetyCallout([tipCallout], "standard")).toBeNull();
    expect(selectVisibleSafetyCallout([tipCallout], "quick")).toBeNull();
    expect(selectVisibleSafetyCallout([tipCallout, criticalCallout], "quick")).toEqual(criticalCallout);

    const hud = formatStepHudSummary({
      unit,
      timeline,
      timeSec: 6.2,
      stepIndex: 1,
      step: solderStep,
      phase: "verify",
      experienceLevel: "beginner",
      showSubtitles: true,
    });
    expect(hud.unitBadge).toBe("Unit A — Carry-On Pro");
    expect(hud.stepCounter).toBe("Step 2 / 5");
    expect(hud.phaseLabel).toBe("VERIFY ✓");
    expect(hud.timecode).toBe(`00:06 / ${formatTimecode(timeline.totalDurationSec)}`);
    expect(hud.checkLabel).toContain("Verify continuity");
    expect(hud.subtitleLines.length).toBeGreaterThan(0);

    const noSubHud = formatStepHudSummary({
      unit,
      timeline,
      timeSec: 6.2,
      stepIndex: 1,
      step: solderStep,
      phase: "trace",
      experienceLevel: "quick",
      showSubtitles: false,
    });
    expect(noSubHud.subtitleLines).toEqual([]);
    expect(noSubHud.checkLabel).toBeNull();
  });

  it("wraps long subtitle text neatly into bounded lines with ellipsis", () => {
    const lines = wrapTextLines(
      "Heat both the castellated gold pad and the tinned wire lead simultaneously for two to three seconds before feeding rosin-core solder.",
      48,
      2
    );
    expect(lines).toHaveLength(2);
    expect(lines[0].length).toBeLessThanOrEqual(48);
    expect(lines[1].endsWith("…")).toBe(true);
  });

  it("truncates long unit or step titles strictly within pixel width budgets", () => {
    const measure = (s: string) => s.length * 8;
    expect(truncateTextToWidth("UNIT B — BAGGAGE TAG", 300, measure)).toBe("UNIT B — BAGGAGE TAG");
    const clipped = truncateTextToWidth(
      "UNIT B — BAGGAGE CLAIMS PRO DUO — BAGGAGE TAG SIDEKICK",
      160,
      measure
    );
    expect(clipped.endsWith("…")).toBe(true);
    expect(measure(clipped)).toBeLessThanOrEqual(160);
  });
});

describe("AssemblyVideoRecorder — LUFS normalization & Tier 3 chime scheduling", () => {
  it("normalizes quiet and loud clips toward -16 LUFS within safe clamping bounds", () => {
    expect(computeLufsGain(null)).toBe(1.0);
    expect(computeLufsGain(-16)).toBe(1.0);
    expect(computeLufsGain(-22)).toBeCloseTo(1.995, 2); // +6 dB boost
    expect(computeLufsGain(-10)).toBeCloseTo(0.501, 2); // -6 dB cut
    expect(computeLufsGain(-40)).toBe(3.0); // upper safety clamp
    expect(computeLufsGain(0)).toBe(0.25); // lower safety clamp
  });

  it("generates monotonic Web Audio step-transition & verify chimes for steps lacking speech audio", () => {
    const { unit } = makeFixtureUnit();
    const timeline = buildTimedTimeline(unit.steps);
    const hasAudio = new Set<string>([unit.steps[0].id]);

    const cues = buildStepChimeSchedule(timeline, hasAudio);
    expect(cues.some((c) => c.stepId === unit.steps[0].id)).toBe(false);
    expect(cues.some((c) => c.stepId === unit.steps[1].id && c.kind === "step_start")).toBe(true);
    expect(cues.some((c) => c.stepId === unit.steps[1].id && c.kind === "verify")).toBe(true);

    for (let i = 1; i < cues.length; i++) {
      expect(cues[i].offsetSec).toBeGreaterThanOrEqual(cues[i - 1].offsetSec);
    }
  });
});
