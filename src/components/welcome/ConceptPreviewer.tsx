"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2, Cpu, DollarSign, Layers, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BLUEPRINT_PRESETS, generateBlueprintPreview } from "./blueprintPreview";

export const PREVIEWER_COPY = {
  eyebrow: "Instant workspace preview",
  title: "Preview your 7-stage hardware blueprint in 60 seconds.",
  lead: "Select an example or type one sentence about what you want to build. See the parts profile, enclosure geometry, landed unit band, and compliance tracks Shipwright drafts before you commit to tooling.",
  placeholder: "Describe a connected gadget, sensor pod, or enclosure idea...",
  buttonLabel: "Preview outline",
  ctaLabel: "Unlock & build in Shipwright — $20/mo",
  disclaimer: "Concept Preview Estimate — open a paid Maker or Studio workspace to edit BOM rows, export .3mf files, and run live 0-ERC wiring.",
} as const;

/**
 * Interactive 60-second concept blueprint previewer leveraging the IKEA / endowment effect
 * while keeping full editing and export gated behind paid subscriptions.
 */
export function ConceptPreviewer() {
  const [selected, setSelected] = useState<string>("pro-duo");
  const [draftText, setDraftText] = useState("");
  const preview = generateBlueprintPreview(selected);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftText.trim()) setSelected(draftText.trim());
  };

  return (
    <div className="mt-10 rounded-2xl border border-hairline bg-surface p-5 shadow-[var(--shadow-card)] sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-link">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {PREVIEWER_COPY.eyebrow}
          </p>
          <h3 className="mt-1 text-xl font-semibold tracking-tight text-primary">{PREVIEWER_COPY.title}</h3>
          <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-secondary">{PREVIEWER_COPY.lead}</p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {BLUEPRINT_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => {
              setSelected(preset.key);
              setDraftText("");
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              selected === preset.key
                ? "border-dutchOrange bg-dutchOrange/10 text-primary"
                : "border-hairline bg-subtle text-secondary hover:text-primary"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Input
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          placeholder={PREVIEWER_COPY.placeholder}
          aria-label="Describe your hardware concept"
          className="flex-1"
        />
        <Button type="submit" variant="outline" className="shrink-0">
          {PREVIEWER_COPY.buttonLabel}
        </Button>
      </form>

      <div className="mt-5 rounded-xl border border-hairline bg-subtle p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-3">
          <div>
            <h4 className="text-base font-semibold text-primary">{preview.title}</h4>
            <p className="mt-0.5 text-sm text-secondary">{preview.subtitle}</p>
          </div>
          <Button asChild size="sm" className="shrink-0">
            <a href="#pricing" data-track="cta:previewer-pricing">
              {PREVIEWER_COPY.ctaLabel} <ArrowRight className="h-4 w-4" aria-hidden />
            </a>
          </Button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-hairline bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <Cpu className="h-3.5 w-3.5 text-dutchOrange" aria-hidden /> Controller & Core
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-primary">{preview.boardProfile}</p>
          </div>
          <div className="rounded-lg border border-hairline bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <Layers className="h-3.5 w-3.5 text-dutchOrange" aria-hidden /> Enclosure & Print
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-primary">{preview.enclosureSpec}</p>
          </div>
          <div className="rounded-lg border border-hairline bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <DollarSign className="h-3.5 w-3.5 text-dutchOrange" aria-hidden /> Unit Economics Band
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-primary">
              {preview.landedEstimate} · Target {preview.suggestedMsrp}
            </p>
          </div>
          <div className="rounded-lg border border-hairline bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-dutchOrange" aria-hidden /> Compliance Tracks
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-primary">{preview.complianceTracks.join(" · ")}</p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {preview.stages.map((s) => (
            <div key={s.stage} className="flex items-start gap-2 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dutchOrange" aria-hidden />
              <div>
                <p className="font-semibold text-primary">{s.stage}</p>
                <p className="text-secondary">{s.artifact}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="mt-3 text-xs text-muted">{PREVIEWER_COPY.disclaimer}</p>
      </div>
    </div>
  );
}
