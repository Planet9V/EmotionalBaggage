import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/types";
import { buildAssemblyPlan } from "./buildAssemblyPlan";
import { assemblyPlanSchema } from "./types";

function makeItem(partial: Partial<Item> & Pick<Item, "id" | "section" | "title">): Item {
  return {
    projectId: "proj_duo",
    body: "",
    data: {},
    status: "in hand",
    sort: partial.id,
    ...partial,
  };
}

describe("buildAssemblyPlan", () => {
  it("splits multi-unit A-*/B-* legacy materialized rows into centered Unit A and Unit B plans", () => {
    // Legacy rows intentionally omit `boardId`, `unitPrefix`, `library`, `connection`, `colour`
    const items: Item[] = [
      // Unit A (shifted to x = -65 mm in combined layout)
      makeItem({
        id: 1,
        section: "design/bom",
        title: "[Unit A] Seeed Studio XIAO ESP32S3",
        data: {
          ref: "A-U1",
          hardwareStudioId: "A-xiao_esp32s3",
          geometry: { shape: "box", size: [21, 7.2, 17.8], pos: [-65, 3.6, 0], explode: [0, 0, 0], basis: "library" },
        },
      }),
      makeItem({
        id: 2,
        section: "design/bom",
        title: "[Unit A] MAX98357A Class-D I2S Amp",
        data: {
          ref: "A-M1",
          accessoryId: "bc_max98357a",
          geometry: { shape: "box", size: [19.4, 3.2, 17.8], pos: [-45, 1.6, 12], explode: [0, 0, 0], basis: "library" },
        },
      }),
      makeItem({
        id: 3,
        section: "design/bom",
        title: "[Unit A] 3.7V 1000mAh LiPo Battery JST-PH",
        data: {
          ref: "A-M2",
          geometry: { shape: "box", size: [50, 6, 34], pos: [-65, 3, -24], explode: [0, 0, 0], basis: "library" },
        },
      }),
      makeItem({
        id: 4,
        section: "design/bom",
        title: "[Unit A] Carry-On Pro Enclosure",
        status: "to print",
        data: {
          ref: "A-ENC1",
          hardwareStudioId: "A-enclosure",
          geometry: {
            shape: "box",
            size: [72, 28, 72],
            pos: [-65, 14, 0],
            explode: [0, 35, 0],
            basis: "doc",
            print: true,
            file: { id: 101, name: "unit-a-enclosure.stl", format: "stl", scale: 1 },
          },
        },
      }),
      // Unit A wires (deliberately out of bench order to verify ground -> power -> signal -> audio sorting)
      makeItem({
        id: 10,
        section: "design/wiring",
        title: "A-U1 D1 → A-M1 BCLK",
        status: "to solder",
        data: { order: 1, from: "A-U1", fromPin: "D1", to: "A-M1", toPin: "BCLK", net: "I2S_BCLK", netClass: "signal" },
      }),
      makeItem({
        id: 11,
        section: "design/wiring",
        title: "A-U1 3V3 → A-M1 Vin",
        status: "to solder",
        data: { order: 2, from: "A-U1", fromPin: "3V3", to: "A-M1", toPin: "Vin", net: "A_3V3", netClass: "power" },
      }),
      makeItem({
        id: 12,
        section: "design/wiring",
        title: "A-U1 GND → A-M1 GND",
        status: "to solder",
        data: { order: 3, from: "A-U1", fromPin: "GND", to: "A-M1", toPin: "GND", net: "GND", netClass: "ground" },
      }),
      makeItem({
        id: 13,
        section: "design/wiring",
        title: "A-U1 BAT+ → A-M2 +",
        status: "to solder",
        data: { order: 4, from: "A-U1", fromPin: "BAT+", to: "A-M2", toPin: "+", net: "A_VBAT", netClass: "power" },
      }),

      // Unit B (shifted to x = +65 mm in combined layout)
      makeItem({
        id: 21,
        section: "design/bom",
        title: "[Unit B] Seeed Studio XIAO MG24 Sense",
        data: {
          ref: "B-U1",
          hardwareStudioId: "B-xiao_mg24_sense",
          geometry: { shape: "box", size: [17.8, 4.6, 21.0], pos: [65, 2.3, 0], explode: [0, 0, 0], basis: "library" },
        },
      }),
      makeItem({
        id: 22,
        section: "design/bom",
        title: "[Unit B] 2xCR2032 Coin-Cell Holder",
        data: {
          ref: "B-M1",
          geometry: { shape: "box", size: [46, 7.5, 24], pos: [65, 3.75, 22], explode: [0, 0, 0], basis: "library" },
        },
      }),
      makeItem({
        id: 23,
        section: "design/bom",
        title: "[Unit B] Baggage Tag Sidekick Enclosure",
        status: "to print",
        data: {
          ref: "B-ENC1",
          hardwareStudioId: "B-enclosure",
          geometry: {
            shape: "box",
            size: [58, 18, 60],
            pos: [65, 9, 0],
            explode: [0, 35, 0],
            basis: "doc",
            print: true,
            file: { id: 102, name: "unit-b-enclosure.stl", format: "stl", scale: 1 },
          },
        },
      }),
      makeItem({
        id: 30,
        section: "design/wiring",
        title: "B-U1 GND → B-M1 -",
        status: "to solder",
        data: { order: 1, from: "B-U1", fromPin: "GND", to: "B-M1", toPin: "-", net: "GND", netClass: "ground" },
      }),
      makeItem({
        id: 31,
        section: "design/wiring",
        title: "B-U1 3V3 → B-M1 +",
        status: "to solder",
        data: { order: 2, from: "B-U1", fromPin: "3V3", to: "B-M1", toPin: "+", net: "B_3V3", netClass: "power" },
      }),
    ];

    const plan = buildAssemblyPlan({
      projectId: "proj_duo",
      projectName: "Baggage Claims Pro Duo",
      items,
    });

    // Validates cleanly against the Zod schema
    const parsed = assemblyPlanSchema.safeParse(plan);
    expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues)).toBe(true);

    expect(plan.units).toHaveLength(2);
    const [unitA, unitB] = plan.units;

    expect(unitA.unitId).toBe("A");
    expect(unitA.boardId).toBe("xiao_esp32s3");
    expect(unitA.centerOffsetMm[0]).toBe(-65);
    expect(unitA.enclosureMesh?.stlFileId).toBe(101);
    expect(unitA.enclosureMesh?.worldPosMm[0]).toBe(0);

    // XIAO dims normalized to canonical 17.8 × 21.0 mm even though legacy geometry had swapped axes
    const u1A = unitA.parts.find((p) => p.ref === "A-U1")!;
    expect(u1A.dimsMm[0]).toBe(17.8);
    expect(u1A.dimsMm[2]).toBe(21.0);
    expect(u1A.worldPosMm[0]).toBe(0);
    expect(u1A.isHub).toBe(true);

    // LiPo battery inferred connection = jst-ph
    const lipoA = unitA.parts.find((p) => p.ref === "A-M2")!;
    expect(lipoA.connection).toBe("jst-ph");

    // Step phase ordering: prep -> place_part (hub first) -> wires (ground -> power -> signal) -> check_power -> close_enclosure
    expect(unitA.steps[0].kind).toBe("prep");
    const placeSteps = unitA.steps.filter((s) => s.kind === "place_part");
    expect(placeSteps[0].partRef).toBe("A-U1");

    const wireSteps = unitA.steps.filter((s) => s.kind === "wire_solder" || s.kind === "wire_connect");
    expect(wireSteps.map((s) => s.netClass)).toEqual(["ground", "power", "power", "signal"]);

    // Underside BAT+ pad triggers involvesBottomPad = true
    const batStep = wireSteps.find((s) => s.fromPin === "BAT+");
    expect(batStep?.involvesBottomPad).toBe(true);
    expect(batStep?.fromPadSide).toBe("bottom");

    expect(unitA.steps[unitA.steps.length - 2].kind).toBe("check_power");
    expect(unitA.steps[unitA.steps.length - 1].kind).toBe("close_enclosure");

    // Unit B checks: centered from +65 to 0, MG24 board inferred, UL 4200A M2 screw flagged
    expect(unitB.unitId).toBe("B");
    expect(unitB.boardId).toBe("xiao_mg24_sense");
    expect(unitB.centerOffsetMm[0]).toBe(65);
    expect(unitB.parts.find((p) => p.ref === "B-U1")?.worldPosMm[0]).toBe(0);
    const closeB = unitB.steps[unitB.steps.length - 1];
    expect(closeB.kind).toBe("close_enclosure");
    if (closeB.kind === "close_enclosure") {
      expect(closeB.requiresUl4200aScrew).toBe(true);
    }
  });

  it("emits wire_connect for plug-to-plug JST-PH / Dupont connections", () => {
    const items: Item[] = [
      makeItem({
        id: 1,
        section: "design/bom",
        title: "Battery Harness Header",
        data: {
          ref: "J1",
          connection: "jst-ph",
          geometry: { shape: "box", size: [8, 6, 6], pos: [0, 3, 0], explode: [0, 0, 0], basis: "typical" },
        },
      }),
      makeItem({
        id: 2,
        section: "design/bom",
        title: "3.7V 1000mAh LiPo Battery JST-PH",
        data: {
          ref: "BAT1",
          connection: "jst-ph",
          geometry: { shape: "box", size: [50, 6, 34], pos: [0, 3, 30], explode: [0, 0, 0], basis: "typical" },
        },
      }),
      makeItem({
        id: 3,
        section: "design/wiring",
        title: "BAT1 + → J1 +",
        status: "to solder",
        data: { order: 1, from: "BAT1", fromPin: "+", to: "J1", toPin: "+", net: "VBAT", netClass: "power", colour: "red" },
      }),
    ];

    const plan = buildAssemblyPlan({ projectId: "proj_plug", projectName: "Plug Test", items });
    expect(plan.units).toHaveLength(1);
    expect(plan.units[0].unitId).toBe("main");
    const wireStep = plan.units[0].steps.find((s) => s.kind === "wire_connect");
    expect(wireStep).toBeDefined();
    expect(wireStep?.wireColorName).toBe("red");
  });

  it("formats clean unit labels without duplicated project or unit prefixes", () => {
    const items: Item[] = [
      makeItem({
        id: 10,
        section: "design/bom",
        title: "[Unit B] XIAO nRF52840 Sense",
        data: { ref: "B-U1", geometry: { shape: "box", size: [17.8, 7.2, 21], pos: [65, 3.6, 0], explode: [0, 0, 0], basis: "doc" } },
      }),
      makeItem({
        id: 11,
        section: "design/bom",
        title: "[Unit B] Baggage Claims Pro Duo — Unit B: Baggage Tag Sidekick Enclosure",
        data: { ref: "B-ENC1", geometry: { shape: "box", size: [62, 12.8, 92], pos: [65, 6.4, 0], explode: [0, 0, 0], basis: "doc" } },
      }),
      makeItem({
        id: 12,
        section: "design/bom",
        title: "[Unit B] WT588F02B-8S Voice Module",
        data: { ref: "B-M1", geometry: { shape: "box", size: [18, 3, 14], pos: [51, 3, 0], explode: [0, 0, 0], basis: "doc" } },
      }),
      makeItem({
        id: 13,
        section: "design/wiring",
        title: "B-U1 GND → B-M1 GND",
        data: { order: 1, from: "B-U1", fromPin: "GND", to: "B-M1", toPin: "GND", net: "GND", netClass: "ground" },
      }),
    ];
    const plan = buildAssemblyPlan({
      projectId: "baggage-claims",
      projectName: "Baggage Claims Pro Duo (Unit A + Unit B)",
      items,
    });
    expect(plan.units).toHaveLength(1);
    expect(plan.units[0].label).toBe("Unit B — Baggage Tag Sidekick");
  });
});
