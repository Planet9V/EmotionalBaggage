"use client";

// The proof, as one showcase: the worked example in two groups, Make it (the engineering stage, six live views)
// and Sell it (the market stage, seven views), behind one switch. Each group is the stage it always was, with its
// own tabs; only one is on the page at a time, so the engineering views still load lazily as the stage nears the
// window and nothing of the market stage is drawn until it is asked for. Without script the switch cannot change:
// Make it is open, with its own no-script stills, and the Sell it views are set out under it.
import { useState } from "react";
import { PRO_DUO_WELCOME_SUMMARY, type ProDuoWelcomeSummary } from "@/lib/story/proDuoContent";
import type { Item } from "@/lib/types";
import type { MarketData } from "./storyData";
import type { Product } from "./product/model";
import type { Printed } from "./product/printed";
import { Engineering } from "./Engineering";
import { Market, MarketNoScript } from "./Market";
import { ENGINEERING, MARKET, PROOF } from "./content";

type Group = keyof typeof PROOF.groups;
const GROUPS = Object.keys(PROOF.groups) as Group[];
/** the page's text column, and the wider one the stage runs in */
const TEXT = "mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8";
const WIDE = "mx-auto w-full max-w-[90rem] px-2 sm:px-6 lg:px-8";

export function Showcase({
  parts,
  wires,
  market,
  product,
  printed,
  proDuo = PRO_DUO_WELCOME_SUMMARY,
}: {
  parts: Item[];
  wires: Item[];
  market: MarketData;
  product: Product;
  printed: Printed | null;
  proDuo?: ProDuoWelcomeSummary;
}) {
  const [group, setGroup] = useState<Group>("make");
  return (
    <div>
      <div className={`${TEXT} mb-6`}>
        <div className="rounded-xl border border-hairline bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-dutchOrange-600 dark:text-dutchOrange-300">
                Synchronized Two-Unit Showcase
              </p>
              <h3 className="text-base font-semibold text-primary sm:text-lg">{proDuo.name}</h3>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[12px] text-secondary">
              <span className="rounded-md border border-hairline bg-subtle px-2.5 py-1">{proDuo.bomCount} BOM parts</span>
              <span className="rounded-md border border-hairline bg-subtle px-2.5 py-1">{proDuo.wireCount} wires · {proDuo.ercErrors} ERC errors</span>
              <span className="rounded-md border border-hairline bg-subtle px-2.5 py-1">{proDuo.collisions} CAD collisions</span>
            </div>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <article className="flex flex-col gap-3 rounded-lg border border-hairline bg-subtle p-3.5 sm:flex-row sm:items-center">
              <div className="grid shrink-0 grid-cols-2 gap-1.5 sm:w-44">
                <img
                  src={proDuo.unitA.render}
                  alt={proDuo.unitA.label}
                  className="h-24 w-full rounded-md border border-hairline object-cover"
                />
                <img
                  src={proDuo.unitA.undersideRender}
                  alt={`${proDuo.unitA.label} handle saddle`}
                  className="h-24 w-full rounded-md border border-hairline object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-primary">{proDuo.unitA.label}</p>
                <p className="font-mono text-[12px] text-secondary">{proDuo.unitA.dimsMm}</p>
                <p className="text-[13px] leading-snug text-secondary">{proDuo.unitA.mcu}</p>
                <p className="text-[12px] leading-snug text-muted">{proDuo.unitA.audioPower}</p>
              </div>
            </article>
            <article className="flex flex-col gap-3 rounded-lg border border-hairline bg-subtle p-3.5 sm:flex-row sm:items-center">
              <img
                src={proDuo.unitB.render}
                alt={proDuo.unitB.label}
                className="h-24 w-24 shrink-0 rounded-md border border-hairline object-cover"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-primary">{proDuo.unitB.label}</p>
                <p className="font-mono text-[12px] text-secondary">{proDuo.unitB.dimsMm}</p>
                <p className="text-[13px] leading-snug text-secondary">{proDuo.unitB.mcu}</p>
                <p className="text-[12px] leading-snug text-muted">{proDuo.unitB.audioPower}</p>
              </div>
            </article>
          </div>
        </div>
      </div>

      <div className={`${TEXT} flex flex-wrap items-center gap-x-5 gap-y-3`}>
        <div role="group" aria-label={PROOF.switch} className="inline-flex rounded-lg border border-hairline bg-surface p-1 shadow-[var(--shadow-card)]">
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={group === g}
              data-track={`cta:proof-${g}`}
              onClick={() => setGroup(g)}
              className={`h-10 rounded-md px-5 text-[15px] font-semibold transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none ${group === g ? "bg-action text-white" : "text-secondary hover:text-primary"}`}
            >
              {PROOF.groups[g].label}
            </button>
          ))}
        </div>
        <p className="min-w-0 text-base leading-relaxed text-secondary" aria-live="polite">{PROOF.groups[group].sub}</p>
      </div>

      <div className={`${WIDE} mt-5`}>
        {group === "make" ? <Engineering parts={parts} wires={wires} product={product} printed={printed} /> : <Market data={market} />}
      </div>
      <div className={TEXT}>
        <p className="mt-4 max-w-[80ch] text-[13px] leading-relaxed text-muted">{group === "make" ? `${PROOF.enclosureNote} ${ENGINEERING.note}` : MARKET.note}</p>
      </div>

      <noscript>
        <div className={WIDE}>
          <p className="mt-6 px-2 text-[13px] text-secondary sm:px-0">{PROOF.noscript}</p>
          <div className="mt-3">
            <MarketNoScript data={market} />
          </div>
        </div>
      </noscript>
    </div>
  );
}
