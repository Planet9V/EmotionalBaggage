import { NextResponse } from "next/server";
import { isPlatformAdmin } from "@/lib/admin/guard";
import { ITEM_COLS, logEventIn, q, tx, type ItemRow } from "@/lib/db";
import { body, route, sessionOf } from "@/lib/api/route";
import { assertConceptQuota } from "@/lib/billing/subscriptions";
import { defaultStatus, newProject } from "@/lib/api/schemas";
import { archivedFilter, CONCEPT_SELECT, insertConcept, loadConcept, productTypeField, toConcept, type ConceptRow } from "@/lib/api/concepts";
import { DEFAULT_PRODUCT_TYPE } from "@/lib/productTypes";
import { assertNewClaim } from "@/lib/research/rules";
import { assertNewPrintJob } from "@/lib/slicing/rules";
import { assertBuildMayPass, assertLinks } from "@/lib/trace/links";
import { mirrorLinks } from "@/lib/trace/mirror";

const WHERE = {
  active: "WHERE p.archived_at IS NULL",
  archived: "WHERE p.archived_at IS NOT NULL",
  all: "",
} as const;

/** ?archived=1 lists only archived concepts, ?archived=all lists every concept; otherwise archived ones are left out. */
export const GET = route(async (req?: Request) => {
  const filter = archivedFilter(req ? new URL(req.url).searchParams.get("archived") : null);
  const rows = await q<ConceptRow>(`${CONCEPT_SELECT} ${WHERE[filter]} ORDER BY p.created_at, p.id`);
  return NextResponse.json({ projects: rows.map(toConcept) });
});

const createConcept = newProject.extend({ productType: productTypeField.optional() });

export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const admin = await isPlatformAdmin(req);
  await assertConceptQuota(`user:${session.username}`, admin);
  const b = await body(req, createConcept);
  for (const it of b.items ?? []) { assertNewClaim(it); assertNewPrintJob(it); }
  const oneLiner = b.oneLiner ?? "";
  const productType = b.productType ?? DEFAULT_PRODUCT_TYPE;
  const id = await tx(async (c) => {
    const made = await insertConcept(c, { name: b.name, oneLiner, productType });
    const items = b.items ?? [];
    const inserted: ItemRow[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const r = await c.query<ItemRow>(
        `INSERT INTO items (project_id, section, title, body, data, status, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${ITEM_COLS}`,
        [made, it.section, it.title, it.body ?? "", JSON.stringify(it.data ?? {}), it.status ?? defaultStatus(it.section), i]
      );
      inserted.push(r.rows[0]);
    }
    // Links between the new rows are checked once all of them exist.
    for (const it of items) {
      await assertLinks(c, made, it.section, it.data);
      await assertBuildMayPass(c, made, { section: it.section, title: it.title, status: it.status ?? defaultStatus(it.section), data: it.data ?? {} });
    }
    // Links written at one end are written at the other too (traceability).
    for (const row of inserted) await mirrorLinks(c, null, row);
    await logEventIn(c, made, "project.created", `Concept "${b.name}" created`, { productType, after: { name: b.name, oneLiner, productType, rows: items.length } });
    return made;
  });
  return NextResponse.json({ project: await loadConcept(id) }, { status: 201 });
});
