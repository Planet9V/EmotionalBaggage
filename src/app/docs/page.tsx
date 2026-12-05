import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import {
  DOC_CATEGORIES,
  DOC_PAGES,
  extractCitedFiles,
  findDoc,
  readWikiCatalogue,
  type DocCategory,
  type WikiCatalogue,
  type WikiCatalogueNode,
} from "@/lib/docs";

export const metadata = { title: "Documentation" };

/**
 * Renders a single hierarchical node inside the Wiki Architecture Map.
 *
 * @param props.node - Catalogue node to display.
 * @param props.depth - Zero-based nesting depth (0..3).
 */
function CatalogueNodeCard({ node, depth }: { node: WikiCatalogueNode; depth: number }) {
  const linkedDoc = node.docSlug ? findDoc(node.docSlug) : undefined;
  const citedFiles = extractCitedFiles(node);
  const children = Array.isArray(node.children) ? node.children : [];

  return (
    <div
      className={
        depth === 0
          ? "rounded-xl border border-hairline bg-surface p-5 shadow-card"
          : "border-l border-hairline pl-4 pt-3"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={depth === 0 ? "text-base font-semibold text-primary" : "text-sm font-semibold text-primary"}>
            {node.title}
          </h3>
          {node.name && (
            <span className="rounded-sm bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-muted">
              {node.name}
            </span>
          )}
        </div>
        {linkedDoc && (
          <Link
            href={`/docs/${linkedDoc.slug}`}
            className="inline-flex items-center rounded-full border border-dutchOrange/40 bg-dutchOrange/10 px-2.5 py-0.5 text-xs font-medium text-link transition-colors hover:border-dutchOrange focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange"
          >
            Open {linkedDoc.title} →
          </Link>
        )}
      </div>

      {node.prompt && (
        <p className="mt-2 text-xs leading-relaxed text-secondary">{node.prompt}</p>
      )}

      {citedFiles.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {citedFiles.map((fileRef) => (
            <code
              key={fileRef}
              className="rounded-sm border border-hairline bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-secondary"
            >
              {fileRef}
            </code>
          ))}
        </div>
      )}

      {children.length > 0 && (
        <div className="mt-3 space-y-2">
          {children.map((child, idx) => (
            <CatalogueNodeCard
              key={`${child.name ?? child.title}-${idx}`}
              node={child}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Renders a category section of documentation cards on `/docs`.
 *
 * Onboarding is styled prominently at the top of the index.
 *
 * @param props.category - Documentation category label.
 * @param props.prominent - Whether to highlight the section as the primary starting path.
 */
function CategorySection({ category, prominent }: { category: DocCategory; prominent: boolean }) {
  const pages = DOC_PAGES.filter((d) => d.category === category);
  if (pages.length === 0) return null;

  return (
    <section
      aria-labelledby={`cat-${category}`}
      className={
        prominent
          ? "rounded-2xl border border-dutchOrange/30 bg-subtle p-6"
          : "space-y-4"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 id={`cat-${category}`} className="text-lg font-semibold tracking-tight text-primary">
            {category}
          </h2>
          {prominent && (
            <Badge variant="outline" className="border-dutchOrange/40 bg-dutchOrange/10 text-link">
              Start here
            </Badge>
          )}
        </div>
        <span className="font-mono text-xs text-muted">
          {pages.length} {pages.length === 1 ? "guide" : "guides"}
        </span>
      </div>

      <ul className={prominent ? "mt-4 grid gap-4 sm:grid-cols-3" : "grid gap-4 sm:grid-cols-2"}>
        {pages.map((d) => (
          <li key={d.slug}>
            <Link
              href={`/docs/${d.slug}`}
              className="block h-full rounded-xl border border-hairline bg-surface p-6 shadow-card transition-colors hover:border-dutchOrange/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange"
            >
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
                For: {d.audience}
              </p>
              <p className="mt-2 text-lg font-semibold text-primary">{d.title}</p>
              <p className="mt-1 text-sm text-secondary">{d.blurb}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * `/docs` Wiki Index page displaying categorized guides (Onboarding first) and
 * the hierarchical Wiki Architecture Map driven by `docs/wiki/catalogue.json`.
 */
export default function DocsIndex() {
  const catalogue: WikiCatalogue = readWikiCatalogue();

  return (
    <>
      <PageHeader
        eyebrow="Workbench"
        title="Guides"
        blurb="Each guide describes the workbench as it is today and says plainly what is not built yet."
        nextStep={false}
      />

      <div className="mx-auto max-w-5xl space-y-10 px-8 py-8">
        <div className="space-y-8">
          {DOC_CATEGORIES.map((category) => (
            <CategorySection
              key={category}
              category={category}
              prominent={category === "Onboarding"}
            />
          ))}
        </div>

        <section
          id="wiki-architecture-map"
          aria-labelledby="wiki-architecture-heading"
          className="border-t border-hairline pt-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-link">
                Knowledge Graph
              </p>
              <h2
                id="wiki-architecture-heading"
                className="mt-1 text-xl font-semibold tracking-tight text-primary"
              >
                Wiki Architecture Map
              </h2>
              {catalogue.description && (
                <p className="mt-1 max-w-3xl text-sm text-secondary">{catalogue.description}</p>
              )}
            </div>
            {catalogue.generatedFor && (
              <Badge variant="outline" className="font-mono text-[11px] text-muted">
                {catalogue.generatedFor}
              </Badge>
            )}
          </div>

          {catalogue.items.length > 0 ? (
            <div className="mt-6 space-y-4">
              {catalogue.items.map((item, idx) => (
                <CatalogueNodeCard
                  key={`${item.name ?? item.title}-${idx}`}
                  node={item}
                  depth={0}
                />
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-xl border border-hairline bg-subtle p-4 text-sm text-muted">
              No Wiki catalogue entries found in <code className="font-mono">docs/wiki/catalogue.json</code>.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
