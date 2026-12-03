import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/types";
import { buildAssemblyPlan } from "./buildAssemblyPlan";
import { generateAssemblyScript, normalizeForSpeech, validatePolishedScripts } from "./script";
import { assemblyScriptSchema } from "./types";

function makeItem(partial: Partial<Item> & Pick<Item, "id" | "section" | "title">): Item {
  return {
    projectId: "proj_script",
    body: "",
    data: {},
    status: "in hand",
    sort: partial.id,
    ...partial,
  };
}

function makeRichPlanUnit() {
  const items: Item[] = [
    makeItem({
      id: 1,
      section: "design/bom",
      title: "Seeed Studio XIAO ESP32S3",
      data: {
        ref: "U1",
        boardId: "xiao_esp32s3",
        geometry: { shape: "box", size: [17.8, 7.2, 21], pos: [0, 3.6, 0], explode: [0, 0, 0], basis: "library" },
      },
    }),
    makeItem({
      id: 2,
      section: "design/bom",
      title: "Interlink FSR 408 Handle Strip",
      data: {
        ref: "M1",
        accessoryId: "bc_fsr_408_strip",
        geometry: { shape: "box", size: [46, 1.8, 12.7], pos: [0, 0.9, 24], explode: [0, 0, 0], basis: "library" },
      },
    }),
    makeItem({
      id: 3,
      section: "design/bom",
      title: "3.7V 1000mAh LiPo Battery JST-PH",
      data: {
        ref: "M2",
        connection: "jst-ph",
        geometry: { shape: "box", size: [50, 6, 34], pos: [0, 3, -24], explode: [0, 0, 0], basis: "library" },
      },
    }),
    makeItem({
      id: 4,
      section: "design/bom",
      title: "2xCR2032 Coin-Cell Holder",
      data: {
        ref: "M3",
        geometry: { shape: "box", size: [46, 7.5, 24], pos: [35, 3.75, 0], explode: [0, 0, 0], basis: "library" },
      },
    }),
    makeItem({
      id: 10,
      section: "design/wiring",
      title: "U1 D0 → M1 TAB2",
      status: "to solder",
      data: { order: 1, from: "U1", fromPin: "D0", to: "M1", toPin: "TAB2", net: "FSR_ADC", netClass: "signal", colour: "blue" },
    }),
    makeItem({
      id: 11,
      section: "design/wiring",
      title: "U1 BAT+ → M2 +",
      status: "to solder",
      data: { order: 2, from: "U1", fromPin: "BAT+", to: "M2", toPin: "+", net: "VBAT", netClass: "power", colour: "red" },
    }),
    makeItem({
      id: 12,
      section: "design/wiring",
      title: "U1 3V3 → M1 TAB1",
      status: "to solder",
      data: { order: 3, from: "U1", fromPin: "3V3", to: "M1", toPin: "TAB1", net: "3V3", netClass: "power", colour: "red" },
    }),
  ];

  const plan = buildAssemblyPlan({ projectId: "proj_script", projectName: "Safety Test", items });
  return plan.units[0];
}

describe("assembly script & safety callout engine", () => {
  it("phonetically normalizes electronics abbreviations and units for TTS", () => {
    const spoken = normalizeForSpeech(
      "Solder 3V3 → GND with 10kΩ resistor on BCLK, LRC, DIN, I2S, JST-PH 45 mm at 320–350°C (UL 4200A CR2032)."
    );
    expect(spoken).toContain("three point three volts");
    expect(spoken).toContain("ground");
    expect(spoken).toContain("ten kilo-ohm");
    expect(spoken).toContain("B-clock");
    expect(spoken).toContain("left-right clock");
    expect(spoken).toContain("data in");
    expect(spoken).toContain("I-squared-S");
    expect(spoken).toContain("J-S-T P-H");
    expect(spoken).toContain("45 millimeters");
    expect(spoken).toContain("320 to 350 degrees Celsius");
    expect(spoken).toContain("U-L forty-two hundred A");
    expect(spoken).toContain("C-R twenty thirty-two");
  });

  it("injects all 5 beginner safety callouts and filters verbosity across standard/quick levels", () => {
    const unit = makeRichPlanUnit();

    const beginner = generateAssemblyScript(unit, "beginner");
    expect(assemblyScriptSchema.safeParse(beginner).success).toBe(true);

    const beginnerGlobalIds = beginner.globalSafetyCallouts.map((c) => c.id);
    expect(beginnerGlobalIds).toEqual(
      expect.arrayContaining([
        "soldering_iron_temp",
        "lipo_jst_ph_polarity",
        "resistor_10k_non_polarized",
        "ul4200a_coin_cell_screw",
        "usb_external_3v3_backfeed",
      ])
    );

    const resCallout = beginner.globalSafetyCallouts.find((c) => c.id === "resistor_10k_non_polarized")!;
    expect(resCallout.body).toContain("Brown–Black–Orange–Gold");
    expect(resCallout.body).toContain("Brown–Black–Black–Red–Brown");
    expect(resCallout.body.toLowerCase()).toContain("non-polarized");

    const ironCallout = beginner.globalSafetyCallouts.find((c) => c.id === "soldering_iron_temp")!;
    expect(ironCallout.body).toContain("320–350°C");
    expect(ironCallout.body).toContain("300°C");

    // Standard omits beginner-only iron tutorial & resistor band tutorial, keeps critical/caution alerts
    const standard = generateAssemblyScript(unit, "standard");
    const stdIds = standard.globalSafetyCallouts.map((c) => c.id);
    expect(stdIds).not.toContain("soldering_iron_temp");
    expect(stdIds).not.toContain("resistor_10k_non_polarized");
    expect(stdIds).toContain("lipo_jst_ph_polarity");
    expect(stdIds).toContain("ul4200a_coin_cell_screw");
    expect(stdIds).toContain("usb_external_3v3_backfeed");

    // Quick keeps compact pin-to-pin HUD and critical polarity warning only
    const quick = generateAssemblyScript(unit, "quick");
    expect(quick.globalSafetyCallouts.map((c) => c.id)).toEqual(["lipo_jst_ph_polarity"]);
    const quickWire = quick.steps.find((s) => s.kind === "wire_solder");
    expect(quickWire?.subtitleText).toContain("→");
  });

  it("blocks AI polish that alters any pin, ref, wire color, AWG, cut length, or drops critical safety callouts", () => {
    const unit = makeRichPlanUnit();
    const base = generateAssemblyScript(unit, "standard").steps;

    // Safe polish: rewords prose while preserving every ref, pin, color, AWG, and mm length
    const validPolish = base.map((s) => ({
      ...s,
      subtitleText: `Carefully ${s.subtitleText}`,
    }));
    expect(validatePolishedScripts(base, validPolish)).toEqual({ ok: true, errors: [] });

    const wireIdx = base.findIndex((s) => s.kind === "wire_solder" && s.subtitleText.includes("D0"));
    expect(wireIdx).toBeGreaterThan(-1);

    // Altered pin (D0 -> D1)
    const badPin = base.map((s, i) =>
      i === wireIdx ? { ...s, subtitleText: s.subtitleText.replace("D0", "D1") } : s
    );
    const pinRes = validatePolishedScripts(base, badPin);
    expect(pinRes.ok).toBe(false);
    expect(pinRes.errors.some((e) => e.field === "pins")).toBe(true);

    // Altered wire color (blue -> green)
    const badColor = base.map((s, i) =>
      i === wireIdx ? { ...s, subtitleText: s.subtitleText.replace(/\bblue\b/i, "green") } : s
    );
    const colorRes = validatePolishedScripts(base, badColor);
    expect(colorRes.ok).toBe(false);
    expect(colorRes.errors.some((e) => e.field === "wire_colors")).toBe(true);

    // Altered AWG (26 AWG -> 22 AWG)
    const badAwg = base.map((s, i) =>
      i === wireIdx ? { ...s, subtitleText: s.subtitleText.replace(/\b26 AWG\b/i, "22 AWG") } : s
    );
    const awgRes = validatePolishedScripts(base, badAwg);
    expect(awgRes.ok).toBe(false);
    expect(awgRes.errors.some((e) => e.field === "awg")).toBe(true);

    // Altered cut length
    const badLen = base.map((s, i) =>
      i === wireIdx ? { ...s, subtitleText: s.subtitleText.replace(/\b\d+\s*mm\b/, "999 mm") } : s
    );
    const lenRes = validatePolishedScripts(base, badLen);
    expect(lenRes.ok).toBe(false);
    expect(lenRes.errors.some((e) => e.field === "cut_lengths")).toBe(true);

    // Dropped critical safety callout
    const critIdx = base.findIndex((s) => s.safetyCallouts.some((c) => c.severity === "critical"));
    expect(critIdx).toBeGreaterThan(-1);
    const droppedSafety = base.map((s, i) => (i === critIdx ? { ...s, safetyCallouts: [] } : s));
    const safetyRes = validatePolishedScripts(base, droppedSafety);
    expect(safetyRes.ok).toBe(false);
    expect(safetyRes.errors.some((e) => e.field === "safety_callouts")).toBe(true);
  });
});
