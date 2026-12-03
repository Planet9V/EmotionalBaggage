import { z } from "zod";
import { NET_CLASSES, type NetClass } from "@/lib/domain/schemas";

/** 3D vector in millimetres using Shipwright's Y-up scene convention `[x, y, z]`. */
export type Vec3 = [number, number, number];

export const vec3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

/** Axis-aligned 3D bounding box in scene millimetres used for camera framing and focus zoom. */
export interface FocusBoxMm {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  size: Vec3;
}

export const focusBoxMmSchema = z.object({
  min: vec3Schema,
  max: vec3Schema,
  center: vec3Schema,
  size: vec3Schema,
});

/** Experience tier controlling narration detail, pacing hints, and safety callout verbosity. */
export const ASSEMBLY_EXPERIENCE_LEVELS = ["beginner", "standard", "quick"] as const;
export type AssemblyExperienceLevel = (typeof ASSEMBLY_EXPERIENCE_LEVELS)[number];
export const assemblyExperienceLevelSchema = z.enum(ASSEMBLY_EXPERIENCE_LEVELS);

/** Physical side of a PCB/module where a pad sits (`bottom` triggers the underside flip inset). */
export const PIN_PAD_SIDES = ["top", "bottom"] as const;
export type PinPadSide = (typeof PIN_PAD_SIDES)[number];

/** Physical pad / connector rendering geometry kind. */
export const PIN_PAD_KINDS = [
  "castellated",
  "header",
  "solder_pad",
  "terminal",
  "jst_ph",
  "tab",
  "axial_lead",
  "coin_lug",
  "generic",
] as const;
export type PinPadKind = (typeof PIN_PAD_KINDS)[number];

/** Wire termination type aligned with `src/components/buildsheet/wiresheet.ts` `CONNECTIONS`. */
export const TERMINATION_KINDS = [
  "solder",
  "dupont",
  "jst-xh",
  "jst-ph",
  "molex-kk",
  "ferrule",
  "screw",
  "lug",
] as const;
export type TerminationKind = (typeof TERMINATION_KINDS)[number];
export const terminationKindSchema = z.enum(TERMINATION_KINDS);

/** 3D coordinate and physical metadata for a single pad or connector pin. */
export interface PinPad3D {
  name: string;
  silkLabel: string;
  /** Pin position in the part's local Y-up frame (`[x, y, z]` mm from part center). */
  localPosMm: Vec3;
  /** Pin position in the centered unit's world Y-up frame (`[x, y, z]` mm). */
  worldPosMm?: Vec3;
  side: PinPadSide;
  padKind: PinPadKind;
  netHint?: NetClass;
  optional?: boolean;
}

export const pinPad3DSchema = z.object({
  name: z.string().min(1),
  silkLabel: z.string().min(1),
  localPosMm: vec3Schema,
  worldPosMm: vec3Schema.optional(),
  side: z.enum(PIN_PAD_SIDES),
  padKind: z.enum(PIN_PAD_KINDS),
  netHint: z.enum(NET_CLASSES).optional(),
  optional: z.boolean().optional(),
});

/** Color band specification for an axial through-hole resistor (both 4-band and 5-band kits). */
export interface ResistorBandSpec {
  resistanceOhms: number;
  label: string;
  nonPolarized: true;
  fourBand: {
    bodyColorHex: string;
    tolerancePct: number;
    bands: [string, string, string, string];
    bandHexes: [string, string, string, string];
  };
  fiveBand: {
    bodyColorHex: string;
    tolerancePct: number;
    bands: [string, string, string, string, string];
    bandHexes: [string, string, string, string, string];
  };
}

export const resistorBandSpecSchema = z.object({
  resistanceOhms: z.number().positive(),
  label: z.string().min(1),
  nonPolarized: z.literal(true),
  fourBand: z.object({
    bodyColorHex: z.string().min(4),
    tolerancePct: z.number().positive(),
    bands: z.tuple([z.string(), z.string(), z.string(), z.string()]),
    bandHexes: z.tuple([z.string(), z.string(), z.string(), z.string()]),
  }),
  fiveBand: z.object({
    bodyColorHex: z.string().min(4),
    tolerancePct: z.number().positive(),
    bands: z.tuple([z.string(), z.string(), z.string(), z.string(), z.string()]),
    bandHexes: z.tuple([z.string(), z.string(), z.string(), z.string(), z.string()]),
  }),
});

/** High-level physical hardware category used by the 3D PBR stage and script engine. */
export const FOOTPRINT_CATEGORIES = [
  "mcu",
  "amp",
  "sensor",
  "resistor",
  "imu",
  "battery",
  "audio_module",
  "speaker",
  "enclosure",
  "generic",
] as const;
export type FootprintCategory = (typeof FOOTPRINT_CATEGORIES)[number];

/** Canonical 1:1 mm physical equipment footprint entry. */
export interface HardwareFootprint {
  id: string;
  label: string;
  category: FootprintCategory;
  /** Physical dimensions `[widthX, heightY, depthZ]` in Y-up scene mm. */
  dimsMm: Vec3;
  /** Edge where the USB-C receptacle sits (e.g. `"-z"` on XIAO boards). */
  usbEdge?: "-z" | "+z" | "-x" | "+x";
  pcbColorHex: string;
  defaultConnection: TerminationKind;
  pins: Record<string, PinPad3D>;
  pinAliases?: Record<string, string>;
  resistorBands?: ResistorBandSpec;
  hasUndersidePads?: boolean;
  requiresUl4200aScrew?: boolean;
  polarityWarning?: boolean;
  backfeedWarning?: boolean;
}

/** Placed hardware component inside a centered `AssemblyUnitPlan`. */
export interface AssemblyPartSpec {
  itemId?: number;
  ref: string;
  title: string;
  role: "mcu" | "module" | "sensor" | "power" | "passive" | "actuator" | "enclosure";
  footprintId: string;
  libraryId?: string | null;
  boardId?: string | null;
  accessoryId?: string | null;
  connection: TerminationKind;
  dimsMm: Vec3;
  worldPosMm: Vec3;
  rotationDeg: Vec3;
  pins: Record<string, PinPad3D>;
  isHub: boolean;
  currentMa?: number | null;
  status?: string;
  resistorBands?: ResistorBandSpec;
}

export const assemblyPartSpecSchema = z.object({
  itemId: z.number().int().positive().optional(),
  ref: z.string().min(1),
  title: z.string().min(1),
  role: z.enum(["mcu", "module", "sensor", "power", "passive", "actuator", "enclosure"]),
  footprintId: z.string().min(1),
  libraryId: z.string().nullable().optional(),
  boardId: z.string().nullable().optional(),
  accessoryId: z.string().nullable().optional(),
  connection: terminationKindSchema,
  dimsMm: vec3Schema,
  worldPosMm: vec3Schema,
  rotationDeg: vec3Schema,
  pins: z.record(z.string(), pinPad3DSchema),
  isHub: z.boolean(),
  currentMa: z.number().finite().positive().nullable().optional(),
  status: z.string().optional(),
  resistorBands: resistorBandSpecSchema.optional(),
});

/** Enclosure shell geometry reference for translucent X-ray rendering. */
export interface EnclosureMeshSpec {
  ref?: string;
  stlFileId?: number | null;
  stlFileName?: string | null;
  glbUrl?: string | null;
  dimsMm: Vec3;
  worldPosMm: Vec3;
  parametric?: Record<string, unknown> | null;
}

export const enclosureMeshSpecSchema = z.object({
  ref: z.string().optional(),
  stlFileId: z.number().int().positive().nullable().optional(),
  stlFileName: z.string().nullable().optional(),
  glbUrl: z.string().nullable().optional(),
  dimsMm: vec3Schema,
  worldPosMm: vec3Schema,
  parametric: z.record(z.string(), z.unknown()).nullable().optional(),
});

/** Safety callout rendered on the HUD and woven into step narration. */
export const SAFETY_CALLOUT_SEVERITIES = ["critical", "caution", "tip"] as const;
export type SafetyCalloutSeverity = (typeof SAFETY_CALLOUT_SEVERITIES)[number];

export interface SafetyCallout {
  id: string;
  severity: SafetyCalloutSeverity;
  title: string;
  body: string;
  /** Minimum verbosity tier where this callout appears (`quick` = shown at all levels). */
  minLevel: AssemblyExperienceLevel;
}

export const safetyCalloutSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(SAFETY_CALLOUT_SEVERITIES),
  title: z.string().min(1),
  body: z.string().min(1),
  minLevel: assemblyExperienceLevelSchema,
});

/** Shared fields present on every variant of the `AssemblyStepSpec` discriminated union. */
export interface AssemblyStepBase {
  id: string;
  index: number;
  unitId: string;
  title: string;
  summary: string;
  focusBoxMm: FocusBoxMm;
  defaultDurationSec: number;
  narrationCueText: string;
  checkText: string;
  safetyCallout?: SafetyCallout | null;
  involvesBottomPad?: boolean;
}

const assemblyStepBaseSchema = z.object({
  id: z.string().min(1),
  index: z.number().int().positive(),
  unitId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  focusBoxMm: focusBoxMmSchema,
  defaultDurationSec: z.number().finite().positive(),
  narrationCueText: z.string().min(1),
  checkText: z.string().min(1),
  safetyCallout: safetyCalloutSchema.nullable().optional(),
  involvesBottomPad: z.boolean().optional(),
});

export interface PrepStepSpec extends AssemblyStepBase {
  kind: "prep";
  checklist: string[];
  toolsRequired: string[];
  wireCount: number;
  partCount: number;
}

export interface PlacePartStepSpec extends AssemblyStepBase {
  kind: "place_part";
  partRef: string;
  partTitle: string;
  footprintId: string;
  targetPosMm: Vec3;
  rotationDeg: Vec3;
  orientationHint?: string;
}

export interface WireStepBase extends AssemblyStepBase {
  wireItemId?: number;
  wireOrder: number;
  fromRef: string;
  fromPin: string;
  fromPadSide: PinPadSide;
  toRef: string;
  toPin: string;
  toPadSide: PinPadSide;
  net: string;
  netClass: NetClass;
  wireColorName: string;
  wireColorHex: string;
  awg: number | null;
  awgLabel: string;
  cutLengthMm: number | null;
  lengthSource: "routed" | "estimate" | "unknown";
  stripFromMm: number | null;
  stripToMm: number | null;
  terminationFrom: TerminationKind;
  terminationTo: TerminationKind;
  pathMm: Vec3[];
  sharedJointFrom: number;
  sharedJointTo: number;
  wireStatus: string;
}

export interface WireSolderStepSpec extends WireStepBase {
  kind: "wire_solder";
}

export interface WireConnectStepSpec extends WireStepBase {
  kind: "wire_connect";
}

export interface CheckPowerStepSpec extends AssemblyStepBase {
  kind: "check_power";
  checks: Array<{
    id: string;
    label: string;
    detail: string;
    result: "pass" | "fail" | "na";
  }>;
}

export interface CloseEnclosureStepSpec extends AssemblyStepBase {
  kind: "close_enclosure";
  enclosureRef: string | null;
  fastenerNote: string;
  requiresUl4200aScrew: boolean;
}

/** Discriminated union covering all assembly video step kinds. */
export type AssemblyStepSpec =
  | PrepStepSpec
  | PlacePartStepSpec
  | WireSolderStepSpec
  | WireConnectStepSpec
  | CheckPowerStepSpec
  | CloseEnclosureStepSpec;

const wireStepFieldsSchema = {
  wireItemId: z.number().int().positive().optional(),
  wireOrder: z.number().int().nonnegative(),
  fromRef: z.string().min(1),
  fromPin: z.string(),
  fromPadSide: z.enum(PIN_PAD_SIDES),
  toRef: z.string().min(1),
  toPin: z.string(),
  toPadSide: z.enum(PIN_PAD_SIDES),
  net: z.string(),
  netClass: z.enum(NET_CLASSES),
  wireColorName: z.string().min(1),
  wireColorHex: z.string().min(4),
  awg: z.number().int().positive().nullable(),
  awgLabel: z.string().min(1),
  cutLengthMm: z.number().finite().positive().nullable(),
  lengthSource: z.enum(["routed", "estimate", "unknown"]),
  stripFromMm: z.number().finite().positive().nullable(),
  stripToMm: z.number().finite().positive().nullable(),
  terminationFrom: terminationKindSchema,
  terminationTo: terminationKindSchema,
  pathMm: z.array(vec3Schema).min(2),
  sharedJointFrom: z.number().int().nonnegative(),
  sharedJointTo: z.number().int().nonnegative(),
  wireStatus: z.string(),
};

export const assemblyStepSpecSchema = z.discriminatedUnion("kind", [
  assemblyStepBaseSchema.extend({
    kind: z.literal("prep"),
    checklist: z.array(z.string()),
    toolsRequired: z.array(z.string()),
    wireCount: z.number().int().nonnegative(),
    partCount: z.number().int().nonnegative(),
  }),
  assemblyStepBaseSchema.extend({
    kind: z.literal("place_part"),
    partRef: z.string().min(1),
    partTitle: z.string().min(1),
    footprintId: z.string().min(1),
    targetPosMm: vec3Schema,
    rotationDeg: vec3Schema,
    orientationHint: z.string().optional(),
  }),
  assemblyStepBaseSchema.extend({
    kind: z.literal("wire_solder"),
    ...wireStepFieldsSchema,
  }),
  assemblyStepBaseSchema.extend({
    kind: z.literal("wire_connect"),
    ...wireStepFieldsSchema,
  }),
  assemblyStepBaseSchema.extend({
    kind: z.literal("check_power"),
    checks: z.array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        detail: z.string(),
        result: z.enum(["pass", "fail", "na"]),
      })
    ),
  }),
  assemblyStepBaseSchema.extend({
    kind: z.literal("close_enclosure"),
    enclosureRef: z.string().nullable(),
    fastenerNote: z.string(),
    requiresUl4200aScrew: z.boolean(),
  }),
]);

/** Centered assembly plan for a single physical unit (e.g. `"A"`, `"B"`, or `"main"`). */
export interface AssemblyUnitPlan {
  unitId: string;
  label: string;
  boardId: string | null;
  centerOffsetMm: Vec3;
  enclosureBoundsMm: FocusBoxMm;
  enclosureMesh: EnclosureMeshSpec | null;
  parts: AssemblyPartSpec[];
  steps: AssemblyStepSpec[];
  totals: {
    partCount: number;
    wireCount: number;
    totalWireLengthMm: number;
    estimatedDurationSec: number;
  };
}

export const assemblyUnitPlanSchema = z.object({
  unitId: z.string().min(1),
  label: z.string().min(1),
  boardId: z.string().nullable(),
  centerOffsetMm: vec3Schema,
  enclosureBoundsMm: focusBoxMmSchema,
  enclosureMesh: enclosureMeshSpecSchema.nullable(),
  parts: z.array(assemblyPartSpecSchema),
  steps: z.array(assemblyStepSpecSchema),
  totals: z.object({
    partCount: z.number().int().nonnegative(),
    wireCount: z.number().int().nonnegative(),
    totalWireLengthMm: z.number().finite().nonnegative(),
    estimatedDurationSec: z.number().finite().nonnegative(),
  }),
});

/** Complete assembly plan across all units of a Shipwright concept. */
export interface AssemblyPlan {
  projectId: string;
  projectName: string;
  designFingerprint: string;
  units: AssemblyUnitPlan[];
}

export const assemblyPlanSchema = z.object({
  projectId: z.string().min(1),
  projectName: z.string(),
  designFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  units: z.array(assemblyUnitPlanSchema),
});

/** Single check line inside `AssemblyReadiness`. */
export interface AssemblyReadinessCheck {
  id: string;
  label: string;
  required: boolean;
  met: boolean;
  detail: string;
  fixHref: string;
}

export const assemblyReadinessCheckSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean(),
  met: z.boolean(),
  detail: z.string(),
  fixHref: z.string().min(1),
});

/** Overall readiness state for generating a guided assembly video. */
export type AssemblyReadinessState = "ready" | "ready_with_warnings" | "not_ready";

export interface AssemblyReadiness {
  applicable: boolean;
  productType: string;
  state: AssemblyReadinessState;
  canGenerate: boolean;
  designFingerprint: string;
  checks: AssemblyReadinessCheck[];
  warnings: string[];
  unitIds: string[];
}

export const assemblyReadinessSchema = z.object({
  applicable: z.boolean(),
  productType: z.string().min(1),
  state: z.enum(["ready", "ready_with_warnings", "not_ready"]),
  canGenerate: z.boolean(),
  designFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  checks: z.array(assemblyReadinessCheckSchema),
  warnings: z.array(z.string()),
  unitIds: z.array(z.string()),
});

/** Narration script entry for a single assembly step (subtitles + phonetically normalized TTS). */
export interface AssemblyScriptStep {
  stepId: string;
  index: number;
  kind: AssemblyStepSpec["kind"];
  title: string;
  subtitleText: string;
  spokenText: string;
  safetyCallouts: SafetyCallout[];
  wordCount: number;
  defaultDurationSec: number;
  contentHash: string;
}

export const assemblyScriptStepSchema = z.object({
  stepId: z.string().min(1),
  index: z.number().int().positive(),
  kind: z.enum(["prep", "place_part", "wire_solder", "wire_connect", "check_power", "close_enclosure"]),
  title: z.string().min(1),
  subtitleText: z.string().min(1),
  spokenText: z.string().min(1),
  safetyCallouts: z.array(safetyCalloutSchema),
  wordCount: z.number().int().nonnegative(),
  defaultDurationSec: z.number().finite().positive(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});

/** Complete unit narration script generated from an `AssemblyUnitPlan`. */
export interface AssemblyScript {
  unitId: string;
  experienceLevel: AssemblyExperienceLevel;
  designFingerprint: string;
  steps: AssemblyScriptStep[];
  globalSafetyCallouts: SafetyCallout[];
}

export const assemblyScriptSchema = z.object({
  unitId: z.string().min(1),
  experienceLevel: assemblyExperienceLevelSchema,
  designFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  steps: z.array(assemblyScriptStepSchema),
  globalSafetyCallouts: z.array(safetyCalloutSchema),
});

/** Voice synthesis fallback tier used to produce a `StepVoiceManifest`. */
export const VOICE_AUDIO_TIERS = ["tier1_admin_tts", "tier2_espeak", "tier3_captions_chimes"] as const;
export type VoiceAudioTier = (typeof VOICE_AUDIO_TIERS)[number];

/** Synthesized or fallback audio clip metadata for one assembly step. */
export interface StepVoiceClip {
  stepId: string;
  contentHash: string;
  tier: VoiceAudioTier;
  fileId: number | null;
  audioUrl: string | null;
  mime: string | null;
  seconds: number;
  lufs?: number | null;
  envelope?: number[];
  cached?: boolean;
}

export const stepVoiceClipSchema = z.object({
  stepId: z.string().min(1),
  contentHash: z.string().min(8),
  tier: z.enum(VOICE_AUDIO_TIERS),
  fileId: z.number().int().positive().nullable(),
  audioUrl: z.string().nullable(),
  mime: z.string().nullable(),
  seconds: z.number().finite().nonnegative(),
  lufs: z.number().finite().nullable().optional(),
  envelope: z.array(z.number().finite()).optional(),
  cached: z.boolean().optional(),
});

/** Manifest mapping every step in a unit to its voice audio clip and timing metadata. */
export interface StepVoiceManifest {
  projectId: string;
  unitId: string;
  experienceLevel: AssemblyExperienceLevel;
  designFingerprint: string;
  tier: VoiceAudioTier;
  notice?: string;
  clips: StepVoiceClip[];
  totalDurationSec: number;
}

export const stepVoiceManifestSchema = z.object({
  projectId: z.string().min(1),
  unitId: z.string().min(1),
  experienceLevel: assemblyExperienceLevelSchema,
  designFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  tier: z.enum(VOICE_AUDIO_TIERS),
  notice: z.string().optional(),
  clips: z.array(stepVoiceClipSchema),
  totalDurationSec: z.number().finite().nonnegative(),
});
