import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Cpu, DollarSign, ShieldCheck } from "lucide-react";
import { BrandLink, Wordmark } from "@/components/brand/ShipwrightMark";
import { Button } from "@/components/ui/button";
import { FOOTER } from "@/components/welcome/content";
import { TeardownTracker } from "@/components/welcome/TeardownTracker";
import { Tracker, TrackSection } from "@/components/welcome/early/track";
import {
  PRO_DUO_COMPLIANCE,
  PRO_DUO_CHANNELS,
  PRO_DUO_ECONOMICS,
  PRO_DUO_REQUIREMENTS,
  PRO_DUO_TESTS,
  PRO_DUO_WELCOME_SUMMARY,
} from "@/lib/story/proDuoContent";
import { PRO_DUO_HERO_COPY } from "@/components/welcome/proDuoHeroData";
import { publicPageMetadata } from "@/components/welcome/meta";

const SUPPORTED_SLUG = "baggage-claims-pro-duo";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (slug !== SUPPORTED_SLUG) {
    return { title: "Build Not Found · Shipwright" };
  }
  return publicPageMetadata({
    title: "Baggage Claims Pro Duo Hardware Teardown · Shipwright",
    description:
      "Complete two-unit hardware engineering teardown: Unit A Carry-On Pro (ESP32-S3) + Unit B Baggage Tag Sidekick (nRF52840), 14 BOM parts, 0 ERC errors, UL 4200A & FCC compliance, and $19.38 -> $69 unit economics.",
    path: `/builds/${SUPPORTED_SLUG}`,
  });
}

/**
 * Public programmatic teardown page showcasing the full Concept-to-Realization outputs
 * for Baggage Claims Pro Duo without exposing any user-private data.
 */
export default async function BuildTeardownPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (slug !== SUPPORTED_SLUG) notFound();

  return (
    <div className="min-h-[100dvh] bg-canvas text-primary">
      <Tracker />
      <TeardownTracker slug={slug} />
      <header className="dark sticky top-0 z-40 border-b border-hairline bg-canvas text-primary">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <BrandLink href="/welcome" size={24} textClassName="text-base" />
          <div className="flex items-center gap-3">
            <Link href="/welcome" data-track="cta:teardown-back" className="inline-flex items-center gap-1.5 text-sm text-secondary hover:text-primary">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to showcase
            </Link>
            <Button asChild size="sm">
              <Link href="/welcome#pricing" data-track="cta:teardown-subscribe">
                Subscribe to build <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <TrackSection id="teardown-hero">
          <div className="border-b border-hairline pb-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-dutchOrange">
            Verified Shipwright Hardware Teardown
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-primary sm:text-4xl">
            {PRO_DUO_WELCOME_SUMMARY.name}
          </h1>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-secondary">
            {PRO_DUO_WELCOME_SUMMARY.tagline} Generated from one connected Envelope v2 project spanning requirements,
            schematics, multi-material Snapmaker U1 enclosures, distributor BOM pricing, safety compliance, and launch assets.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {PRO_DUO_HERO_COPY.proofChips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-medium text-primary"
              >
                <Check className="h-3.5 w-3.5 text-dutchOrange" aria-hidden />
                {chip}
              </span>
            ))}
          </div>
          </div>
        </TrackSection>

        {/* Unit A & Unit B Architecture */}
        <TrackSection id="teardown-units">
          <section aria-labelledby="units-heading" className="py-8 border-b border-hairline">
          <h2 id="units-heading" className="text-xl font-semibold tracking-tight text-primary">
            Dual-Unit Architecture & Enclosure Specs
          </h2>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <article className="rounded-2xl border border-hairline bg-surface p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-primary">{PRO_DUO_WELCOME_SUMMARY.unitA.label}</h3>
                <span className="font-mono text-xs text-muted">{PRO_DUO_WELCOME_SUMMARY.unitA.dimsMm}</span>
              </div>
              <img
                src={PRO_DUO_WELCOME_SUMMARY.unitA.render}
                alt="Unit A Carry-On Pro handle pod render"
                className="my-4 h-48 w-full rounded-xl border border-hairline bg-canvas object-contain p-3"
              />
              <p className="flex items-center gap-2 text-xs font-medium text-link">
                <Cpu className="h-3.5 w-3.5" aria-hidden /> {PRO_DUO_WELCOME_SUMMARY.unitA.mcu}
              </p>
              <p className="mt-2 text-sm text-secondary">{PRO_DUO_WELCOME_SUMMARY.unitA.audioPower}</p>
            </article>

            <article className="rounded-2xl border border-hairline bg-surface p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-primary">{PRO_DUO_WELCOME_SUMMARY.unitB.label}</h3>
                <span className="font-mono text-xs text-muted">{PRO_DUO_WELCOME_SUMMARY.unitB.dimsMm}</span>
              </div>
              <img
                src={PRO_DUO_WELCOME_SUMMARY.unitB.render}
                alt="Unit B Baggage Tag Sidekick enclosure render"
                className="my-4 h-48 w-full rounded-xl border border-hairline bg-canvas object-contain p-3"
              />
              <p className="flex items-center gap-2 text-xs font-medium text-link">
                <Cpu className="h-3.5 w-3.5" aria-hidden /> {PRO_DUO_WELCOME_SUMMARY.unitB.mcu}
              </p>
              <p className="mt-2 text-sm text-secondary">{PRO_DUO_WELCOME_SUMMARY.unitB.audioPower}</p>
            </article>
            </div>
          </section>
        </TrackSection>

        {/* Traceability & Acceptance Verification */}
        <TrackSection id="teardown-traceability">
          <section aria-labelledby="trace-heading" className="py-8 border-b border-hairline">
          <h2 id="trace-heading" className="text-xl font-semibold tracking-tight text-primary">
            Requirements & Verification Matrix ({PRO_DUO_REQUIREMENTS.length} / {PRO_DUO_TESTS.length} Linked)
          </h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {PRO_DUO_REQUIREMENTS.map((req) => (
              <div key={req.title} className="rounded-xl border border-hairline bg-surface p-4">
                <p className="text-sm font-semibold text-primary">{req.title}</p>
                <p className="mt-1 text-xs text-secondary">{req.body}</p>
              </div>
            ))}
            </div>
          </section>
        </TrackSection>

        {/* Compliance & Unit Economics */}
        <TrackSection id="teardown-economics">
          <section aria-labelledby="econ-heading" className="py-8">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-hairline bg-surface p-5">
              <h2 id="econ-heading" className="flex items-center gap-2 text-lg font-semibold text-primary">
                <ShieldCheck className="h-5 w-5 text-dutchOrange" aria-hidden /> Regulatory Compliance Tracks
              </h2>
              <ul className="mt-4 space-y-3">
                {PRO_DUO_COMPLIANCE.map((c) => (
                  <li key={c.title} className="border-t border-hairline pt-3 first:border-0 first:pt-0">
                    <p className="text-sm font-semibold text-primary">{c.title}</p>
                    <p className="mt-0.5 text-xs text-secondary">{c.body}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-hairline bg-surface p-5">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-primary">
                <DollarSign className="h-5 w-5 text-dutchOrange" aria-hidden /> Unit Economics & Launch Channels
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm">
                {PRO_DUO_ECONOMICS.map((e) => (
                  <li key={e.title} className="flex items-center justify-between gap-2 border-b border-hairline pb-2 text-xs">
                    <span className="font-medium text-primary">{e.title}</span>
                    <span className="font-mono text-secondary">${String(e.data.amount ?? "—")}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap gap-2">
                {PRO_DUO_CHANNELS.map((ch) => (
                  <span key={ch.title} className="rounded-md border border-hairline bg-subtle px-2.5 py-1 text-xs text-primary">
                    {ch.title} (${String(ch.data.price)})
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dutchOrange/40 bg-subtle p-6">
            <div>
              <h3 className="text-lg font-semibold text-primary">Build a product with this same rigor</h3>
              <p className="mt-1 text-sm text-secondary">
                Subscribe to Shipwright ($20/mo Maker or $40/mo Studio) to clone Pro Duo or launch your own concept from schematic to launch.
              </p>
            </div>
            <Button asChild size="lg">
              <Link href="/welcome#pricing" data-track="cta:teardown-plan">
                Choose your plan <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
          </section>
        </TrackSection>
      </main>

      <footer className="dark border-t border-hairline bg-canvas text-primary">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-8 text-[15px] text-muted sm:px-6 lg:px-8">
          <p className="text-secondary"><Wordmark size={20} textClassName="text-[15px] font-medium" /></p>
          <p className="max-w-[60ch]">{FOOTER.privacy}</p>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link href="/legal/terms" data-track="cta:footer-terms" className="text-secondary hover:text-primary">Terms</Link>
            <Link href="/legal/privacy" data-track="cta:footer-privacy" className="text-secondary hover:text-primary">Privacy</Link>
            <Link href="/legal/refunds" data-track="cta:footer-refunds" className="text-secondary hover:text-primary">Refunds</Link>
            <Link href="/sign-in" data-track="cta:footer-signin" className="text-secondary hover:text-primary">Sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
