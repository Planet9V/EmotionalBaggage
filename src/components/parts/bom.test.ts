import { describe, expect, it } from "vitest";
import { toPart, type Part } from "@/lib/domain";
import { detectUnitPrefix, groupParts } from "./bom";

function makePart(id: number, ref: string, line: number, status = "to buy", source = "Amazon"): Part {
  return toPart({
    id,
    projectId: "baggage-claims",
    section: "design/bom",
    title: `Part ${ref}`,
    body: "",
    status,
    sort: id,
    data: { ref, qty: 1, line, source },
  });
}

describe("bom multi-unit grouping", () => {
  it("extracts unit prefixes from ref designators and explicit unitPrefix fields", () => {
    expect(detectUnitPrefix("A-U1")).toBe("A");
    expect(detectUnitPrefix("B-ENC1")).toBe("B");
    expect(detectUnitPrefix("U1")).toBeNull();
    expect(detectUnitPrefix("Custom", "b")).toBe("B");
  });

  it("groups Unit A and Unit B parts with independent cost subtotals", () => {
    const parts = [
      makePart(1, "A-U1", 7.5),
      makePart(2, "A-M1", 5.95),
      makePart(3, "B-U1", 9.9),
      makePart(4, "B-ENC1", 0.56, "to print", "Snapmaker U1"),
      makePart(5, "STR1", 2.0),
    ];

    const grouped = groupParts(parts, "unit");
    expect(grouped.map((g) => g.key)).toEqual([
      "Unit A — Carry-On Pro",
      "Unit B — Baggage Tag Sidekick",
      "Shared / Unassigned",
    ]);
    expect(grouped[0].parts.map((p) => p.ref)).toEqual(["A-U1", "A-M1"]);
    expect(grouped[0].total).toBeCloseTo(13.45, 2);
    expect(grouped[1].parts.map((p) => p.ref)).toEqual(["B-U1", "B-ENC1"]);
    expect(grouped[1].total).toBeCloseTo(10.46, 2);
    expect(grouped[2].parts.map((p) => p.ref)).toEqual(["STR1"]);
    expect(grouped[2].total).toBeCloseTo(2.0, 2);
  });
});
