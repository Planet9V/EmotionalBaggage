import { Check, Layers, Shield } from "lucide-react";

export const TOOL_STACK_ANCHOR_COPY = {
  eyebrow: "First-principles consolidation",
  title: "Seven fragmented hardware tools vs. one connected workspace.",
  lead: "Shipping real electronics normally forces builders to stitch together disconnected CAD, EDA, spreadsheets, compliance checklists, and listing templates by hand.",
  disconnectedTitle: "Usual 7-tool hardware stack",
  disconnectedItems: [
    "EDA schematics decoupled from your distributor BOM",
    "Parametric enclosure edits not checked against board fit",
    "Manual microcontroller pins & firmware sketches per unit",
    "Slicer build plates re-exported manually every revision",
    "Spreadsheet unit costs drifting from actual price breaks",
    "Safety compliance tracks (FCC, UL, IATA) discovered late",
    "Marketplace copy lacking verified engineering proof links",
  ],
  shipwrightTitle: "Shipwright Envelope v2 workspace ($20/mo Maker)",
  shipwrightItems: [
    "Single Envelope v2 syncing parts, 26 nets & CAD solids",
    "Automated 0-ERC validation & paired multi-unit inspection",
    "Snapmaker U1 multi-material .3mf & Virtual Assembly cues",
    "Live quantity price breaks flowing directly into margins",
    "Traceability linking requirements, A-*/B-* parts & tests",
    "Built-in FCC, FAA, UL 4200A & CE checklists from day one",
    "Proof-linked Amazon & Kickstarter assets ready for launch",
  ],
  guaranteeTitle: "Straightforward terms & instant portability",
  guaranteeBody: "14-day full refund guarantee, 1-click cancellation through Stripe Billing Portal, and full export of your STL, 3MF, JSON, and BOM files anytime.",
} as const;

/**
 * Anchors subscription value right above Pricing by contrasting the 7-tool DIY fragmentation
 * against Shipwright's consolidated Envelope v2 workflow plus explicit risk-reversal terms.
 */
export function ToolStackAnchor() {
  return (
    <div className="mt-8 space-y-5">
      <div className="rounded-2xl border border-hairline bg-subtle p-5 sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-wider text-link">{TOOL_STACK_ANCHOR_COPY.eyebrow}</p>
        <h3 className="mt-1 text-xl font-semibold tracking-tight text-primary">{TOOL_STACK_ANCHOR_COPY.title}</h3>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-secondary">{TOOL_STACK_ANCHOR_COPY.lead}</p>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-dashed border-hairline bg-surface p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-muted">
              <Layers className="h-4 w-4" aria-hidden />
              {TOOL_STACK_ANCHOR_COPY.disconnectedTitle}
            </div>
            <ul className="mt-3 space-y-2 text-sm text-secondary">
              {TOOL_STACK_ANCHOR_COPY.disconnectedItems.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-muted" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-dutchOrange/40 bg-surface p-5 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Check className="h-4 w-4 text-dutchOrange" aria-hidden />
              {TOOL_STACK_ANCHOR_COPY.shipwrightTitle}
            </div>
            <ul className="mt-3 space-y-2 text-sm text-primary">
              {TOOL_STACK_ANCHOR_COPY.shipwrightItems.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-dutchOrange" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-hairline bg-surface px-5 py-4 text-sm">
        <Shield className="h-5 w-5 shrink-0 text-dutchOrange" aria-hidden />
        <div>
          <span className="font-semibold text-primary">{TOOL_STACK_ANCHOR_COPY.guaranteeTitle}: </span>
          <span className="text-secondary">{TOOL_STACK_ANCHOR_COPY.guaranteeBody}</span>
        </div>
      </div>
    </div>
  );
}
