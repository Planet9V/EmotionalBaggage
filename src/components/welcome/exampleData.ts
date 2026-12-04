// The worked example's rows for the live views on the welcome page, read on the server from the seed modules
// (src/lib/seed.ts and src/lib/story/seed.ts): the rows a fresh install loads for Baggage Claims MK1, with the
// same default status the app's seeding gives a row ("open"). The welcome page is public, so it calls no API and
// reads no database for this (the public demo's database can be changed by any visitor); the rows are handed to
// the client as plain props.
//
// Nothing here is a stored picture or a typed figure:
//  - the enclosure is the concept's own enclosure row: an authored design, kept as files (product/printed.ts
//    reads its pieces, checks and renders);
//  - each stage's gate is worked out by the app's own gate rules (evaluateGate) on these rows, so the journey
//    shows every check as it truly stands for the example;
//  - the unit cost is the app's own build-up (referenceUnitCost).
import { SEED_ADDITIONS, SEED_ITEMS, SEED_PROJECT } from "@/lib/seed";
import { applySeedContent, storyRow } from "@/lib/seedContent";
import { SEED_SOURCES, SEED_STORY } from "@/lib/story/seed";
import { SOURCES_STORE } from "@/lib/story/parts";
import { readManifest } from "@/lib/story/seedFiles";
import { STORE } from "@/lib/domain";
import { ENCLOSURE_STORE } from "@/lib/process/computed";
import { processFor } from "@/lib/process/definitions";
import { evaluateGate } from "@/lib/process/evaluate";
import { buildCircuit } from "@/lib/parts/circuit";
import { checkCircuit } from "@/lib/parts/erc";
import { readEconomics } from "@/lib/economics/read";
import { referenceUnitCost, type UnitCost } from "@/lib/economics/compute";
import {
  PRO_DUO_BRAND_KIT,
  PRO_DUO_LISTING,
  PRO_DUO_WELCOME_SUMMARY,
  type ProDuoWelcomeSummary,
} from "@/lib/story/proDuoContent";
import type { Item } from "@/lib/types";

const CURRENCY = "USD"; // a new concept's currency
const PRODUCT_TYPE = "electronics"; // the example is electronics in an enclosure

/** Every row of the example as a fresh install holds it, each with its own id. */
function seedRows(storedFiles: ReadonlySet<string>): Item[] {
  const out: Item[] = [];
  const add = (section: string, title: string, body: string, data: Record<string, unknown>, status: string) =>
    out.push({ id: out.length + 1, projectId: SEED_PROJECT.id, section, title, body, data, status, sort: out.length });
  // the story and the list of source documents come first, as seedStory puts them
  // A fresh install stores the owner's documents in Files (seedFiles, from the seed manifest): those rows hold a
  // file. A document the manifest does not have is only listed, and the gate does not count it as a file.
  SEED_SOURCES.forEach((s, i) =>
    storedFiles.has(s.title) ? add(SOURCES_STORE, s.title, s.what, { kind: s.kind, fileName: s.title, fileId: i + 1 }, "stored") : add(SOURCES_STORE, s.title, s.what, { kind: s.kind, fileName: s.title }, "not uploaded"),
  );
  for (const r of SEED_STORY.map(storyRow)) add(r.section, r.title, r.body, r.data, r.status);
  for (const s of SEED_ITEMS) add(s.section, s.title, s.body ?? "", s.data ?? {}, s.status ?? "open");
  for (const [section, items] of Object.entries(SEED_ADDITIONS)) for (const s of items) add(section, s.title, s.body ?? "", s.data ?? {}, s.status ?? "open");
  // then the content batches entered since (src/lib/seedContent.ts), as seedContent applies them to a database
  return applySeedContent(out);
}

export type ExampleGate = { met: number; total: number; checks: { id: string; label: string; met: boolean; /** what was found, for a check that is not met */ detail: string }[] };

function gates(all: Item[]): Record<string, ExampleGate> {
  const parts = all.filter((r) => r.section === STORE.parts);
  const wires = all.filter((r) => r.section === STORE.wiring);
  // what the gates need beyond the rows, as a fresh install has it: the electrical checks' counts, and nothing
  // yet in the tables a campaign or "Send to printing" fills
  const findings = checkCircuit(buildCircuit(parts, wires, []), { projectId: SEED_PROJECT.id });
  const errors = findings.filter((f) => f.severity === "error").length;
  const facts = { currency: CURRENCY, erc: { ok: errors === 0, errors, warnings: findings.filter((f) => f.severity === "warning").length }, links: 0, results: 0, enclosureFiles: 0 };
  const concept = { name: SEED_PROJECT.name, oneLiner: SEED_PROJECT.oneLiner };
  return Object.fromEntries(
    processFor(PRODUCT_TYPE).stages.map((g) => {
      const checks = evaluateGate(g, all, concept, facts).checks.map((c) => ({ id: c.id, label: c.label, met: c.met, detail: c.met ? "" : c.detail }));
      return [g.stage, { met: checks.filter((c) => c.met).length, total: checks.length, checks }];
    }),
  );
}

export type ExampleData = {
  parts: Item[];
  wires: Item[];
  /** the concept's enclosure row: for the example, the design made outside the app's generators */
  enclosureRow: Item | null;
  /** the seeded rows the journey shows */
  decisions: Item[];
  claims: Item[];
  positioning: Item[];
  ads: Item[];
  listing: Item[];
  channels: Item[];
  /** more seeded rows, for the hero's artefacts, the drafting chain and the market stage (storyData.ts) */
  brief: Item[];
  requirements: Item[];
  printing: Item[];
  assembly: Item[];
  tests: Item[];
  economics: Item[];
  brand: Item[];
  landing: Item[];
  campaigns: Item[];
  social: Item[];
  launch: Item[];
  /** Unified two-unit Pro Duo system overview & Unit A/B renders */
  proDuo: ProDuoWelcomeSummary;
  /** every stage's gate, by stage key, in its true state for the example */
  gates: Record<string, ExampleGate>;
  /** the unit cost, built up by the app's own calculation at the example's first planned batch size */
  unit: UnitCost;
};

/** The example's rows, as the app's own Item rows, and what the app's own rules work out from them. */
export async function exampleData(): Promise<ExampleData> {
  const all = seedRows(new Set(((await readManifest()) ?? []).map((e) => e.title)));
  const of = (section: string) => all.filter((r) => r.section === section);
  const parts = of(STORE.parts);
  const brandItem: Item = {
    id: 90001,
    projectId: SEED_PROJECT.id,
    section: PRO_DUO_BRAND_KIT.section,
    title: PRO_DUO_BRAND_KIT.title,
    body: PRO_DUO_BRAND_KIT.body,
    data: PRO_DUO_BRAND_KIT.data,
    status: PRO_DUO_BRAND_KIT.status,
    sort: 90001,
  };
  const listingItem: Item = {
    id: 90002,
    projectId: SEED_PROJECT.id,
    section: PRO_DUO_LISTING.section,
    title: PRO_DUO_LISTING.title,
    body: PRO_DUO_LISTING.body,
    data: PRO_DUO_LISTING.data,
    status: PRO_DUO_LISTING.status,
    sort: 90002,
  };
  return {
    parts,
    wires: of(STORE.wiring),
    enclosureRow: of(ENCLOSURE_STORE)[0] ?? null,
    decisions: of("concept/decisions"),
    claims: of("research/claims"),
    positioning: of("marketing/positioning"),
    ads: of("marketing/ads"),
    listing: [listingItem],
    channels: of("sales/channels"),
    brief: of("concept/brief"),
    requirements: of("design/requirements"),
    printing: of("prototype/printing"),
    assembly: of("prototype/assembly"),
    tests: of("prototype/tests"),
    economics: of("production/economics"),
    brand: [...of("marketing/brand"), brandItem],
    landing: of("marketing/landing"),
    campaigns: of("marketing/campaigns"),
    social: of("marketing/social"),
    launch: of("marketing/launch"),
    proDuo: PRO_DUO_WELCOME_SUMMARY,
    gates: gates(all),
    unit: referenceUnitCost(readEconomics({ parts, economics: of("production/economics"), channels: of("sales/channels"), methods: of("production/methods"), batches: of("production/batches"), printJobs: of("prototype/printing") }, CURRENCY)),
  };
}
