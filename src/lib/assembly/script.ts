/**
 * Deterministic Guided Assembly Script & Safety Callout Engine.
 *
 * Generates subtitle text + phonetically normalized TTS `spokenText`, injects
 * experience-level-aware safety callouts (`beginner` | `standard` | `quick`),
 * and validates AI-polished scripts so no pin, ref, wire color, AWG, or cut length
 * can ever be altered or dropped.
 */
import { createHash } from "node:crypto";
import { getHardwareFootprint, RESISTOR_10K_BANDS } from "./hardwareFootprints";
import type {
  AssemblyExperienceLevel,
  AssemblyScript,
  AssemblyScriptStep,
  AssemblyStepSpec,
  AssemblyUnitPlan,
  SafetyCallout,
} from "./types";

const LEVEL_RANK: Record<AssemblyExperienceLevel, number> = {
  quick: 0,
  standard: 1,
  beginner: 2,
};

function calloutVisibleAt(callout: SafetyCallout, level: AssemblyExperienceLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[callout.minLevel];
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/** Canonical safety callout definitions woven into assembly scripts by hardware & experience level. */
export const SAFETY_CALLOUT_LIBRARY: Readonly<Record<string, SafetyCallout>> = {
  soldering_iron_temp: {
    id: "soldering_iron_temp",
    severity: "caution",
    title: "Soldering Iron Temp & Technique",
    body: "Set iron to 320–350°C for lead-free solder (or 300°C for leaded). Clean tip on brass wool, heat pad and tinned wire together for 2–3 seconds, feed solder into the joint, and use fume extraction and eye protection.",
    minLevel: "beginner",
  },
  lipo_jst_ph_polarity: {
    id: "lipo_jst_ph_polarity",
    severity: "critical",
    title: "Verify LiPo JST-PH 2.0mm Polarity",
    body: "Verify red (+) and black (-) wire orientation on the JST-PH 2.0mm plug before mating — vendor LiPo polarities vary. Never solder directly to pouch tabs, and keep the battery unplugged until pre-power continuity checks pass.",
    minLevel: "quick",
  },
  resistor_10k_non_polarized: {
    id: "resistor_10k_non_polarized",
    severity: "tip",
    title: "10kΩ Resistor — Non-Polarized (4-Band & 5-Band)",
    body: `The 10kΩ voltage-divider resistor is non-polarized — either direction works. Confirm value: 4-band 5% tan (${RESISTOR_10K_BANDS.fourBand.bands.join("–")}) or 5-band 1% blue (${RESISTOR_10K_BANDS.fiveBand.bands.join("–")}). Divider topology: 3V3 → FSR → D0/ADC ← 10kΩ → GND.`,
    minLevel: "beginner",
  },
  ul4200a_coin_cell_screw: {
    id: "ul4200a_coin_cell_screw",
    severity: "critical",
    title: "UL 4200A Coin-Cell Retention Screw",
    body: "Keep CR2032 coin cells out of reach of children. When closing the enclosure, verify the captive M2 retention screw is fully seated so the battery compartment cannot open without a tool (UL 4200A).",
    minLevel: "standard",
  },
  usb_external_3v3_backfeed: {
    id: "usb_external_3v3_backfeed",
    severity: "critical",
    title: "USB-C + External 3.3V Backfeed Warning",
    body: "Never plug a USB-C cable into the XIAO board while an external 3.3V power rail is live on the 3V3 pin — backfeeding can damage the regulator or USB host port.",
    minLevel: "standard",
  },
  underside_pads_flip: {
    id: "underside_pads_flip",
    severity: "caution",
    title: "Flip Board — Underside Pads (BAT+ / BAT-)",
    body: "Flip the microcontroller board over onto a silicone mat to access the underside BAT+ and BAT- pads. Pre-tin each pad lightly and insulate with Kapton tape before flipping back.",
    minLevel: "standard",
  },
  shared_joint: {
    id: "shared_joint",
    severity: "tip",
    title: "Shared Pin Joint",
    body: "Multiple wires terminate at this pin. Twist the pre-tinned leads together neatly before soldering so neither wire lifts or bridges an adjacent pad.",
    minLevel: "standard",
  },
};

/**
 * Phonetically normalizes electronics symbols, rail names, bus acronyms, and units
 * so neural and offline TTS engines pronounce every instruction clearly.
 *
 * @param text - Human-readable subtitle or step instruction text.
 * @returns Speech-normalized string suitable for TTS synthesis.
 */
export function normalizeForSpeech(text: string): string {
  let out = text;

  // Arrows & ranges
  out = out.replace(/\s*→\s*/g, " to ");
  out = out.replace(/\s*←\s*/g, " from ");
  out = out.replace(/\s*->\s*/g, " to ");
  out = out.replace(/(\d+)\s*[–-]\s*(\d+)\s*°C\b/g, "$1 to $2 degrees Celsius");
  out = out.replace(/(\d+)\s*°C\b/g, "$1 degrees Celsius");

  // Voltage & power rail tokens
  out = out.replace(/\b3V3\b/g, "three point three volts");
  out = out.replace(/\b3\.3\s*V\b/gi, "three point three volts");
  out = out.replace(/\b3\.7\s*V\b/gi, "three point seven volts");
  out = out.replace(/\b5V\b/g, "five volts");
  out = out.replace(/\b5\s*V\b/g, "five volts");
  out = out.replace(/\bGND\b/g, "ground");
  out = out.replace(/\bBAT\+/g, "battery positive");
  out = out.replace(/\bBAT-/g, "battery negative");
  out = out.replace(/\bSPK\+/g, "speaker positive");
  out = out.replace(/\bSPK-/g, "speaker negative");

  // Resistance values (Ω is non-ASCII non-\w, so do not use a trailing \b after Ω)
  out = out.replace(/\b10\s*kΩ/gi, "ten kilo-ohm");
  out = out.replace(/\b(\d+(?:\.\d+)?)\s*kΩ/gi, "$1 kilo-ohm");
  out = out.replace(/\b(\d+(?:\.\d+)?)\s*Ω/gi, "$1 ohm");

  // Audio / digital bus & hardware acronyms
  out = out.replace(/\bBCLK\b/g, "B-clock");
  out = out.replace(/\bLRCK?\b/g, "left-right clock");
  out = out.replace(/\bDIN\b/g, "data in");
  out = out.replace(/\bSDA\b/g, "S-D-A");
  out = out.replace(/\bSCL\b/g, "S-C-L");
  out = out.replace(/\bI2S\b/g, "I-squared-S");
  out = out.replace(/\bI2C\b/g, "I-squared-C");
  out = out.replace(/\bSPI\b/g, "S-P-I");
  out = out.replace(/\bUART\b/g, "U-art");
  out = out.replace(/\bADC\b/g, "A-D-C");
  out = out.replace(/\bPWM\b/g, "P-W-M");
  out = out.replace(/\bMCU\b/g, "microcontroller");
  out = out.replace(/\bUSB-C\b/gi, "U-S-B C");
  out = out.replace(/\bJST-PH\b/gi, "J-S-T P-H");
  out = out.replace(/\bLiPo\b/gi, "lie-poe");
  out = out.replace(/\bCR2032\b/gi, "C-R twenty thirty-two");
  out = out.replace(/\bUL\s*4200A\b/gi, "U-L forty-two hundred A");
  out = out.replace(/\bAWG\b/g, "A-W-G");
  out = out.replace(/\b(\d+(?:\.\d+)?)\s*mm\b/gi, "$1 millimeters");

  // Clean up whitespace & punctuation spacing
  out = out.replace(/\s·\s/g, ", ");
  out = out.replace(/\s+/g, " ").trim();
  return out;
}

function detectUnitHardwareFlags(unit: AssemblyUnitPlan) {
  const footprints = unit.parts.map((p) => getHardwareFootprint(p.footprintId));
  const titles = unit.parts.map((p) => `${p.title} ${p.footprintId} ${p.boardId ?? ""}`.toLowerCase()).join(" ");
  return {
    hasSolderStep: unit.steps.some((s) => s.kind === "wire_solder"),
    hasLipo: footprints.some((f) => f?.id === "lipo_1000mah_jst_ph") || /lipo|jst-ph|jst_ph/.test(titles),
    hasResistor10kOrFsr:
      footprints.some((f) => f?.id === "fsr_408" || f?.id === "resistor_10k_axial" || Boolean(f?.resistorBands)) ||
      /fsr|10k|resistor/.test(titles),
    hasCoinCell:
      footprints.some((f) => f?.requiresUl4200aScrew) ||
      unit.steps.some((s) => s.kind === "close_enclosure" && s.requiresUl4200aScrew) ||
      /cr2032|coin/.test(titles),
    hasXiaoOrExternal3v3:
      footprints.some((f) => f?.backfeedWarning) || /xiao/.test(titles),
  };
}

function collectStepSafetyCallouts(
  step: AssemblyStepSpec,
  unit: AssemblyUnitPlan,
  flags: ReturnType<typeof detectUnitHardwareFlags>,
  level: AssemblyExperienceLevel,
  ercWarnings: readonly string[]
): SafetyCallout[] {
  const raw: SafetyCallout[] = [];
  const addUnique = (c: SafetyCallout) => {
    if (!raw.some((x) => x.id === c.id)) raw.push(c);
  };

  if (step.safetyCallout) addUnique(step.safetyCallout);

  if (step.kind === "prep") {
    if (flags.hasSolderStep) addUnique(SAFETY_CALLOUT_LIBRARY.soldering_iron_temp);
    if (flags.hasLipo) addUnique(SAFETY_CALLOUT_LIBRARY.lipo_jst_ph_polarity);
    if (flags.hasResistor10kOrFsr) addUnique(SAFETY_CALLOUT_LIBRARY.resistor_10k_non_polarized);
    if (flags.hasCoinCell) addUnique(SAFETY_CALLOUT_LIBRARY.ul4200a_coin_cell_screw);
    if (flags.hasXiaoOrExternal3v3) addUnique(SAFETY_CALLOUT_LIBRARY.usb_external_3v3_backfeed);
  } else if (step.kind === "place_part") {
    const part = unit.parts.find((p) => p.ref === step.partRef);
    const fp = part ? getHardwareFootprint(part.footprintId) : null;
    if (fp?.resistorBands || /fsr|10k|resistor/i.test(step.partTitle)) {
      addUnique(SAFETY_CALLOUT_LIBRARY.resistor_10k_non_polarized);
    }
    if (fp?.id === "lipo_1000mah_jst_ph" || /lipo|jst-ph/i.test(step.partTitle)) {
      addUnique(SAFETY_CALLOUT_LIBRARY.lipo_jst_ph_polarity);
    }
    if (fp?.requiresUl4200aScrew || /cr2032/i.test(step.partTitle)) {
      addUnique(SAFETY_CALLOUT_LIBRARY.ul4200a_coin_cell_screw);
    }
    if (fp?.backfeedWarning || /xiao/i.test(step.partTitle)) {
      addUnique(SAFETY_CALLOUT_LIBRARY.usb_external_3v3_backfeed);
    }
  } else if (step.kind === "wire_solder" || step.kind === "wire_connect") {
    if (step.kind === "wire_solder" && level === "beginner") {
      addUnique(SAFETY_CALLOUT_LIBRARY.soldering_iron_temp);
    }
    if (step.involvesBottomPad) {
      addUnique(SAFETY_CALLOUT_LIBRARY.underside_pads_flip);
    }
    if (
      step.terminationFrom === "jst-ph" ||
      step.terminationTo === "jst-ph" ||
      /bat[+-]/i.test(`${step.fromPin} ${step.toPin}`)
    ) {
      addUnique(SAFETY_CALLOUT_LIBRARY.lipo_jst_ph_polarity);
    }
    const touchedParts = [step.fromRef, step.toRef]
      .map((r) => unit.parts.find((p) => p.ref === r))
      .filter(Boolean);
    if (touchedParts.some((p) => p?.resistorBands || /fsr|10k|resistor/i.test(p?.title ?? ""))) {
      addUnique(SAFETY_CALLOUT_LIBRARY.resistor_10k_non_polarized);
    }
    if (step.netClass === "power" && /3v3|3\.3v/i.test(`${step.fromPin} ${step.toPin} ${step.net}`) && flags.hasXiaoOrExternal3v3) {
      addUnique(SAFETY_CALLOUT_LIBRARY.usb_external_3v3_backfeed);
    }
    if (step.sharedJointFrom > 1 || step.sharedJointTo > 1) {
      addUnique(SAFETY_CALLOUT_LIBRARY.shared_joint);
    }
  } else if (step.kind === "check_power") {
    if (flags.hasXiaoOrExternal3v3) addUnique(SAFETY_CALLOUT_LIBRARY.usb_external_3v3_backfeed);
    if (flags.hasLipo) addUnique(SAFETY_CALLOUT_LIBRARY.lipo_jst_ph_polarity);
    ercWarnings.forEach((warn, idx) => {
      addUnique({
        id: `erc_warning_${idx + 1}`,
        severity: "caution",
        title: "ERC Warning",
        body: warn,
        minLevel: "standard",
      });
    });
  } else if (step.kind === "close_enclosure") {
    if (step.requiresUl4200aScrew || flags.hasCoinCell) {
      addUnique(SAFETY_CALLOUT_LIBRARY.ul4200a_coin_cell_screw);
    }
  }

  return raw.filter((c) => calloutVisibleAt(c, level));
}

function buildSubtitleText(
  step: AssemblyStepSpec,
  level: AssemblyExperienceLevel,
  callouts: readonly SafetyCallout[]
): string {
  if (step.kind === "wire_solder" || step.kind === "wire_connect") {
    const lenText = step.cutLengthMm !== null ? `${step.cutLengthMm} mm` : "";
    const stripText =
      step.stripFromMm !== null ? `strip ${step.stripFromMm} mm` : "";

    if (level === "quick") {
      const parts = [
        `${step.fromRef}.${step.fromPin} → ${step.toRef}.${step.toPin}`,
        `${step.wireColorName} ${step.awgLabel}`,
        lenText,
      ].filter(Boolean);
      return parts.join(" · ");
    }

    const action = step.kind === "wire_connect" ? "Plug in" : "Solder";
    const lenPhrase = lenText ? ` (${lenText})` : "";
    const stripPhrase = stripText && step.kind === "wire_solder" ? `, ${stripText} at each end` : "";
    const flipNote = step.involvesBottomPad ? " Flip board to access underside pads." : "";
    const base = `${action} ${step.wireColorName} ${step.awgLabel} wire${lenPhrase} from ${step.fromRef}.${step.fromPin} to ${step.toRef}.${step.toPin}${stripPhrase}.${flipNote} ${step.checkText}.`;

    if (level === "beginner") {
      const extraTip = callouts.find((c) => c.id === "resistor_10k_non_polarized" || c.id === "lipo_jst_ph_polarity");
      return extraTip ? `${base} ${extraTip.body}` : base;
    }
    return base;
  }

  if (step.kind === "prep") {
    if (level === "quick") {
      return `Stage ${step.partCount} parts and ${step.wireCount} wires. Power disconnected.`;
    }
    if (level === "beginner") {
      const safetyNote = callouts
        .map((c) => `${c.title}: ${c.body}`)
        .slice(0, 2)
        .join(" ");
      return `${step.narrationCueText}${safetyNote ? ` ${safetyNote}` : ""}`;
    }
    return step.narrationCueText;
  }

  if (step.kind === "place_part") {
    if (level === "quick") {
      return `Place ${step.partRef} (${step.partTitle}).`;
    }
    return step.narrationCueText;
  }

  if (step.kind === "check_power") {
    if (level === "quick") {
      return "Check GND continuity and zero 3V3-to-GND short before applying power.";
    }
    return step.narrationCueText;
  }

  // close_enclosure
  if (level === "quick") {
    return step.requiresUl4200aScrew
      ? "Close lid and tighten UL 4200A M2 retention screw."
      : "Tuck harness, close lid, and secure fasteners.";
  }
  return step.narrationCueText;
}

/**
 * Generates deterministic subtitles, phonetically normalized TTS scripts, and
 * experience-level-aware safety callouts for every step in an `AssemblyUnitPlan`.
 *
 * @param unit - Centered unit plan produced by `buildAssemblyPlan()`.
 * @param experienceLevel - Target maker experience tier (`"beginner"`, `"standard"`, or `"quick"`).
 * @param options - Optional design fingerprint override and ERC warnings to inject on `check_power`.
 * @returns Complete `AssemblyScript` with per-step `subtitleText`, `spokenText`, `safetyCallouts`, and `contentHash`.
 */
export function generateAssemblyScript(
  unit: AssemblyUnitPlan,
  experienceLevel: AssemblyExperienceLevel = "beginner",
  options?: { designFingerprint?: string; ercWarnings?: string[] }
): AssemblyScript {
  const flags = detectUnitHardwareFlags(unit);
  const ercWarnings = options?.ercWarnings ?? [];

  const globalCandidates: SafetyCallout[] = [];
  if (flags.hasSolderStep) globalCandidates.push(SAFETY_CALLOUT_LIBRARY.soldering_iron_temp);
  if (flags.hasLipo) globalCandidates.push(SAFETY_CALLOUT_LIBRARY.lipo_jst_ph_polarity);
  if (flags.hasResistor10kOrFsr) globalCandidates.push(SAFETY_CALLOUT_LIBRARY.resistor_10k_non_polarized);
  if (flags.hasCoinCell) globalCandidates.push(SAFETY_CALLOUT_LIBRARY.ul4200a_coin_cell_screw);
  if (flags.hasXiaoOrExternal3v3) globalCandidates.push(SAFETY_CALLOUT_LIBRARY.usb_external_3v3_backfeed);
  const globalSafetyCallouts = globalCandidates.filter((c) => calloutVisibleAt(c, experienceLevel));

  const steps: AssemblyScriptStep[] = unit.steps.map((step) => {
    const safetyCallouts = collectStepSafetyCallouts(step, unit, flags, experienceLevel, ercWarnings);
    const subtitleText = buildSubtitleText(step, experienceLevel, safetyCallouts);
    const spokenText = normalizeForSpeech(subtitleText);
    return {
      stepId: step.id,
      index: step.index,
      kind: step.kind,
      title: step.title,
      subtitleText,
      spokenText,
      safetyCallouts,
      wordCount: countWords(spokenText),
      defaultDurationSec: step.defaultDurationSec,
      contentHash: sha256Hex(`${experienceLevel}:${step.id}:${spokenText}`),
    };
  });

  const designFingerprint =
    options?.designFingerprint ??
    sha256Hex(JSON.stringify({ unitId: unit.unitId, stepIds: steps.map((s) => s.stepId) }));

  return {
    unitId: unit.unitId,
    experienceLevel,
    designFingerprint,
    steps,
    globalSafetyCallouts,
  };
}

/** Single mismatch detected when validating AI-polished scripts against deterministic base steps. */
export interface ScriptPolishError {
  stepId: string;
  field: "step_order" | "refs" | "pins" | "wire_colors" | "awg" | "cut_lengths" | "safety_callouts";
  expected: string[];
  actual: string[];
  reason: string;
}

/** Validation verdict returned by `validatePolishedScripts()`. */
export interface ScriptPolishValidationResult {
  ok: boolean;
  errors: ScriptPolishError[];
}

const REF_PATTERN = /\b(?:[A-Z]-)?(?:U|M|R|C|D|Q|J|S|SW|BAT|SPK|ENC)\d+\b/g;
const REF_PIN_PATTERN = /\b((?:[A-Z]-)?(?:U|M|R|C|D|Q|J|S|SW|BAT|SPK|ENC)\d+)\.([A-Za-z0-9_+-]+)\b/g;
const KNOWN_PIN_PATTERN =
  /\b(?:D10|D[0-9]|GPIO\d+|3V3|3V|5V|GND|BAT[+-]|LRCK?|BCLK|DIN|GAIN|SD|Vin|VCC|SDA|SCL|INT[12]?|TX|RX|BUSY|SPK[+-]|TAB[12]|SIG|AUX|ADC|PWM)\b/g;
const WIRE_COLOR_PATTERN = /\b(?:red|black|yellow|green|blue|white|orange|purple|brown|grey)\b/gi;
const AWG_PATTERN = /\b(\d{1,2})\s*AWG\b/gi;
const LENGTH_MM_PATTERN = /\b(\d+(?:\.\d+)?)\s*mm\b/gi;

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

function extractTechnicalTokens(text: string) {
  const refs = uniqueSorted(text.match(REF_PATTERN) ?? []);

  const pins = new Set<string>();
  for (const m of text.matchAll(REF_PIN_PATTERN)) {
    pins.add(`${m[1]}.${m[2]}`);
  }
  for (const m of text.match(KNOWN_PIN_PATTERN) ?? []) {
    pins.add(m);
  }

  const colors = uniqueSorted((text.match(WIRE_COLOR_PATTERN) ?? []).map((c) => c.toLowerCase()));
  const awgs = uniqueSorted([...text.matchAll(AWG_PATTERN)].map((m) => `${m[1]} AWG`));
  const lengths = uniqueSorted([...text.matchAll(LENGTH_MM_PATTERN)].map((m) => `${Number(m[1])} mm`));

  return {
    refs,
    pins: uniqueSorted(pins),
    colors,
    awgs,
    lengths,
  };
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Validates AI-polished candidate script steps against deterministic base steps,
 * guaranteeing that AI polish can NEVER alter, drop, or hallucinate any part ref,
 * pin identifier, wire color, AWG gauge, cut/strip length, or critical safety callout.
 *
 * @param baseSteps - Deterministic steps generated by `generateAssemblyScript()`.
 * @param candidateSteps - AI-rewritten candidate steps to verify before acceptance.
 * @returns `{ ok: true, errors: [] }` when safe to accept; otherwise detailed violation list.
 */
export function validatePolishedScripts(
  baseSteps: readonly AssemblyScriptStep[],
  candidateSteps: readonly AssemblyScriptStep[]
): ScriptPolishValidationResult {
  const errors: ScriptPolishError[] = [];

  if (baseSteps.length !== candidateSteps.length) {
    errors.push({
      stepId: "*",
      field: "step_order",
      expected: baseSteps.map((s) => s.stepId),
      actual: candidateSteps.map((s) => s.stepId),
      reason: `Expected ${baseSteps.length} steps but received ${candidateSteps.length}.`,
    });
    return { ok: false, errors };
  }

  for (let i = 0; i < baseSteps.length; i++) {
    const base = baseSteps[i];
    const cand = candidateSteps[i];

    if (base.stepId !== cand.stepId) {
      errors.push({
        stepId: base.stepId,
        field: "step_order",
        expected: [base.stepId],
        actual: [cand.stepId],
        reason: `Step order mismatch at index ${i}: expected ${base.stepId}, got ${cand.stepId}.`,
      });
      continue;
    }

    const expected = extractTechnicalTokens(base.subtitleText);
    const actual = extractTechnicalTokens(cand.subtitleText);

    if (!arraysEqual(expected.refs, actual.refs)) {
      errors.push({
        stepId: base.stepId,
        field: "refs",
        expected: expected.refs,
        actual: actual.refs,
        reason: `Part references changed in step ${base.stepId}.`,
      });
    }

    if (!arraysEqual(expected.pins, actual.pins)) {
      errors.push({
        stepId: base.stepId,
        field: "pins",
        expected: expected.pins,
        actual: actual.pins,
        reason: `Pin names changed in step ${base.stepId}.`,
      });
    }

    if (!arraysEqual(expected.colors, actual.colors)) {
      errors.push({
        stepId: base.stepId,
        field: "wire_colors",
        expected: expected.colors,
        actual: actual.colors,
        reason: `Wire color changed in step ${base.stepId}.`,
      });
    }

    if (!arraysEqual(expected.awgs, actual.awgs)) {
      errors.push({
        stepId: base.stepId,
        field: "awg",
        expected: expected.awgs,
        actual: actual.awgs,
        reason: `Wire AWG gauge changed in step ${base.stepId}.`,
      });
    }

    if (!arraysEqual(expected.lengths, actual.lengths)) {
      errors.push({
        stepId: base.stepId,
        field: "cut_lengths",
        expected: expected.lengths,
        actual: actual.lengths,
        reason: `Wire cut or strip length changed in step ${base.stepId}.`,
      });
    }

    const expectedCritical = uniqueSorted(
      base.safetyCallouts.filter((c) => c.severity === "critical").map((c) => c.id)
    );
    const actualCritical = uniqueSorted(
      cand.safetyCallouts.filter((c) => c.severity === "critical").map((c) => c.id)
    );
    const missingCritical = expectedCritical.filter((id) => !actualCritical.includes(id));
    if (missingCritical.length > 0) {
      errors.push({
        stepId: base.stepId,
        field: "safety_callouts",
        expected: expectedCritical,
        actual: actualCritical,
        reason: `Critical safety callout(s) dropped in step ${base.stepId}: ${missingCritical.join(", ")}.`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}
