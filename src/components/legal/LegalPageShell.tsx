import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { BrandLink, Wordmark } from "@/components/brand/ShipwrightMark";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/welcome/ThemeToggle";
import { listLegalPolicies, type LegalPolicy } from "@/lib/legal/policies";

/**
 * Props for {@link LegalPageShell}.
 */
export interface LegalPageShellProps {
  /** Active Shipwright legal policy document rendered on the page. */
  policy: LegalPolicy;
}

/**
 * Shared layout shell for Shipwright's public legal pages (`/legal/terms`,
 * `/legal/privacy`, and `/legal/refunds`).
 *
 * Provides the sticky brand header, policy navigation tabs, structured policy
 * sections, return links to `/welcome` and `/welcome#pricing`, and the legal footer.
 *
 * @param props - Component props containing the active `LegalPolicy`.
 * @returns The full accessible legal page layout.
 */
export function LegalPageShell({ policy }: LegalPageShellProps) {
  const policies = listLegalPolicies();

  return (
    <div className="flex min-h-[100dvh] flex-col bg-canvas text-primary">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:text-primary focus:ring-2 focus:ring-focus"
      >
        Skip to the content
      </a>

      <header className="dark sticky top-0 z-40 border-b border-hairline bg-canvas text-primary">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <BrandLink href="/welcome" size={26} textClassName="text-base" />
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <ThemeToggle compact />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/welcome">Welcome</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/welcome#pricing">Pricing</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/sign-in">Sign in</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link href="/welcome">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to welcome
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/welcome#pricing">
              View plans &amp; pricing
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <nav aria-label="Legal policies" className="mt-6 flex flex-wrap gap-2 border-b border-hairline pb-4">
          {policies.map((item) => {
            const active = item.slug === policy.slug;
            return (
              <Button key={item.slug} asChild variant={active ? "primary" : "outline"} size="sm">
                <Link href={item.path} aria-current={active ? "page" : undefined}>
                  {item.navLabel}
                </Link>
              </Button>
            );
          })}
        </nav>

        <article className="mt-8 space-y-8">
          <header className="space-y-3 border-b border-hairline pb-6">
            <p className="text-xs font-medium uppercase tracking-wider text-link">
              Effective {policy.effectiveDate}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-primary sm:text-4xl">
              {policy.title}
            </h1>
            <p className="max-w-[65ch] text-base leading-relaxed text-secondary">
              {policy.summary}
            </p>
          </header>

          <div className="space-y-6">
            {policy.sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                aria-labelledby={`${section.id}-heading`}
                className="rounded-xl border border-hairline bg-surface p-6 shadow-xs"
              >
                <h2 id={`${section.id}-heading`} className="text-lg font-semibold tracking-tight text-primary">
                  {section.heading}
                </h2>
                <div className="mt-3 space-y-3">
                  {section.paragraphs.map((paragraph, idx) => (
                    <p key={idx} className="text-sm leading-relaxed text-secondary sm:text-[15px]">
                      {paragraph}
                    </p>
                  ))}
                  {section.bullets && section.bullets.length > 0 ? (
                    <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-secondary sm:text-[15px]">
                      {section.bullets.map((bullet, idx) => (
                        <li key={idx}>{bullet}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>
            ))}
          </div>
        </article>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hairline bg-subtle p-6">
          <div>
            <p className="text-sm font-semibold text-primary">Ready to review Maker ($20/mo) and Studio ($40/mo)?</p>
            <p className="mt-1 text-sm text-secondary">
              Compare monthly and annual plans or return to the Shipwright overview.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/welcome">Back to welcome</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/welcome#pricing">
                See pricing
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </main>

      <footer className="dark border-t border-hairline bg-canvas text-primary">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-8 text-sm text-muted sm:px-6 lg:px-8">
          <Wordmark size={20} textClassName="text-[15px] font-medium text-secondary" />
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {policies.map((item) => (
              <Link key={item.slug} href={item.path} className="text-secondary hover:text-primary">
                {item.navLabel}
              </Link>
            ))}
            <Link href="/welcome" className="text-secondary hover:text-primary">
              Welcome
            </Link>
            <Link href="/welcome#pricing" className="text-secondary hover:text-primary">
              Pricing
            </Link>
            <Link href="/sign-in" className="text-secondary hover:text-primary">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
