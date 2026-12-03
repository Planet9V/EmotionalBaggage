// @vitest-environment jsdom
import React, { forwardRef, useEffect, useImperativeHandle } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RESISTOR_10K_BANDS } from "@/lib/assembly/hardwareFootprints";
import { stepAtTime, type TimedTimeline } from "@/lib/assembly/timing";
import type {
  AssemblyPlan,
  AssemblyReadiness,
  AssemblyScript,
  AssemblyUnitPlan,
} from "@/lib/assembly/types";
import type { AssemblyFrameSnapshot } from "./AssemblyVideoCanvas";
import type { ActivePinOverlay } from "./AssemblyVideoCompositor";
import type { AssemblyReadinessPayload, SavedAssemblyVideoClient } from "./SavedAssemblyVideosBanner";

const mockRecordAssemblyVideo = vi.fn();

function buildMockPinOverlays(unit: AssemblyUnitPlan, stepIndex: number): ActivePinOverlay[] {
  const step = unit.steps[stepIndex];
  if (!step) return [];
  if (step.kind === "wire_solder" || step.kind === "wire_connect") {
    return [
      {
        id: 1,
        ref: step.fromRef,
        pin: step.fromPin,
        label: `${step.fromRef}.${step.fromPin}`,
        role: "from",
        side: step.fromPadSide,
        screenX: 0.35,
        screenY: 0.45,
        accentHex: "#22d3ee",
        visible: true,
      },
      {
        id: 2,
        ref: step.toRef,
        pin: step.toPin,
        label: `${step.toRef}.${step.toPin}`,
        role: "to",
        side: step.toPadSide,
        screenX: 0.65,
        screenY: 0.55,
        accentHex: "#f59e0b",
        visible: true,
      },
    ];
  }
  return [];
}

vi.mock("./AssemblyVideoCanvas", () => {
  const MockCanvas = forwardRef(function MockAssemblyVideoCanvas(
    props: {
      unit: AssemblyUnitPlan;
      timeline?: TimedTimeline;
      timeSec: number;
      viewMode?: string;
      cameraMode?: string;
      onReady?: () => void;
      onFrameRendered?: (snapshot: AssemblyFrameSnapshot) => void;
    },
    ref: React.Ref<unknown>
  ) {
    useImperativeHandle(ref, () => ({
      renderAtTime: (t: number) => ({
        timeSec: t,
        stepIndex: 0,
        step: props.unit.steps[0],
        u: 0.5,
        phase: "trace",
        activePinOverlays: buildMockPinOverlays(props.unit, 0),
      }),
      getWebGLCanvas: () => null,
      projectWorldToScreen: () => ({ x: 0.5, y: 0.5, visible: true }),
      captureKeyframeDataUrl: () => "data:image/png;base64,MOCKKEYFRAME",
      getActivePinOverlays: () => [],
    }));

    useEffect(() => {
      props.onReady?.();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const snap = props.timeline ? stepAtTime(props.timeline, props.timeSec) : null;
      const stepIndex = snap?.stepIndex ?? 0;
      const step = props.unit.steps[stepIndex] ?? props.unit.steps[0];
      if (!step) return;
      props.onFrameRendered?.({
        timeSec: props.timeSec,
        stepIndex,
        step,
        u: snap?.phase.u ?? 0.5,
        phase: snap?.phase.phase ?? "trace",
        activePinOverlays: buildMockPinOverlays(props.unit, stepIndex),
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.timeSec, props.timeline, props.unit]);

    return (
      <div
        data-testid="mock-assembly-canvas"
        data-unit-id={props.unit.unitId}
        data-view-mode={props.viewMode}
        data-camera-mode={props.cameraMode}
        data-time-sec={String(props.timeSec)}
      />
    );
  });

  return {
    AssemblyVideoCanvas: MockCanvas,
  };
});

vi.mock("./AssemblyVideoCompositor", async () => {
  const actual = await vi.importActual<typeof import("./AssemblyVideoCompositor")>(
    "./AssemblyVideoCompositor"
  );
  class MockAssemblyVideoCompositor {
    compositeFrame = vi.fn();
    toPngDataUrl = () => "data:image/png;base64,MOCKCOMPOSITED";
    captureStream = vi.fn();
    resize = vi.fn();
    resetTagLayout = vi.fn();
    getCanvas = () => null;
    getResolution = () => ({ width: 1280, height: 720 });
  }
  return {
    ...actual,
    AssemblyVideoCompositor: MockAssemblyVideoCompositor,
  };
});

vi.mock("./AssemblyVideoRecorder", async () => {
  const actual = await vi.importActual<typeof import("./AssemblyVideoRecorder")>(
    "./AssemblyVideoRecorder"
  );
  return {
    ...actual,
    recordAssemblyVideo: (...args: unknown[]) => mockRecordAssemblyVideo(...args),
  };
});

vi.mock("@/components/drafts/RowActions", () => ({
  RowActions: () => null,
}));

vi.mock("@/components/buildsheet/StatusControl", () => ({
  StatusControl: ({ status }: { status: string }) => <span>{status}</span>,
}));

import { VirtualAssemblyStudio } from "./VirtualAssemblyStudio";
import {
  formatSavedVideoVoiceBadge,
  SavedAssemblyVideosBanner,
} from "./SavedAssemblyVideosBanner";
import { StepCard } from "@/components/buildsheet/StepCard";

const FP = "a".repeat(64);
const OLD_FP = "b".repeat(64);

function makeUnitA(): AssemblyUnitPlan {
  return {
    unitId: "A",
    label: "Unit A — Carry-On Pro",
    boardId: "xiao_esp32s3",
    centerOffsetMm: [0, 0, 0],
    enclosureBoundsMm: {
      min: [-40, 0, -30],
      max: [40, 22, 30],
      center: [0, 11, 0],
      size: [80, 22, 60],
    },
    enclosureMesh: null,
    parts: [
      {
        ref: "A-U1",
        title: "Seeed XIAO ESP32S3",
        role: "mcu",
        footprintId: "xiao_esp32s3",
        connection: "solder",
        dimsMm: [17.8, 4.2, 21],
        worldPosMm: [0, 3, 0],
        rotationDeg: [0, 0, 0],
        pins: {
          "BAT+": {
            name: "BAT+",
            silkLabel: "BAT+",
            localPosMm: [-3, -1, 4],
            worldPosMm: [-3, 2, 4],
            side: "bottom",
            padKind: "solder_pad",
            netHint: "power",
          },
          D0: {
            name: "D0",
            silkLabel: "D0",
            localPosMm: [-8, 1, -6],
            worldPosMm: [-8, 4, -6],
            side: "top",
            padKind: "castellated",
            netHint: "signal",
          },
        },
        isHub: true,
      },
      {
        ref: "A-R1",
        title: "10kΩ Pull-Down Resistor",
        role: "passive",
        footprintId: "resistor_10k_axial",
        connection: "solder",
        dimsMm: [9, 2.5, 2.5],
        worldPosMm: [-18, 3, 4],
        rotationDeg: [0, 0, 0],
        pins: {},
        isHub: false,
        resistorBands: RESISTOR_10K_BANDS,
      },
    ],
    steps: [
      {
        id: "A-step-1-prep",
        index: 1,
        unitId: "A",
        kind: "prep",
        title: "Prepare bench & inspect Unit A parts",
        summary: "Clear workspace and lay out the Carry-On Pro parts.",
        focusBoxMm: {
          min: [-40, 0, -30],
          max: [40, 22, 30],
          center: [0, 11, 0],
          size: [80, 22, 60],
        },
        defaultDurationSec: 4,
        narrationCueText: "Welcome to Unit A assembly.",
        checkText: "All power sources disconnected.",
        checklist: ["Set iron to 330°C"],
        toolsRequired: ["Soldering iron"],
        wireCount: 2,
        partCount: 2,
        safetyCallout: {
          id: "soldering_iron_temp",
          severity: "caution",
          title: "Soldering Iron Temp & Technique",
          body: "Set iron to 320–350°C and use fume extraction.",
          minLevel: "beginner",
        },
      },
      {
        id: "A-step-2-bat",
        index: 2,
        unitId: "A",
        kind: "wire_solder",
        wireItemId: 101,
        wireOrder: 1,
        title: "Solder LiPo BAT+ wire to A-U1 underside pad",
        summary: "Flip the XIAO board and tin the underside BAT+ pad.",
        focusBoxMm: {
          min: [-12, 0, -12],
          max: [12, 10, 12],
          center: [0, 5, 0],
          size: [24, 10, 24],
        },
        defaultDurationSec: 5,
        narrationCueText: "Flip A-U1 to solder red 22 AWG wire to BAT+.",
        checkText: "Check continuity from battery red lead to BAT+.",
        fromRef: "A-U1",
        fromPin: "BAT+",
        fromPadSide: "bottom",
        toRef: "A-BT1",
        toPin: "POS",
        toPadSide: "top",
        net: "VBAT",
        netClass: "power",
        wireColorName: "Red",
        wireColorHex: "#ef4444",
        awg: 22,
        awgLabel: "22 AWG",
        cutLengthMm: 48,
        lengthSource: "routed",
        stripFromMm: 3,
        stripToMm: 4,
        terminationFrom: "solder",
        terminationTo: "solder",
        pathMm: [
          [-3, 2, 4],
          [12, 5, 10],
        ],
        sharedJointFrom: 0,
        sharedJointTo: 0,
        wireStatus: "to solder",
        involvesBottomPad: true,
        safetyCallout: {
          id: "lipo_jst_ph_polarity",
          severity: "critical",
          title: "Verify LiPo JST-PH 2.0mm Polarity",
          body: "Confirm red (+) and black (-) polarity before mating.",
          minLevel: "quick",
        },
      },
      {
        id: "A-step-3-resistor",
        index: 3,
        unitId: "A",
        kind: "wire_solder",
        wireItemId: 102,
        wireOrder: 2,
        title: "Solder 10kΩ voltage divider to A-U1 D0",
        summary: "Connect A-R1 10kΩ pull-down to D0 signal pin.",
        focusBoxMm: {
          min: [-22, 0, -10],
          max: [0, 10, 10],
          center: [-11, 5, 0],
          size: [22, 10, 20],
        },
        defaultDurationSec: 5,
        narrationCueText: "Solder the 10kΩ divider wire to D0.",
        checkText: "Verify ~10kΩ from D0 to GND.",
        fromRef: "A-R1",
        fromPin: "LEAD1",
        fromPadSide: "top",
        toRef: "A-U1",
        toPin: "D0",
        toPadSide: "top",
        net: "FSR_ADC",
        netClass: "signal",
        wireColorName: "Blue",
        wireColorHex: "#38bdf8",
        awg: 26,
        awgLabel: "26 AWG",
        cutLengthMm: 35,
        lengthSource: "routed",
        stripFromMm: 3,
        stripToMm: 3,
        terminationFrom: "solder",
        terminationTo: "solder",
        pathMm: [
          [-18, 3, 4],
          [-8, 4, -6],
        ],
        sharedJointFrom: 0,
        sharedJointTo: 0,
        wireStatus: "to solder",
      },
    ],
    totals: {
      partCount: 2,
      wireCount: 2,
      totalWireLengthMm: 83,
      estimatedDurationSec: 14,
    },
  };
}

function makeUnitB(): AssemblyUnitPlan {
  return {
    unitId: "B",
    label: "Unit B — Baggage Tag Sidekick",
    boardId: "xiao_nrf52840_sense",
    centerOffsetMm: [0, 0, 0],
    enclosureBoundsMm: {
      min: [-25, 0, -20],
      max: [25, 14, 20],
      center: [0, 7, 0],
      size: [50, 14, 40],
    },
    enclosureMesh: null,
    parts: [],
    steps: [
      {
        id: "B-step-1-prep",
        index: 1,
        unitId: "B",
        kind: "prep",
        title: "Prepare Sidekick Tag bench",
        summary: "Inspect coin-cell holder and XIAO nRF52840.",
        focusBoxMm: {
          min: [-25, 0, -20],
          max: [25, 14, 20],
          center: [0, 7, 0],
          size: [50, 14, 40],
        },
        defaultDurationSec: 4,
        narrationCueText: "Welcome to Unit B Sidekick assembly.",
        checkText: "Verify M2 retention screw on hand.",
        checklist: ["Check CR2032 holder"],
        toolsRequired: ["M2 driver"],
        wireCount: 1,
        partCount: 2,
      },
      {
        id: "B-step-2-wire",
        index: 2,
        unitId: "B",
        kind: "wire_connect",
        wireItemId: 201,
        wireOrder: 1,
        title: "Plug speaker JST-PH harness",
        summary: "Seat the 20mm speaker plug into the audio module.",
        focusBoxMm: {
          min: [-10, 0, -10],
          max: [10, 10, 10],
          center: [0, 5, 0],
          size: [20, 10, 20],
        },
        defaultDurationSec: 4,
        narrationCueText: "Click the speaker connector into place.",
        checkText: "Connector seated flush.",
        fromRef: "B-SPK1",
        fromPin: "SPK+",
        fromPadSide: "top",
        toRef: "B-U2",
        toPin: "OUT+",
        toPadSide: "top",
        net: "SPK_P",
        netClass: "audio",
        wireColorName: "Purple",
        wireColorHex: "#a855f7",
        awg: 28,
        awgLabel: "28 AWG",
        cutLengthMm: 40,
        lengthSource: "routed",
        stripFromMm: null,
        stripToMm: null,
        terminationFrom: "jst-ph",
        terminationTo: "jst-ph",
        pathMm: [
          [-5, 3, 0],
          [5, 3, 0],
        ],
        sharedJointFrom: 0,
        sharedJointTo: 0,
        wireStatus: "to solder",
      },
    ],
    totals: {
      partCount: 2,
      wireCount: 1,
      totalWireLengthMm: 40,
      estimatedDurationSec: 8,
    },
  };
}

function makeScript(unit: AssemblyUnitPlan, level: "beginner" | "standard" | "quick"): AssemblyScript {
  return {
    unitId: unit.unitId,
    experienceLevel: level,
    designFingerprint: FP,
    steps: unit.steps.map((s) => ({
      stepId: s.id,
      index: s.index,
      kind: s.kind,
      title: s.title,
      subtitleText: `[${level}] ${s.narrationCueText}`,
      spokenText: s.narrationCueText,
      safetyCallouts: s.safetyCallout ? [s.safetyCallout] : [],
      wordCount: 8,
      defaultDurationSec: s.defaultDurationSec,
      contentHash: FP,
    })),
    globalSafetyCallouts: [
      {
        id: "soldering_iron_temp",
        severity: "caution",
        title: "Soldering Iron Temp & Technique",
        body: "Set iron to 320–350°C and use fume extraction.",
        minLevel: "beginner",
      },
    ],
  };
}

function makeSavedVideo(overrides: Partial<SavedAssemblyVideoClient> = {}): SavedAssemblyVideoClient {
  return {
    fileId: 501,
    manifestFileId: 502,
    name: "baggage-claims-a-beginner.webm",
    mime: "video/webm",
    size: 4 * 1024 * 1024,
    sha256: "c".repeat(64),
    unitId: "A",
    experienceLevel: "beginner",
    designFingerprint: FP,
    durationSec: 14,
    voiceTier: "tier1_admin_tts",
    transcodedFromFileId: null,
    stale: false,
    videoUrl: "/api/files/501?inline=1",
    downloadUrl: "/api/files/501",
    manifestUrl: "/api/files/502",
    createdAt: "2026-12-02T19:00:00.000Z",
    ...overrides,
  };
}

function makeReadinessPayload(
  overrides: Partial<AssemblyReadinessPayload> = {},
  readinessOverrides: Partial<AssemblyReadiness> = {}
): AssemblyReadinessPayload {
  const unitA = makeUnitA();
  const unitB = makeUnitB();
  const plan: AssemblyPlan = {
    projectId: "baggage-claims",
    projectName: "Baggage Claims Pro Duo",
    designFingerprint: FP,
    units: [unitA, unitB],
  };
  const readiness: AssemblyReadiness = {
    applicable: true,
    productType: "electronics",
    state: "ready",
    canGenerate: true,
    designFingerprint: FP,
    checks: [
      {
        id: "assembly.parts-placed",
        label: "Parts placed in layout",
        required: true,
        met: true,
        detail: "All parts placed.",
        fixHref: "/s/design/layout",
      },
    ],
    warnings: [],
    unitIds: ["A", "B"],
    ...readinessOverrides,
  };
  return {
    projectId: "baggage-claims",
    projectName: "Baggage Claims Pro Duo",
    stage: "prototype",
    designFingerprint: FP,
    readiness,
    plan,
    voice: {
      provider: "kokoro",
      tier: "tier1_admin_tts",
      configured: true,
      model: "kokoro",
      voice: "af_bella",
    },
    transcode: {
      available: true,
      configured: true,
      endpoint: "http://localhost:8000",
    },
    savedVideos: [makeSavedVideo()],
    savedVideosByUnit: { A: [makeSavedVideo()], B: [] },
    ...overrides,
  };
}

function mockFetchRoutes(payload: AssemblyReadinessPayload, extra?: {
  onScript?: (body: Record<string, unknown>) => void;
  onNarrate?: (body: Record<string, unknown>) => unknown;
  onUpload?: (formData: FormData | null) => void;
  onTranscode?: (url: string) => void;
  onDelete?: (url: string) => void;
}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (url.includes("/assembly/readiness")) {
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url.includes("/assembly/script")) {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      extra?.onScript?.(parsed);
      const unitId = String(parsed.unitId || payload.plan.units[0]?.unitId || "A");
      const level = (parsed.experienceLevel as "beginner" | "standard" | "quick") || "beginner";
      const unit = payload.plan.units.find((u) => u.unitId === unitId) ?? payload.plan.units[0]!;
      return new Response(
        JSON.stringify({
          script: makeScript(unit, level),
          polished: Boolean(parsed.polishWithAi),
          polishFallbackReason: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/assembly/narrate")) {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      await extra?.onNarrate?.(parsed);
      const unitId = String(parsed.unitId || "A");
      const level = (parsed.experienceLevel as "beginner" | "standard" | "quick") || "beginner";
      const unit = payload.plan.units.find((u) => u.unitId === unitId) ?? payload.plan.units[0]!;
      return new Response(
        JSON.stringify({
          projectId: payload.projectId,
          unitId,
          experienceLevel: level,
          designFingerprint: FP,
          tier: "tier1_admin_tts",
          audioTier: "tier1_admin_tts",
          provider: payload.voice.provider,
          voice: payload.voice.voice ?? "af_bella",
          clips: unit.steps.map((s) => ({
            stepId: s.id,
            contentHash: FP,
            tier: "tier1_admin_tts",
            fileId: 701,
            audioUrl: "/api/files/701?inline=1",
            mime: "audio/mpeg",
            seconds: 2.5,
          })),
          totalDurationSec: unit.steps.length * 4,
          timeline: {
            steps: unit.steps.map((s, idx) => ({
              stepId: s.id,
              index: idx + 1,
              durationSec: 4,
              tStart: idx * 4,
              tEnd: (idx + 1) * 4,
              audioStartSec: idx * 4 + 0.5,
              audioEndSec: (idx + 1) * 4 - 0.9,
            })),
            totalDurationSec: unit.steps.length * 4,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/transcode")) {
      extra?.onTranscode?.(url);
      return new Response(
        JSON.stringify({
          sourceFileId: 501,
          video: makeSavedVideo({
            fileId: 601,
            name: "baggage-claims-a-beginner.mp4",
            mime: "video/mp4",
            transcodedFromFileId: 501,
            videoUrl: "/api/files/601?inline=1",
            downloadUrl: "/api/files/601",
          }),
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/assembly/videos/") && init?.method === "DELETE") {
      extra?.onDelete?.(url);
      return new Response(
        JSON.stringify({ ok: true, deletedFileId: 501, deletedManifestFileId: 502 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/assembly/videos") && init?.method === "POST") {
      extra?.onUpload?.(init.body instanceof FormData ? init.body : null);
      return new Response(
        JSON.stringify({
          video: makeSavedVideo({
            fileId: 599,
            name: "baggage-claims-a-beginner-new.webm",
            videoUrl: "/api/files/599?inline=1",
            downloadUrl: "/api/files/599",
          }),
          manifestFileId: 600,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ error: `Unhandled test URL ${url}` }), { status: 404 });
  });
}

describe("VirtualAssemblyStudio & Phase 4 UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockRecordAssemblyVideo.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders nothing cleanly when concept is not applicable (e.g. printed part)", async () => {
    const payload = makeReadinessPayload(
      { savedVideos: [], savedVideosByUnit: {} },
      { applicable: false, productType: "printed", state: "not_ready", canGenerate: false }
    );
    mockFetchRoutes(payload);

    const { container } = render(<VirtualAssemblyStudio projectId="printed-bracket" />);
    await waitFor(() => {
      expect(container.querySelector("#virtual-assembly")).toBeNull();
    });
  });

  it("displays Not ready state, unmet checks with Fix links, and disables video export", async () => {
    const payload = makeReadinessPayload(
      {
        voice: { provider: "espeak", tier: "tier2_espeak", configured: true },
        savedVideos: [makeSavedVideo({ stale: true, designFingerprint: OLD_FP })],
      },
      {
        state: "not_ready",
        canGenerate: false,
        checks: [
          {
            id: "assembly.wires-defined",
            label: "Schematic wires defined",
            required: true,
            met: false,
            detail: "Add at least one wire connection.",
            fixHref: "/s/design/schematic",
          },
        ],
      }
    );
    mockFetchRoutes(payload);

    render(<VirtualAssemblyStudio projectId="baggage-claims" />);

    expect(await screen.findByText("Not ready")).toBeTruthy();
    expect(screen.getByText("Offline espeak-ng")).toBeTruthy();
    expect(screen.getByText("Schematic wires defined")).toBeTruthy();

    const fixLink = screen.getByRole("link", { name: /Fix/i });
    expect(fixLink.getAttribute("href")).toBe("/s/design/schematic");

    const generateBtn = screen.getByRole("button", { name: /Generate Assembly Video/i }) as HTMLButtonElement;
    expect(generateBtn.disabled).toBe(true);
    expect(screen.getByText(/1 stale video/i)).toBeTruthy();
  });

  it("supports Pro Duo unit switching, experience mode persistence, and AI script polish", async () => {
    const scriptCalls: Array<Record<string, unknown>> = [];
    const payload = makeReadinessPayload();
    mockFetchRoutes(payload, {
      onScript: (body) => scriptCalls.push(body),
    });

    render(<VirtualAssemblyStudio projectId="baggage-claims" />);

    // Both Pro Duo unit tabs + batch export button appear
    const unitBTab = await screen.findByRole("tab", { name: /Unit B — Baggage Tag Sidekick/i });
    expect(screen.getByRole("tab", { name: /Unit A — Carry-On Pro/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Generate Both Units/i })).toBeTruthy();

    // Switch experience level to Quick Bench -> persists in localStorage & reloads script
    fireEvent.click(screen.getByRole("button", { name: "Quick Bench" }));
    expect(window.localStorage.getItem("shipwright.assembly.experienceLevel")).toBe("quick");

    // Toggle Polish Script with AI
    const aiCheckbox = screen.getByRole("checkbox", { name: /Polish Script with AI/i });
    fireEvent.click(aiCheckbox);

    // Switch to Unit B
    fireEvent.click(unitBTab);

    await waitFor(() => {
      expect(
        scriptCalls.some(
          (c) => c.unitId === "B" && c.experienceLevel === "quick" && c.polishWithAi === true
        )
      ).toBe(true);
    });
  });

  it("renders underside BAT+ flip alert, 10kΩ dual-band resistor badge, view/camera modes, and focusRequest jump", async () => {
    const payload = makeReadinessPayload();
    mockFetchRoutes(payload);

    const { rerender } = render(<VirtualAssemblyStudio projectId="baggage-claims" />);
    await screen.findByText("Ready");

    // Toggle view mode & camera mode
    fireEvent.click(screen.getByRole("button", { name: "Electronics Only" }));
    fireEvent.click(screen.getByRole("button", { name: "Locked Top-Down" }));
    const canvas = screen.getByTestId("mock-assembly-canvas");
    expect(canvas.getAttribute("data-view-mode")).toBe("electronics");
    expect(canvas.getAttribute("data-camera-mode")).toBe("locked");

    // Next step -> Step 2 (BAT+ underside pad wire)
    fireEvent.click(screen.getByRole("button", { name: /Next step/i }));
    expect(await screen.findByText(/Flip Board — Underside Pads/i)).toBeTruthy();
    expect(screen.getByText(/Red · 22 AWG/i)).toBeTruthy();

    // Next step -> Step 3 (10kΩ resistor voltage divider)
    fireEvent.click(screen.getByRole("button", { name: /Next step/i }));
    expect(await screen.findByText(/10kΩ Resistor/i)).toBeTruthy();
    expect(screen.getByText(/Non-Polarized/i)).toBeTruthy();
    expect(screen.getByText(/Brown · Black · Orange · Gold/i)).toBeTruthy();
    expect(screen.getByText(/Brown · Black · Black · Red · Brown/i)).toBeTruthy();

    // External StepCard focusRequest jumps directly to Unit B wire 201
    rerender(
      <VirtualAssemblyStudio
        projectId="baggage-claims"
        focusRequest={{ token: "201", nonce: 1 }}
      />
    );
    await waitFor(() => {
      expect(screen.getByTestId("mock-assembly-canvas").getAttribute("data-unit-id")).toBe("B");
      expect(screen.getByText(/Plug speaker JST-PH harness/i)).toBeTruthy();
    });
  });

  it("records video via recordAssemblyVideo, uploads FormData, and converts .webm to .mp4", async () => {
    const payload = makeReadinessPayload();
    const narrateCalls: Array<Record<string, unknown>> = [];
    let uploadCalled = false;
    let uploadedFormData: FormData | null = null;
    let transcodeUrl = "";

    mockFetchRoutes(payload, {
      onNarrate: (b) => narrateCalls.push(b),
      onUpload: (fd) => {
        uploadCalled = true;
        uploadedFormData = fd;
      },
      onTranscode: (u) => {
        transcodeUrl = u;
      },
    });

    mockRecordAssemblyVideo.mockResolvedValue({
      blob: new Blob(["fake-webm"], { type: "video/webm" }),
      mimeType: "video/webm;codecs=vp9,opus",
      baseMime: "video/webm",
      extension: "webm",
      durationSec: 12,
      width: 1280,
      height: 720,
      sizeBytes: 1024 * 512,
      audioTier: "tier1_admin_tts",
      stepCount: 3,
      bitrateBudget: {
        videoBitsPerSecond: 1_200_000,
        audioBitsPerSecond: 96_000,
        totalBitsPerSecond: 1_296_000,
        estimatedBytes: 2_000_000,
        estimatedMb: 1.9,
        maxBytes: 26_214_400,
        withinLimit: true,
        recommendedWidth: 1280,
        recommendedHeight: 720,
        steppedDown: false,
      },
    });

    const onCaptureKeyframe = vi.fn();
    render(
      <VirtualAssemblyStudio
        projectId="baggage-claims"
        onCaptureKeyframe={onCaptureKeyframe}
      />
    );
    await screen.findByText("Ready");

    // Capture print diagram button triggers callback
    fireEvent.click(screen.getByRole("button", { name: /Capture Print Diagram/i }));
    expect(onCaptureKeyframe).toHaveBeenCalledWith(
      "data:image/png;base64,MOCKKEYFRAME",
      expect.objectContaining({ unitLabel: "Unit A — Carry-On Pro" })
    );

    // Click Generate Assembly Video -> narrate -> record -> upload
    fireEvent.click(screen.getByRole("button", { name: /Generate Assembly Video/i }));
    await waitFor(() => {
      expect(narrateCalls.length).toBeGreaterThanOrEqual(1);
      expect(mockRecordAssemblyVideo).toHaveBeenCalledTimes(1);
      expect(uploadCalled).toBe(true);
    });
    expect(uploadedFormData).not.toBeNull();
    expect(uploadedFormData!.get("replacePrevious")).toBe("true");
    expect(uploadedFormData!.get("voiceProvider")).toBe("kokoro");
    expect(uploadedFormData!.get("voiceName")).toBe("af_bella");
    expect(await screen.findByText(/Saved assembly video:/i)).toBeTruthy();

    // Saved video player uses Range inline URL & Convert button invokes transcode endpoint
    const videoEl = document.querySelector("video");
    expect(videoEl?.getAttribute("src")).toBe("/api/files/501?inline=1");

    fireEvent.click(screen.getByRole("button", { name: /Convert \.webm → \.mp4/i }));
    await waitFor(() => {
      expect(transcodeUrl).toContain("/api/projects/baggage-claims/assembly/videos/501/transcode");
    });
  });

  it("renders SavedAssemblyVideosBanner and disables MP4 transcode when offline", async () => {
    const payload = makeReadinessPayload({
      transcode: {
        available: false,
        configured: false,
        endpoint: null,
        reason: "Standalone mode offline.",
      },
    });
    mockFetchRoutes(payload);

    render(<SavedAssemblyVideosBanner projectId="baggage-claims" />);
    expect(await screen.findByText("Virtual Assembly Videos")).toBeTruthy();
    const link = screen.getByRole("link", { name: /Open Virtual Assembly Studio/i });
    expect(link.getAttribute("href")).toBe("/s/prototype/wiring#virtual-assembly");

    const convertBtn = screen.getByRole("button", { name: /Convert \.webm → \.mp4/i }) as HTMLButtonElement;
    expect(convertBtn.disabled).toBe(true);
    expect(convertBtn.getAttribute("title")).toContain("Standalone mode offline");
  });

  it("jumps accurately using script-timed durations on Watch in 3D and keeps manual unit tab switches sticky", async () => {
    const payload = makeReadinessPayload();
    // Give Step 1 and Step 2 long Beginner scripts (wordCount: 46 => ~21.4s each vs 4s defaultDurationSec)
    // so naive defaultDurationSec-based timing would land far earlier on Step 1 instead of Step 3!
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/assembly/readiness")) {
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/assembly/script")) {
        const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        const unitId = String(parsed.unitId || "A");
        const level = (parsed.experienceLevel as "beginner" | "standard" | "quick") || "beginner";
        const unit = payload.plan.units.find((u) => u.unitId === unitId) ?? payload.plan.units[0]!;
        const longScript = makeScript(unit, level);
        longScript.steps = longScript.steps.map((s) => ({ ...s, wordCount: 46 }));
        return new Response(
          JSON.stringify({ script: longScript, polished: false, polishFallbackReason: null }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: `Unhandled ${url}` }), { status: 404 });
    });

    const { rerender } = render(<VirtualAssemblyStudio projectId="baggage-claims" />);
    await screen.findByText("Ready");
    await screen.findByText(/\[beginner\] Welcome to Unit A assembly\./i);

    // Jump via Watch in 3D to Unit A wire 102 (Step 3: 10kΩ voltage divider)
    rerender(
      <VirtualAssemblyStudio
        projectId="baggage-claims"
        focusRequest={{ token: "102", nonce: 42 }}
      />
    );

    // Must land on Step 3 (NOT Step 1!), despite 46-word script stretching Steps 1 & 2 to >20s each
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Solder 10kΩ voltage divider to A-U1 D0/i })
      ).toBeTruthy();
      expect(screen.getByText(/Active Step 3 \/ 3/i)).toBeTruthy();
    });

    // Now click the Unit B tab while focusRequest prop stays non-null (as in BuildSheetView)
    fireEvent.click(screen.getByRole("tab", { name: /Unit B — Baggage Tag Sidekick/i }));

    // Must switch to Unit B and STAY on Unit B without snapping back to Unit A!
    await waitFor(() => {
      expect(screen.getByTestId("mock-assembly-canvas").getAttribute("data-unit-id")).toBe("B");
      expect(screen.getByText(/Prepare Sidekick Tag bench/i)).toBeTruthy();
    });
    // Wait an extra tick to verify it does not snap back to Unit A
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId("mock-assembly-canvas").getAttribute("data-unit-id")).toBe("B");
  });

  it("renders Watch in 3D button on StepCard and invokes onWatchStep callback", () => {
    const onWatchStep = vi.fn();
    render(
      <ol>
        <StepCard
          step={{
            n: 1,
            wire: {
              item: {
                id: 101,
                projectId: "baggage-claims",
                section: "design/wiring",
                title: "VBAT to BAT+",
                body: "",
                status: "to solder",
                data: {},
                sort: 1,
              },
              name: "VBAT to BAT+",
              order: 1,
              from: "A-U1",
              fromPin: "BAT+",
              to: "A-BT1",
              toPin: "POS",
              net: "VBAT",
              netClass: "power",
              status: "to solder",
              note: "",
              routed: null,
            },
          }}
          parts={new Map()}
          onStatus={vi.fn()}
          onWatchStep={onWatchStep}
        />
      </ol>
    );

    const watchBtn = screen.getByRole("button", { name: /Watch step 1/i });
    fireEvent.click(watchBtn);
    expect(onWatchStep).toHaveBeenCalledWith("101");
  });

  it("fetches live Kokoro narration on Play and plays cached MP3 clips instead of speechSynthesis", async () => {
    const payload = makeReadinessPayload({
      voice: {
        provider: "kokoro",
        tier: "tier1_admin_tts",
        configured: true,
        model: "kokoro",
        voice: "af_heart",
      },
    });

    const audioPlaySpy = vi.fn().mockResolvedValue(undefined);
    const audioUrls: string[] = [];
    class MockAudio {
      playbackRate = 1;
      pause = vi.fn();
      play = audioPlaySpy;
      constructor(src: string) {
        audioUrls.push(src);
      }
    }
    vi.stubGlobal("Audio", MockAudio);

    const speakSpy = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      speak: speakSpy,
      cancel: vi.fn(),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class MockUtterance {
        rate = 1;
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      }
    );

    let resolveNarrate!: () => void;
    const narrateGate = new Promise<void>((resolve) => {
      resolveNarrate = resolve;
    });
    const narrateCalls: Array<Record<string, unknown>> = [];
    mockFetchRoutes(payload, {
      onNarrate: (body) => {
        narrateCalls.push(body);
        return narrateGate;
      },
    });

    render(<VirtualAssemblyStudio projectId="baggage-claims" />);
    await screen.findByText("Ready");
    await screen.findByText(/\[beginner\] Welcome to Unit A assembly\./i);

    // Trigger live playback -> shows "Loading Kokoro voice…" pill while POST /assembly/narrate is in flight
    fireEvent.click(screen.getByRole("button", { name: /Play \(Space\)/i }));
    expect(await screen.findByText("Loading Kokoro voice…")).toBeTruthy();
    expect(narrateCalls).toHaveLength(1);

    resolveNarrate();

    await waitFor(() => {
      expect(screen.queryByText("Loading Kokoro voice…")).toBeNull();
      expect(audioUrls).toContain("/api/files/701?inline=1");
      expect(audioPlaySpy).toHaveBeenCalled();
    });
    expect(speakSpy).not.toHaveBeenCalled();
  });

  it("renders saved video voice badge and executes two-step Confirm Delete via DELETE API", async () => {
    const payload = makeReadinessPayload({
      savedVideos: [
        makeSavedVideo({
          voiceProvider: "kokoro",
          voiceName: "af_heart",
        }),
      ],
    });
    const deleteUrls: string[] = [];
    mockFetchRoutes(payload, {
      onDelete: (url) => deleteUrls.push(url),
    });

    expect(
      formatSavedVideoVoiceBadge({
        voiceProvider: "openrouter",
        voiceName: "alloy",
        voiceTier: "tier1_admin_tts",
      })
    ).toBe("OpenRouter · alloy");

    render(<VirtualAssemblyStudio projectId="baggage-claims" />);
    await screen.findByText("Ready");
    expect(screen.getByText("Kokoro · af_heart")).toBeTruthy();

    // First click switches to two-step Confirm Delete without calling DELETE yet
    fireEvent.click(screen.getByRole("button", { name: /Delete baggage-claims-a-beginner\.webm/i }));
    expect(deleteUrls).toHaveLength(0);

    fireEvent.click(
      screen.getByRole("button", { name: /Confirm Delete baggage-claims-a-beginner\.webm/i })
    );
    await waitFor(() => {
      expect(deleteUrls).toHaveLength(1);
      expect(deleteUrls[0]).toContain("/api/projects/baggage-claims/assembly/videos/501");
    });
  });

  it("displays LivePinCalloutOverlay FROM/TO pills on wire steps and toggles via Pin Labels", async () => {
    const payload = makeReadinessPayload();
    mockFetchRoutes(payload);

    render(<VirtualAssemblyStudio projectId="baggage-claims" />);
    await screen.findByText("Ready");

    // Step 1 (prep) has no wire pin overlays
    expect(screen.queryByTestId("live-pin-callout-overlay")).toBeNull();

    // Advance to Step 2 (wire_solder with underside BAT+ pad)
    fireEvent.click(screen.getByRole("button", { name: /Next step/i }));
    expect(await screen.findByTestId("live-pin-callout-overlay")).toBeTruthy();
    expect(screen.getByText("FROM · A-U1.BAT+")).toBeTruthy();
    expect(screen.getByText("TO · A-BT1.POS")).toBeTruthy();
    expect(screen.getByText("UNDERSIDE PAD")).toBeTruthy();

    // Toggle Pin Labels off -> overlay hides cleanly
    fireEvent.click(screen.getByRole("button", { name: /Pin labels/i }));
    expect(screen.queryByTestId("live-pin-callout-overlay")).toBeNull();

    // Toggle Pin Labels back on -> overlay reappears
    fireEvent.click(screen.getByRole("button", { name: /Pin labels/i }));
    expect(screen.getByTestId("live-pin-callout-overlay")).toBeTruthy();
    expect(screen.getByText("FROM · A-U1.BAT+")).toBeTruthy();
  });
});
