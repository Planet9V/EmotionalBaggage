import Link from "next/link";
import { notFound } from "next/navigation";
import { DocBody } from "@/components/docs/DocBody";
import { Badge } from "@/components/ui/badge";
import { DOC_PAGES, findDoc, readDoc, type DocSlug } from "@/lib/docs";

export const dynamicParams = false;

/**
 * Generates static route params for every registered documentation page.
 *
 * @returns Array of `{ slug }` objects matching `DOC_PAGES`.
 */
export const generateStaticParams = () => DOC_PAGES.map((d) => ({ slug: d.slug }));

/**
 * Builds page metadata using the matching guide title.
 *
 * @param props.params - Route parameters promise resolving to `{ slug }`.
 * @returns Next.js metadata object containing the guide title.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: findDoc((await params).slug)?.title ?? "Documentation" };
}

/**
 * Static documentation reader page for `/docs/[slug]`.
 *
 * Preserves pill navigation across all guides and adds a category badge,
 * `All guides` return link, and previous/next guide footer navigation.
 *
 * @param props.params - Route parameters promise resolving to `{ slug }`.
 */
export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = findDoc(slug);
  if (!doc) notFound();

  const currentIndex = DOC_PAGES.findIndex((d) => d.slug === doc.slug);
  const prevDoc = currentIndex > 0 ? DOC_PAGES[currentIndex - 1] : null;
  const nextDoc = currentIndex >= 0 && currentIndex < DOC_PAGES.length - 1 ? DOC_PAGES[currentIndex + 1] : null;

  return (
    <div className="px-8 py-8">
      <nav aria-label="Guides" className="mb-6 flex flex-wrap gap-2 text-sm">
        <Link
          href="/docs"
          className="rounded-full border border-hairline px-3 py-1 text-secondary transition-colors hover:border-dutchOrange/40 hover:text-primary"
        >
          All guides
        </Link>
        {DOC_PAGES.map((d) => (
          <Link
            key={d.slug}
            href={`/docs/${d.slug}`}
            aria-current={d.slug === doc.slug ? "page" : undefined}
            className={
              d.slug === doc.slug
                ? "rounded-full border border-link bg-dutchOrange/10 px-3 py-1 font-medium text-link"
                : "rounded-full border border-hairline px-3 py-1 text-secondary transition-colors hover:border-dutchOrange/40 hover:text-primary"
            }
          >
            {d.title}
          </Link>
        ))}
      </nav>

      <div className="mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant="outline" className="border-dutchOrange/40 bg-dutchOrange/10 text-link">
            {doc.category}
          </Badge>
          <span className="font-mono text-xs text-muted">For: {doc.audience}</span>
        </div>
        <Link
          href="/docs"
          className="text-xs font-medium text-link underline-offset-4 hover:underline"
        >
          ← All guides
        </Link>
      </div>

      <DocBody markdown={readDoc(doc.slug as DocSlug)} />

      <nav
        aria-label="Guide pagination"
        className="mt-12 grid max-w-3xl gap-4 border-t border-hairline pt-6 sm:grid-cols-2"
      >
        <div>
          {prevDoc && (
            <Link
              href={`/docs/${prevDoc.slug}`}
              className="block h-full rounded-xl border border-hairline bg-surface p-4 transition-colors hover:border-dutchOrange/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange"
            >
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
                ← Previous · {prevDoc.category}
              </p>
              <p className="mt-1 text-sm font-semibold text-primary">{prevDoc.title}</p>
            </Link>
          )}
        </div>
        <div>
          {nextDoc && (
            <Link
              href={`/docs/${nextDoc.slug}`}
              className="block h-full rounded-xl border border-hairline bg-surface p-4 text-right transition-colors hover:border-dutchOrange/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange"
            >
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">
                {nextDoc.category} · Next →
              </p>
              <p className="mt-1 text-sm font-semibold text-primary">{nextDoc.title}</p>
            </Link>
          )}
        </div>
      </nav>
    </div>
  );
}
