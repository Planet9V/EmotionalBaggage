"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Bot, Cpu, Megaphone, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export const AGENT_STRIP_COPY = {
  eyebrow: "Dual-fleet autonomous workbench",
  title: "Eight specialized agents that draft engineering specs indoors and ship teardowns outdoors.",
  lead: "Inside your project, build agents draft 0-ERC wiring, price breaks, and DFM checks as reviewable Drafts. Outbound launch agents prepare video scripts, lifecycle emails, and search teardowns gated by your approval.",
  fleets: [
    {
      key: "internal" as const,
      label: "Internal DIY Maker Fleet (4 Agents)",
      icon: "cpu" as const,
      items: [
        { name: "Concept-to-Envelope Architect", output: "Drafts Requirements, A-*/B-* parts & 0-ERC nets" },
        { name: "Parts & Supply-Chain Scout", output: "Checks distributor qty 1/25/100/1000 unit margins" },
        { name: "DFM, Print & Assembly Coach", output: "Audits wall clearance, .3mf plates & narration cues" },
        { name: "Compliance & Launch Agent", output: "Verifies FCC, UL 4200A, FAA & proof-backed listings" },
      ],
    },
    {
      key: "growth" as const,
      label: "Acquisition & Promotion Fleet (4 Agents)",
      icon: "megaphone" as const,
      items: [
        { name: "Showcase Video Clip Agent", output: "Turns Virtual Assembly cues into Shorts & Reels hooks" },
        { name: "Programmatic SEO Teardown Agent", output: "Publishes clean /builds/[slug] engineering pages" },
        { name: "Lifecycle Email Concierge", output: "Prepares onboarding, BOM & print milestone emails" },
        { name: "Funnel & Revenue Analyst", output: "Audits stage drop-off, seat counts & upgrade lift" },
      ],
    },
  ],
} as const;

/**
 * Showcases Shipwright's Internal DIY & External Acquisition Agent fleets on `/welcome`.
 */
export function AgentCapabilitiesStrip() {
  const [fleet, setFleet] = useState<"internal" | "growth">("internal");
  const current = AGENT_STRIP_COPY.fleets.find((f) => f.key === fleet) ?? AGENT_STRIP_COPY.fleets[0];

  return (
    <div className="mt-10 rounded-2xl border border-hairline bg-surface p-5 shadow-[var(--shadow-card)] sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-link">
            <Bot className="h-3.5 w-3.5" aria-hidden />
            {AGENT_STRIP_COPY.eyebrow}
          </p>
          <h3 className="mt-1 text-xl font-semibold tracking-tight text-primary">{AGENT_STRIP_COPY.title}</h3>
          <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-secondary">{AGENT_STRIP_COPY.lead}</p>
        </div>

        <Button asChild variant="outline" size="sm" className="shrink-0">
          <Link href="/builds/baggage-claims-pro-duo" data-track="cta:teardown">
            Read full Pro Duo teardown <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {AGENT_STRIP_COPY.fleets.map((f) => {
          const Icon = f.icon === "cpu" ? Cpu : Megaphone;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFleet(f.key)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
                f.key === fleet
                  ? "border-dutchOrange bg-dutchOrange/10 text-primary"
                  : "border-hairline bg-subtle text-secondary hover:text-primary"
              }`}
            >
              <Icon className="h-3.5 w-3.5 text-dutchOrange" aria-hidden />
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {current.items.map((agent) => (
          <div key={agent.name} className="rounded-xl border border-hairline bg-subtle p-4">
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-sm font-semibold text-primary">{agent.name}</h4>
              <ShieldCheck className="h-4 w-4 shrink-0 text-dutchOrange" aria-hidden />
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-secondary">{agent.output}</p>
            <p className="mt-2.5 text-[11px] font-medium text-link">Drafts require your approval</p>
          </div>
        ))}
      </div>
    </div>
  );
}
