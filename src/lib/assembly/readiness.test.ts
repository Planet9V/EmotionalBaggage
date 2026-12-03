import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/types";
import { computeDesignFingerprint, evaluateAssemblyReadiness } from "./readiness";
import { assemblyReadinessSchema } from "./types";

function makeItem(partial: Partial<Item> & Pick<Item, "id" | "section" | "title">): Item {
  return {
    projectId: "proj_ready",
    body: "",
    data: {},
    status: "in hand",
    sort: partial.id,
    ...partial,
  };
}

function makeReadyItems(): Item[] {
  return [
    makeItem({
      id: 1,
      section: "design/bom",
      title: "Seeed Studio XIAO ESP32S3",
      data: {
        ref: "U1",
        geometry: { shape: "box", size: [17.8, 7.2, 21], pos: [0, 3.6, 0], explode: [0, 0, 0], basis: "library" },
      },
    }),
    makeItem({
      id: 2,
      section: "design/bom",
      title: "MAX98357A Amp",
      data: {
        ref: "M1",
        geometry: { shape: "box", size: [19.4, 3.2, 17.8], pos: [24, 1.6, 0], explode: [0, 0, 0], basis: "library" },
      },
    }),
    makeItem({
      id: 3,
      section: "design/bom",
      title: "CSG Enclosure",
      status: "to print",
      data: {
        ref: "ENC1",
        geometry: {
          shape: "box",
          size: [70, 28, 70],
          pos: [0, 14, 0],
          explode: [0, 35, 0],
          basis: "doc",
          print: true,
          file: { id: 55, name: "enc.stl", format: "stl", scale: 1 },
        },
      },
    }),
    makeItem({
      id: 10,
      section: "design/wiring",
      title: "U1 GND → M1 GND",
      status: "to solder",
      data: {
        order: 1,
        from: "U1",
        fromPin: "GND",
        to: "M1",
        toPin: "GND",
        net: "GND",
        netClass: "ground",
        routedLengthMm: 35,
        routedPath: [
          [7.62, 7.2, -5.08],
          [24, 3.2, -7.6],
        ],
      },
    }),
  ];
}

describe("assembly readiness evaluator & design fingerprint", () => {
  it("returns applicable: false for pure printed/physical concepts without wires", () => {
    const items = [
      makeItem({
        id: 1,
        section: "design/bom",
        title: "3D Printed Bracket",
        status: "to print",
        data: { ref: "P1" },
      }),
    ];

    const printed = evaluateAssemblyReadiness({ productType: "printed", items });
    expect(printed.applicable).toBe(false);
    expect(printed.canGenerate).toBe(false);
    expect(printed.checks).toEqual([]);

    const physical = evaluateAssemblyReadiness({ productType: "physical", items });
    expect(physical.applicable).toBe(false);
    expect(physical.canGenerate).toBe(false);
  });

  it("blocks generation (not_ready) when ERC fails, wires are missing, or geometry is absent", () => {
    const baseItems = makeReadyItems();

    // ERC error blocks generation
    const ercFail = evaluateAssemblyReadiness({
      productType: "electronics",
      items: baseItems,
      facts: { erc: { ok: false, errors: 2, warnings: 0 } },
      processState: { stage: "prototype", gates: [] },
    });
    expect(ercFail.state).toBe("not_ready");
    expect(ercFail.canGenerate).toBe(false);
    expect(ercFail.checks.find((c) => c.id === "assembly.erc-clean")?.met).toBe(false);

    // Zero wires blocks generation
    const noWires = evaluateAssemblyReadiness({
      productType: "electronics",
      items: baseItems.filter((i) => i.section !== "design/wiring"),
      facts: { erc: { ok: true, errors: 0, warnings: 0 } },
    });
    expect(noWires.state).toBe("not_ready");
    expect(noWires.checks.find((c) => c.id === "assembly.wires-defined")?.met).toBe(false);

    // Missing geometry on a wired part blocks generation
    const noGeomItems = baseItems.map((i) =>
      i.id === 2 ? { ...i, data: { ref: "M1" } } : i
    );
    const noGeom = evaluateAssemblyReadiness({
      productType: "electronics",
      items: noGeomItems,
      facts: { erc: { ok: true, errors: 0, warnings: 0 } },
    });
    expect(noGeom.state).toBe("not_ready");
    expect(noGeom.checks.find((c) => c.id === "assembly.parts-placed")?.met).toBe(false);
  });

  it("distinguishes ready vs ready_with_warnings cleanly", () => {
    const items = makeReadyItems();

    const ready = evaluateAssemblyReadiness({
      productType: "electronics",
      items,
      facts: { erc: { ok: true, errors: 0, warnings: 0 } },
      processState: { stage: "prototype", gates: [] },
    });
    expect(assemblyReadinessSchema.safeParse(ready).success).toBe(true);
    expect(ready.state).toBe("ready");
    expect(ready.canGenerate).toBe(true);
    expect(ready.warnings).toHaveLength(0);

    // ERC warning + still in design stage -> ready_with_warnings
    const warn = evaluateAssemblyReadiness({
      productType: "electronics",
      items,
      facts: { erc: { ok: true, errors: 0, warnings: 1 } },
      processState: { stage: "design", gates: [] },
    });
    expect(warn.state).toBe("ready_with_warnings");
    expect(warn.canGenerate).toBe(true);
    expect(warn.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it("produces deterministic sha256 designFingerprint that detects a single wire or part change", () => {
    const itemsA = makeReadyItems();
    const fp1 = computeDesignFingerprint({ items: itemsA, enclosureFileSha256s: ["abc123"] });
    const fp2 = computeDesignFingerprint({ items: [...itemsA].reverse(), enclosureFileSha256s: ["abc123"] });
    expect(fp1).toMatch(/^[a-f0-9]{64}$/);
    expect(fp1).toBe(fp2);

    // Move one wire pin -> fingerprint changes
    const itemsMovedWire = itemsA.map((i) =>
      i.id === 10 ? { ...i, data: { ...i.data, fromPin: "D0" } } : i
    );
    const fpMoved = computeDesignFingerprint({ items: itemsMovedWire, enclosureFileSha256s: ["abc123"] });
    expect(fpMoved).not.toBe(fp1);

    // Change enclosure STL hash -> fingerprint changes
    const fpNewStl = computeDesignFingerprint({ items: itemsA, enclosureFileSha256s: ["def456"] });
    expect(fpNewStl).not.toBe(fp1);
  });
});
