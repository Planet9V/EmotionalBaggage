import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Ordered documentation categories displayed on the `/docs` Wiki Index. */
export const DOC_CATEGORIES = [
  "Onboarding",
  "User & Billing",
  "Admin & Operations",
  "Architecture & Design",
] as const;

/** Union of supported documentation category names. */
export type DocCategory = (typeof DOC_CATEGORIES)[number];

/** Metadata describing a single static Markdown guide rendered under `/docs/[slug]`. */
interface DocPageEntry {
  readonly slug: string;
  readonly category: DocCategory;
  readonly dir?: "guide" | "design";
  readonly title: string;
  readonly audience: string;
  readonly blurb: string;
}

/**
 * The pages shown under Documentation, grouped in reading order.
 * They are read from `docs/guide` or `docs/design` at build time and served static.
 */
export const DOC_PAGES = [
  {
    slug: "principal-onboarding",
    category: "Onboarding",
    title: "Principal-Level Guide",
    audience: "Senior engineers & AI sessions",
    blurb: "Core architectural insight, system topology, domain ER diagram, and key engineering tradeoffs.",
  },
  {
    slug: "zero-to-hero",
    category: "Onboarding",
    title: "Zero-to-Hero Learning Path",
    audience: "New contributors",
    blurb: "TypeScript and Next.js side-by-side with Python, 7-stage domain walkthrough, dev setup, and 40+ term glossary.",
  },
  {
    slug: "handover",
    category: "Onboarding",
    title: "Project Handover & Operations",
    audience: "Operators & new sessions",
    blurb: "Zero-context engineering handover covering live Railway state, Stripe & SMTP setup, runbooks, and test guardrails.",
  },
  {
    slug: "user",
    category: "User & Billing",
    title: "User guide",
    audience: "Anyone using the workbench",
    blurb: "The seven stages, Baggage Claims Pro Duo, Dual-Fleet Agents, Hardware Studio, Account Billing, and public teardowns.",
  },
  {
    slug: "billing-stripe",
    category: "User & Billing",
    title: "Stripe Billing & Subscriptions",
    audience: "Admins & developers",
    blurb: "Maker & Studio tiers, $10 credit top-ups, 1-click plan sync, idempotent webhooks, Customer Portal, and Test-to-Live cutover.",
  },
  {
    slug: "admin",
    category: "Admin & Operations",
    title: "Admin guide",
    audience: "Whoever installs and maintains it",
    blurb: "Install, settings, Pricing & Payments, Funnel analytics, Email, health, backups, and updating.",
  },
  {
    slug: "railway",
    category: "Admin & Operations",
    title: "Deploying on Railway",
    audience: "Whoever installs and maintains it",
    blurb: "Live Railway hosting topology, four services, environment variables, Stripe webhooks, SMTP, and security steps.",
  },
  {
    slug: "code-use",
    category: "Admin & Operations",
    title: "Code use",
    audience: "Everyone",
    blurb: "Every third-party library, image, font and copied file, its licence and how it is used, with the attestation.",
  },
  {
    slug: "developer",
    category: "Architecture & Design",
    title: "Developer guide",
    audience: "Whoever changes the code",
    blurb: "Stack, layout, data model, API rules, Stripe SDK, first-party funnel, tests, and common changes.",
  },
  {
    slug: "system-context",
    category: "Architecture & Design",
    title: "System context",
    audience: "Everyone",
    blurb: "The people who use Shipwright and the external systems it touches, with a system context diagram.",
  },
  {
    slug: "database",
    category: "Architecture & Design",
    dir: "design",
    title: "Database design",
    audience: "Whoever changes the code",
    blurb: "The tables, the rules the database enforces itself, migrations, and the tables still to come.",
  },
  {
    slug: "wiring",
    category: "Architecture & Design",
    dir: "design",
    title: "Wiring model",
    audience: "Whoever changes the code",
    blurb: "Part kinds, pins, wires, nets, electrical checks, wire routing and the three schematic views.",
  },
  {
    slug: "vector-search",
    category: "Architecture & Design",
    dir: "design",
    title: "Vector search",
    audience: "Whoever changes the code or tunes the database",
    blurb: "PostgreSQL 19 and pgvector at 4,096 numbers per vector: what the limits are, the settings chosen, and the measurements behind them.",
  },
  {
    slug: "visual-system",
    category: "Architecture & Design",
    dir: "design",
    title: "Visual system",
    audience: "Whoever changes the code",
    blurb: "Foundations, the frame, four page patterns, six states, diagrams and 3D.",
  },
] as const satisfies readonly DocPageEntry[];

/** Union of all registered documentation page slugs. */
export type DocSlug = (typeof DOC_PAGES)[number]["slug"];

/** A single hierarchical node inside `docs/wiki/catalogue.json`. */
export interface WikiCatalogueNode {
  /** Human-readable section or guide title. */
  title: string;
  /** Short identifier for the node. */
  name?: string;
  /** Optional `DOC_PAGES` slug for linking directly to `/docs/[slug]`. */
  docSlug?: string;
  /** Deep-dive exploration prompt citing verified repo files (`path:line`). */
  prompt?: string;
  /** Optional explicit list of cited repository files. */
  files?: string[];
  /** Nested child nodes (max 4 levels total, max 8 children per node). */
  children?: WikiCatalogueNode[];
}

/** Root structure of the hierarchical Wiki catalogue (`docs/wiki/catalogue.json`). */
export interface WikiCatalogue {
  /** Top-level Wiki title. */
  title: string;
  /** Concise summary of the Wiki architecture. */
  description: string;
  /** Project identifier the catalogue was generated for. */
  generatedFor?: string;
  /** Ordered top-level sections, starting with `"Onboarding"`. */
  items: WikiCatalogueNode[];
}

/**
 * Looks up a documentation page entry by its URL slug.
 *
 * @param slug - The route slug from `/docs/[slug]`.
 * @returns The matching `DOC_PAGES` metadata entry, or `undefined` if not found.
 */
export function findDoc(slug: string) {
  return DOC_PAGES.find((d) => d.slug === slug);
}

/**
 * Reads the Markdown source for a registered documentation slug from disk.
 *
 * Guides live in `docs/guide`; design decisions live in `docs/design`.
 *
 * @param slug - Valid `DocSlug` identifying the guide or design doc.
 * @returns UTF-8 Markdown contents of the requested document.
 */
export function readDoc(slug: DocSlug): string {
  const page = DOC_PAGES.find((d) => d.slug === slug);
  const dir = page && "dir" in page && page.dir ? page.dir : "guide";
  return readFileSync(join(process.cwd(), "docs", dir, `${slug}.md`), "utf8");
}

/**
 * Reads and parses the hierarchical Wiki catalogue from `docs/wiki/catalogue.json`.
 *
 * Safely catches filesystem or JSON parsing errors, logs them to stderr, and
 * returns an empty fallback catalogue so static rendering never crashes.
 *
 * @returns Parsed `WikiCatalogue` object with top-level `items`.
 */
export function readWikiCatalogue(): WikiCatalogue {
  const fallback: WikiCatalogue = {
    title: "Shipwright Engineering & Operations Wiki",
    description: "Hierarchical documentation architecture map.",
    items: [],
  };
  try {
    const raw = readFileSync(join(process.cwd(), "docs", "wiki", "catalogue.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as WikiCatalogue).items)) {
      console.error("[docs] Invalid wiki catalogue structure in docs/wiki/catalogue.json");
      return fallback;
    }
    return parsed as WikiCatalogue;
  } catch (err) {
    console.error("[docs] Failed to read docs/wiki/catalogue.json:", err);
    return fallback;
  }
}

const REPO_FILE_PATTERN =
  /(?:^|[\s`(["',])((?:(?:src|docs|planner|slicer|tests|scripts|migrations|public|e2e)\/[A-Za-z0-9_.\-\[\]\/]+\.[A-Za-z0-9]+|README\.md|HANDOVER\.md|\.env\.example|Dockerfile|docker-compose\.yml|package\.json|next\.config\.ts|tsconfig\.json|vitest\.config\.m?ts|playwright\.config\.ts)(?::\d+(?:-\d+)?)?)/g;

/**
 * Extracts cited repository file references (optionally with `:line` suffixes) from a catalogue node.
 *
 * Inspects both `node.files` and any repo file paths embedded inside `node.prompt`.
 *
 * @param node - A `WikiCatalogueNode` from `catalogue.json`.
 * @returns Deduplicated array of cited file references (e.g. `src/lib/menu.ts:12`).
 */
export function extractCitedFiles(node: WikiCatalogueNode): string[] {
  const refs = new Set<string>();
  if (Array.isArray(node.files)) {
    for (const file of node.files) {
      const trimmed = file.trim();
      if (trimmed) refs.add(trimmed);
    }
  }
  if (typeof node.prompt === "string" && node.prompt.length > 0) {
    for (const match of node.prompt.matchAll(REPO_FILE_PATTERN)) {
      const candidate = match[1]?.trim();
      if (candidate) refs.add(candidate);
    }
  }
  return [...refs];
}
