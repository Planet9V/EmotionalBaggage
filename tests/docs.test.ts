import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DOC_CATEGORIES,
  DOC_PAGES,
  extractCitedFiles,
  readDoc,
  readWikiCatalogue,
  type WikiCatalogueNode,
} from "@/lib/docs";
import { STAGES } from "@/lib/menu";

function countGlossaryEntries(markdown: string): number {
  const headingMatch = /^##[^\n]*glossary[^\n]*\n/im.exec(markdown);
  let section = markdown;
  if (headingMatch) {
    const start = headingMatch.index + headingMatch[0].length;
    const nextH2 = markdown.indexOf("\n## ", start);
    section = nextH2 === -1 ? markdown.slice(start) : markdown.slice(start, nextH2);
  }

  const numbered = section.match(/^\s*\d+\.\s+\S/gm)?.length ?? 0;
  const bulleted = section.match(/^\s*[-*]\s+(?:\*\*|`)[^\n]+/gm)?.length ?? 0;
  const headings = section.match(/^\s*###\s+\S/gm)?.length ?? 0;

  // Count markdown table rows excluding header row and separator row (`| --- |`).
  const tableLines = section
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|") && !/^\|\s*:?-{2,}/.test(line));
  const tableRows = Math.max(0, tableLines.length - 1);

  return Math.max(numbered, bulleted, headings, tableRows);
}

function walkCatalogue(
  nodes: WikiCatalogueNode[],
  depth: number,
  visitor: (node: WikiCatalogueNode, depth: number) => void,
) {
  for (const node of nodes) {
    visitor(node, depth);
    if (Array.isArray(node.children) && node.children.length > 0) {
      walkCatalogue(node.children, depth + 1, visitor);
    }
  }
}

describe("the in-app documentation", () => {
  it("has a user, an admin and a developer guide, each with real content", () => {
    expect(DOC_PAGES.map((d) => d.slug)).toEqual(expect.arrayContaining(["user", "admin", "developer"]));
    for (const d of DOC_PAGES) {
      const text = readDoc(d.slug);
      expect(text.startsWith("# ")).toBe(true);
      expect(text.length).toBeGreaterThan(1500);
    }
  });

  it("names every stage and every section of the menu in the user guide", () => {
    const guide = readDoc("user").toLowerCase();
    const missing = STAGES.flatMap((s) => [s.label, ...s.sections.map((x) => x.label)]).filter(
      (label) => !guide.includes(label.toLowerCase()),
    );
    expect(missing).toEqual([]);
  });

  it("documents every setting in .env.example in the admin guide, except those for unbuilt features", () => {
    const env = readFileSync(".env.example", "utf8");
    const built = env.split("# Not built yet")[0];
    const names = [...built.matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]);
    const admin = readDoc("admin");
    expect(names.filter((n) => !admin.includes(n))).toEqual([]);
  });

  it("registers the 4 new onboarding and billing guides with valid categories and real content", () => {
    const slugs = DOC_PAGES.map((d) => d.slug);
    const newSlugs = ["principal-onboarding", "zero-to-hero", "billing-stripe", "handover"] as const;
    expect(slugs).toEqual(expect.arrayContaining([...newSlugs]));

    for (const d of DOC_PAGES) {
      expect(DOC_CATEGORIES).toContain(d.category);
    }

    const railway = DOC_PAGES.find((d) => d.slug === "railway");
    expect(railway?.blurb).not.toContain("Not deployed yet");

    for (const slug of newSlugs) {
      const text = readDoc(slug);
      expect(text.startsWith("# "), `${slug} should start with H1`).toBe(true);
      expect(text.length, `${slug} should exceed 1500 chars`).toBeGreaterThan(1500);
    }
  });

  it("includes at least 40 glossary entries in the zero-to-hero guide", () => {
    const zeroToHero = readDoc("zero-to-hero");
    const entryCount = countGlossaryEntries(zeroToHero);
    expect(entryCount).toBeGreaterThanOrEqual(40);
  });

  it("loads a valid Wiki catalogue with Onboarding first, bounded depth/width, and real cited file paths", () => {
    const catalogue = readWikiCatalogue();
    expect(catalogue.title.length).toBeGreaterThan(0);
    expect(catalogue.items.length).toBeGreaterThan(0);
    expect(catalogue.items[0]?.title).toBe("Onboarding");

    let maxDepth = 0;
    const allCitedFiles: string[] = [];

    walkCatalogue(catalogue.items, 1, (node, depth) => {
      if (depth > maxDepth) maxDepth = depth;
      const children = node.children ?? [];
      expect(children.length, `node "${node.title}" exceeds 8 children`).toBeLessThanOrEqual(8);

      if (node.docSlug) {
        expect(DOC_PAGES.map((d) => d.slug)).toContain(node.docSlug);
      }

      for (const ref of extractCitedFiles(node)) {
        const cleanPath = ref.replace(/:\d+(?:-\d+)?$/, "");
        allCitedFiles.push(cleanPath);
        expect(
          existsSync(join(process.cwd(), cleanPath)),
          `cited file "${ref}" (resolved: "${cleanPath}") must exist in repo`,
        ).toBe(true);
      }
    });

    expect(maxDepth).toBeLessThanOrEqual(4);
    expect(allCitedFiles.length).toBeGreaterThan(0);
  });
});
