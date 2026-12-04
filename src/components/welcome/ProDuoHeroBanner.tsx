"use client";

import { useState } from "react";
import { Check, Cpu, Radio, ShieldCheck, Sparkles, Volume2 } from "lucide-react";
import { PRO_DUO_HERO_COPY, type BanterTrigger } from "./proDuoHeroData";

export { PRO_DUO_HERO_COPY };

/**
 * Interactive dark-surface Pro Duo flagship showcase card embedded in the hero band.
 */
export function ProDuoHeroBanner() {
  const [activeId, setActiveId] = useState<BanterTrigger["id"]>("reunion");
  const active = PRO_DUO_HERO_COPY.triggers.find((t) => t.id === activeId) ?? PRO_DUO_HERO_COPY.triggers[0];

  return (
    <section
      aria-label="Baggage Claims Pro Duo live showcase"
      className="mx-auto mt-10 w-full max-w-6xl rounded-2xl border border-hairline bg-surface/90 p-5 shadow-[var(--shadow-card)] sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-dutchOrange">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {PRO_DUO_HERO_COPY.badge}
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-primary sm:text-xl">
            {PRO_DUO_HERO_COPY.headline}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-secondary">{PRO_DUO_HERO_COPY.sub}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PRO_DUO_HERO_COPY.proofChips.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center gap-1 rounded-full border border-hairline bg-subtle px-2.5 py-1 text-xs font-medium text-primary"
            >
              <Check className="h-3 w-3 text-dutchOrange" aria-hidden />
              {chip}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-12">
        <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
          <div className="overflow-hidden rounded-xl border border-hairline bg-subtle p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-primary">Unit A · Carry-On Pro</span>
              <span className="font-mono text-muted">96×50×30 mm</span>
            </div>
            <div className="mt-2 overflow-hidden rounded-lg border border-hairline bg-canvas">
              <img
                src="/landing/carryon_pro_hero.png"
                alt="Unit A Carry-On Pro handle pod three-dimensional render"
                className="h-36 w-full object-contain p-2"
              />
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-secondary">
              <Cpu className="h-3.5 w-3.5 shrink-0 text-dutchOrange" aria-hidden />
              XIAO ESP32-S3 · 3.2 W I2S · 3.7 Wh Li-Po
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-hairline bg-subtle p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-primary">Unit B · Baggage Tag Sidekick</span>
              <span className="font-mono text-muted">62×92×12.8 mm</span>
            </div>
            <div className="mt-2 overflow-hidden rounded-lg border border-hairline bg-canvas">
              <img
                src="/landing/BaggageClaims_Tag_RevD_A1_hero.webp"
                alt="Unit B Baggage Tag Sidekick Heritage Saddle enclosure render"
                className="h-36 w-full object-contain p-2"
              />
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-secondary">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-dutchOrange" aria-hidden />
              XIAO nRF52840 · UL 4200A dual CR2032
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-hairline bg-subtle p-4 lg:col-span-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Radio className="h-3.5 w-3.5 text-dutchOrange" aria-hidden />
                BLE 5.0 Duo Banter Preview
              </span>
              <div className="flex flex-wrap gap-1">
                {PRO_DUO_HERO_COPY.triggers.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveId(t.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      t.id === activeId
                        ? "bg-dutchOrange text-white"
                        : "border border-hairline bg-surface text-secondary hover:text-primary"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 space-y-2.5">
              <div className="rounded-lg border border-hairline bg-surface p-3 text-xs leading-relaxed text-primary">
                {active.unitALine}
              </div>
              <div className="rounded-lg border border-hairline bg-surface p-3 text-xs leading-relaxed text-secondary">
                {active.unitBLine}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-hairline pt-2.5 text-[11px] font-mono text-muted">
            <span className="inline-flex items-center gap-1">
              <Volume2 className="h-3.5 w-3.5 text-dutchOrange" aria-hidden />
              {active.telemetry}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
