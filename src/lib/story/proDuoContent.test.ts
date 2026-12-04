import { describe, expect, it } from "vitest";
import { checkListing, listingCategory } from "@/lib/content/channels";
import { dataSchemaFor } from "@/lib/domain/schemas";
import { checkColour } from "@/lib/market/contrast";
import { readKit } from "@/lib/market/brandKit";
import type { Item } from "@/lib/types";
import {
  PRO_DUO_BRAND_KIT,
  PRO_DUO_LISTING,
  PRO_DUO_REQUIREMENTS,
  PRO_DUO_STORY_UPDATES,
  PRO_DUO_SUPPLIER_MAP,
  PRO_DUO_TESTS,
  PRO_DUO_TRACE_LINKS,
  getAllProDuoStageRows,
} from "./proDuoContent";

describe("proDuoContent", () => {
  it("validates every Stage 01-07 row against Shipwright's domain Zod schemas", () => {
    const rows = getAllProDuoStageRows();
    expect(rows.length).toBeGreaterThanOrEqual(30);

    for (const row of rows) {
      const parsed = dataSchemaFor(row.section).safeParse(row.data);
      if (!parsed.success) {
        throw new Error(`Schema validation failed for ${row.section} "${row.title}": ${parsed.error.message}`);
      }
      expect(parsed.success).toBe(true);
    }
  });

  it("provides all 9 updated Concept Story parts", () => {
    expect(Object.keys(PRO_DUO_STORY_UPDATES).sort()).toEqual([
      "gate",
      "how",
      "open",
      "origin",
      "pitch",
      "positioning",
      "voice",
      "who",
      "why",
    ]);
  });

  it("parses Heritage Saddle Brand Kit cleanly with valid WCAG contrast hex colours", () => {
    const kitItem: Item = {
      id: 1,
      projectId: "baggage-claims",
      section: PRO_DUO_BRAND_KIT.section,
      title: PRO_DUO_BRAND_KIT.title,
      body: PRO_DUO_BRAND_KIT.body,
      status: PRO_DUO_BRAND_KIT.status,
      data: PRO_DUO_BRAND_KIT.data,
      sort: 1,
    };
    const kit = readKit(kitItem);
    expect(kit).not.toBeNull();
    expect(kit?.colours?.length).toBeGreaterThanOrEqual(3);
    for (const c of kit?.colours ?? []) {
      const checked = checkColour(c.hex);
      expect(checked).not.toBeNull();
    }
  });

  it("passes Amazon Electronics listing checks with zero refusals and zero policy warnings", () => {
    const fields = PRO_DUO_LISTING.data.fields as {
      title: string;
      bullets: string[];
      description: string;
      searchTerms: string;
    };
    const problems = checkListing(listingCategory("electronics"), fields, { forApproval: true });
    expect(problems).toEqual([]);
  });

  it("maps every Traceability link cleanly to valid Pro Duo requirement keys, A-*/B-* BOM refs, and test keys", () => {
    const reqKeys = new Set(PRO_DUO_REQUIREMENTS.map((r) => String(r.data.key)));
    const testKeys = new Set(PRO_DUO_TESTS.map((t) => String(t.data.key)));
    const bomRefs = new Set(Object.keys(PRO_DUO_SUPPLIER_MAP));

    expect(bomRefs.size).toBe(14);
    expect(PRO_DUO_TRACE_LINKS.length).toBe(PRO_DUO_REQUIREMENTS.length);

    const coveredParts = new Set<string>();
    const coveredTests = new Set<string>();

    for (const link of PRO_DUO_TRACE_LINKS) {
      expect(reqKeys.has(link.requirementKey)).toBe(true);
      expect(link.partRefs.length).toBeGreaterThan(0);
      expect(link.testKeys.length).toBeGreaterThan(0);

      for (const ref of link.partRefs) {
        expect(bomRefs.has(ref)).toBe(true);
        coveredParts.add(ref);
      }
      for (const tk of link.testKeys) {
        expect(testKeys.has(tk)).toBe(true);
        coveredTests.add(tk);
      }
    }

    expect(coveredParts).toEqual(bomRefs);
    expect(coveredTests).toEqual(testKeys);
  });
});
