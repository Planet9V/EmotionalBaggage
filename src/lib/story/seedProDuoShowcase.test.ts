import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { evaluateAssemblyReadiness } from "@/lib/assembly/readiness";
import { ercSummary } from "@/lib/parts/erc";
import type { Item } from "@/lib/types";
import {
  PRO_DUO_CONCEPT_NAME,
  PRO_DUO_SHOWCASE_EVENT,
  seedProDuoShowcase,
} from "./seedProDuoShowcase";

function makeFakePool(options?: {
  hasProject?: boolean;
  alreadyDone?: boolean;
  existingBomRefs?: string[];
  existingWireCount?: number;
}) {
  const insertedFiles: Array<{ name: string; kind: string; size: number }> = [];
  const insertedItems: Array<{ section: string; title: string; body: string; status: string; data: Record<string, unknown> }> = [];
  const executedSql: Array<{ sql: string; params?: unknown[] }> = [];
  let nextFileId = 500;
  let nextItemId = 900;

  const query = async (sql: string, params?: unknown[]) => {
    executedSql.push({ sql, params });
    if (sql.includes("FROM projects WHERE id=$1")) {
      return { rowCount: options?.hasProject === false ? 0 : 1, rows: [] };
    }
    if (sql.includes("FROM events WHERE project_id=$1 AND kind=$2")) {
      return { rowCount: options?.alreadyDone ? 1 : 0, rows: [] };
    }
    if (sql.includes("kind='assembly.ready'")) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes("FROM files WHERE project_id=$1 AND sha256=$2")) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes("INSERT INTO files")) {
      const id = ++nextFileId;
      insertedFiles.push({
        name: String(params?.[1] ?? ""),
        kind: String(params?.[3] ?? ""),
        size: Number(params?.[4] ?? 0),
      });
      return { rowCount: 1, rows: [{ id }] };
    }
    if (sql.includes("SELECT id FROM items WHERE project_id=$1 AND section=$2")) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes("SELECT data->>'ref' AS ref FROM items")) {
      const refs = options?.existingBomRefs ?? ["U1"];
      return { rowCount: refs.length, rows: refs.map((ref) => ({ ref })) };
    }
    if (sql.includes("SELECT count(*)::text AS count FROM items")) {
      return { rowCount: 1, rows: [{ count: String(options?.existingWireCount ?? 0) }] };
    }
    if (sql.includes("data->>'toPin' = 'SPK_OUT'")) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes("INSERT INTO items")) {
      const section = String(params?.[1] ?? "");
      const title = String(params?.[2] ?? "");
      const body = String(params?.[3] ?? "");
      const rawData = typeof params?.[4] === "string" ? (JSON.parse(params[4]) as Record<string, unknown>) : {};
      const status = String(params?.[5] ?? "open");
      insertedItems.push({ section, title, body, status, data: rawData });
      return { rowCount: 1, rows: [{ id: ++nextItemId }] };
    }
    return { rowCount: 1, rows: [] };
  };

  const client = { query, release: vi.fn() };
  const pool = {
    query,
    connect: async () => client,
  } as unknown as Pool;

  return { pool, insertedFiles, insertedItems, executedSql };
}

describe("seedProDuoShowcase", () => {
  it("skips when baggage-claims concept is absent or already upgraded", async () => {
    const noProj = makeFakePool({ hasProject: false });
    expect(await seedProDuoShowcase(noProj.pool)).toEqual({ upgraded: false, bomCount: 0, wireCount: 0 });

    const done = makeFakePool({ hasProject: true, alreadyDone: true });
    expect(await seedProDuoShowcase(done.pool)).toEqual({ upgraded: false, bomCount: 0, wireCount: 0 });
  });

  it("upgrades stale MK1 install into full 14-part, 26-wire Pro Duo showcase with numeric fileIds", async () => {
    const { pool, insertedFiles, insertedItems, executedSql } = makeFakePool({
      hasProject: true,
      alreadyDone: false,
      existingBomRefs: ["U1"],
      existingWireCount: 0,
    });

    const res = await seedProDuoShowcase(pool);
    expect(res).toEqual({ upgraded: true, bomCount: 14, wireCount: 26 });

    expect(insertedFiles.map((f) => f.name)).toEqual([
      "carryon_pro_hero.png",
      "carryon_pro_underside.png",
      "baggage-claims-pro-duo-unit-a-carry-on-pro-enclosure.stl",
      "baggage-claims-pro-duo-unit-a-carry-on-pro-snapmaker-u1.3mf",
      "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-enclosure.stl",
      "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-snapmaker-u1.3mf",
    ]);
    expect(insertedFiles.every((f) => f.size > 0)).toBe(true);

    const fileRows = insertedItems.filter((r) => r.section === "concept/files");
    expect(fileRows).toHaveLength(6);
    for (const fr of fileRows) {
      expect(typeof fr.data.fileId).toBe("number");
    }

    const bomRows = insertedItems.filter((r) => r.section === "design/bom");
    const wireRows = insertedItems.filter((r) => r.section === "design/wiring");
    const encRows = insertedItems.filter((r) => r.section === "design/enclosure");
    expect(bomRows).toHaveLength(14);
    expect(wireRows).toHaveLength(26);
    expect(encRows).toHaveLength(1);
    expect(insertedItems.filter((r) => r.section === "design/requirements")).toHaveLength(6);
    expect(insertedItems.filter((r) => r.section === "prototype/tests")).toHaveLength(6);
    expect(insertedItems.filter((r) => r.section === "prototype/builds")).toHaveLength(2);
    expect(insertedItems.filter((r) => r.section === "production/suppliers")).toHaveLength(4);
    expect(insertedItems.filter((r) => r.section === "production/compliance")).toHaveLength(4);
    expect(insertedItems.filter((r) => r.section === "marketing/brand")).toHaveLength(1);
    expect(insertedItems.filter((r) => r.section === "sales/listing")).toHaveLength(1);
    expect(
      executedSql.some((q) => q.sql.includes("jsonb_build_object('parts'"))
    ).toBe(true);
    expect(
      executedSql.some((q) => q.sql.includes("sales_regions"))
    ).toBe(true);

    const encAuthored = encRows[0]?.data.authored as {
      checks: Array<{ label: string; ok: boolean }>;
      renders: Array<{ file: string; label: string }>;
    };
    expect(encAuthored.checks).toHaveLength(4);
    expect(encAuthored.checks.every((c) => c.ok)).toBe(true);
    expect(encAuthored.renders).toHaveLength(7);

    expect(
      executedSql.some(
        (q) => q.sql.includes("UPDATE projects SET name=$2") && q.params?.[1] === PRO_DUO_CONCEPT_NAME
      )
    ).toBe(true);
    expect(executedSql.some((q) => q.sql.includes("DELETE FROM settings"))).toBe(true);
    expect(
      executedSql.some((q) => q.sql.includes("INSERT INTO events") && q.params?.[1] === PRO_DUO_SHOWCASE_EVENT)
    ).toBe(true);
    expect(
      executedSql.some((q) => q.sql.includes("INSERT INTO events") && q.params?.[1] === "assembly.ready")
    ).toBe(true);

    const itemFixtures = (rows: typeof bomRows, offset: number): Item[] =>
      rows.map((r, idx) => ({
        id: offset + idx + 1,
        projectId: "baggage-claims",
        section: r.section,
        title: r.title,
        body: r.body,
        data: r.data,
        status: r.status,
        sort: offset + idx + 1,
      }));
    const partsItems = itemFixtures(bomRows, 0);
    const wireItems = itemFixtures(wireRows, 100);
    const erc = ercSummary({ parts: partsItems, wires: wireItems, pins: [] }, { projectId: "baggage-claims" });
    expect(erc.errors).toBe(0);
    expect(erc.ok).toBe(true);

    const readiness = evaluateAssemblyReadiness({
      productType: "electronics",
      items: [...partsItems, ...wireItems, ...itemFixtures(encRows, 200)],
      facts: { erc },
    });
    expect(readiness.canGenerate).toBe(true);
    expect(readiness.unitIds).toEqual(["A", "B"]);
  });

  it("preserves existing complete dual-unit BOM and wiring while registering marker and assets", async () => {
    const existingRefs = [
      "A-U1", "A-M1", "A-M2", "A-M3", "A-M4", "A-M5", "A-M6", "A-ENC1",
      "B-U1", "B-M1", "B-M2", "B-M3", "B-M4", "B-ENC1",
    ];
    const { pool, insertedItems } = makeFakePool({
      hasProject: true,
      alreadyDone: false,
      existingBomRefs: existingRefs,
      existingWireCount: 26,
    });

    const res = await seedProDuoShowcase(pool);
    expect(res).toEqual({ upgraded: true, bomCount: 14, wireCount: 26 });
    expect(insertedItems.filter((r) => r.section === "design/bom")).toHaveLength(0);
    expect(insertedItems.filter((r) => r.section === "design/wiring")).toHaveLength(0);
  });
});
