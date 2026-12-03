"use client";

import React, { useMemo, useState } from "react";
import { Radio, ShieldCheck, Sparkles, Volume2, VolumeX, Layers } from "lucide-react";
import { StudioBadge } from "./StudioCard";
import { Button } from "@/components/ui/button";
import { StudioCard, StudioCardContent, StudioCardHeader, StudioCardTitle } from "./StudioCard";
import type { MicrobitProject } from "@/lib/hardware-studio/api";
import {
  DUO_TRAUMA_EVENTS,
  buildBleMfgPacketHex,
  computeBleRssiDbm,
  extractDuoTriggerRules,
  resolveDuoBanterTurns,
  type DuoProximityState,
} from "@/lib/hardware-studio/duoProximity";
import { cn } from "@/lib/utils";

interface PairedDuoStagePanelProps {
  project: MicrobitProject;
  allProjects: MicrobitProject[];
  onSwitchProject?: (projectId: string) => void;
  onExportEnvelope?: () => void;
  distanceMeters?: number;
  onDistanceChange?: (nextMeters: number) => void;
  traumaMask?: number;
  activeGagIdx?: number;
  onSelectTraumaEvent?: (idx: number, bit: number) => void;
  proximityState?: DuoProximityState;
  banterStep?: number;
  activeSpeaker?: "unit_a" | "unit_b" | null;
  audioMuted?: boolean;
  onToggleAudioMuted?: () => void;
  onFireBanter?: () => void;
}

/**
 * Interactive Paired Pro Duo BLE Proximity & Banter Simulator + Snapmaker U1 4-Toolhead Matrix.
 */
export function PairedDuoStagePanel({
  project,
  allProjects,
  onSwitchProject,
  onExportEnvelope,
  distanceMeters: controlledDist,
  onDistanceChange,
  traumaMask: controlledMask,
  activeGagIdx: controlledGagIdx,
  onSelectTraumaEvent,
  proximityState,
  banterStep: controlledBanterStep,
  activeSpeaker,
  audioMuted = false,
  onToggleAudioMuted,
  onFireBanter,
}: PairedDuoStagePanelProps): React.JSX.Element {
  const [localDist, setLocalDist] = useState<number>(4.5);
  const [localMask, setLocalMask] = useState<number>(0x02);
  const [localGagIdx, setLocalGagIdx] = useState<number>(1);
  const [localBanterStep, setLocalBanterStep] = useState<number>(0);

  const distanceMeters = controlledDist ?? localDist;
  const traumaMask = controlledMask ?? localMask;
  const activeGagIdx = controlledGagIdx ?? localGagIdx;
  const banterStep = controlledBanterStep ?? localBanterStep;

  const rules = useMemo(() => extractDuoTriggerRules(project), [project]);
  const simulatedRssi = proximityState?.rssiDbm ?? computeBleRssiDbm(distanceMeters);
  const phase =
    proximityState?.phase ??
    (simulatedRssi >= rules.triggerRssiDbm
      ? "TRIGGERED"
      : simulatedRssi <= rules.rearmRssiDbm
        ? "OUT_OF_RANGE"
        : "HYSTERESIS_HOLD");

  const hysteresisState = useMemo(() => {
    if (phase === "TRIGGERED" || simulatedRssi >= rules.triggerRssiDbm) {
      return {
        label: `BANTER TRIGGERED (>= ${rules.triggerRssiDbm} dBm)`,
        color: "border-emerald-500/40 bg-emerald-950/70 text-emerald-300",
      };
    }
    if (phase === "HYSTERESIS_HOLD" || simulatedRssi > rules.rearmRssiDbm) {
      return {
        label: `HYSTERESIS HOLD (${rules.rearmRssiDbm + 1} to ${rules.triggerRssiDbm - 1} dBm)`,
        color: "border-amber-500/40 bg-amber-950/70 text-amber-300",
      };
    }
    return {
      label: `OUT OF RANGE · RE-ARMED (<= ${rules.rearmRssiDbm} dBm)`,
      color: "border-slate-600/40 bg-slate-900 text-slate-300",
    };
  }, [phase, rules.rearmRssiDbm, rules.triggerRssiDbm, simulatedRssi]);

  const mfgHexPacket = useMemo(
    () => buildBleMfgPacketHex(traumaMask, phase, activeGagIdx, proximityState?.sequence ?? banterStep),
    [activeGagIdx, banterStep, phase, proximityState?.sequence, traumaMask]
  );

  const siblingProjects = useMemo(() => {
    const famId = project.product_family?.family_id;
    if (!famId) return allProjects.filter((p) => p.name.toLowerCase().includes("baggage")).slice(0, 3);
    return allProjects.filter((p) => p.product_family?.family_id === famId);
  }, [allProjects, project.product_family]);

  const turns = useMemo(() => resolveDuoBanterTurns(project, activeGagIdx), [activeGagIdx, project]);

  const handleSliderChange = (nextM: number) => {
    if (onDistanceChange) {
      onDistanceChange(nextM);
    } else {
      setLocalDist(nextM);
    }
  };

  return (
    <StudioCard className="border-cyan-500/30 bg-slate-950/90 text-slate-100">
      <StudioCardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-cyan-400" />
            <StudioCardTitle className="text-sm font-semibold text-white">
              Pro Duo Paired Stage · BLE Proximity &amp; Snapmaker U1
            </StudioCardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeSpeaker && (
              <StudioBadge
                variant="neutral"
                className={cn(
                  "font-mono text-[10px]",
                  activeSpeaker === "unit_a"
                    ? "border-cyan-400/50 bg-cyan-950/70 text-cyan-200"
                    : "border-orange-400/50 bg-orange-950/70 text-orange-200"
                )}
              >
                {activeSpeaker === "unit_a" ? "Unit A Speaking (Studio Voice)" : "Unit B Speaking (Robotic Tag)"}
              </StudioBadge>
            )}
            <StudioBadge variant="neutral" className={cn("font-mono text-[10px]", hysteresisState.color)}>
              {simulatedRssi} dBm · {hysteresisState.label}
            </StudioBadge>
            {onToggleAudioMuted && (
              <Button
                size="sm"
                variant="outline"
                onClick={onToggleAudioMuted}
                className="h-7 gap-1 text-[11px] cursor-pointer"
                title={audioMuted ? "Unmute Dual-Voice Banter" : "Mute Dual-Voice Banter"}
              >
                {audioMuted ? <VolumeX className="h-3.5 w-3.5 text-slate-400" /> : <Volume2 className="h-3.5 w-3.5 text-cyan-300" />}
                {audioMuted ? "Muted" : "Dual Voice"}
              </Button>
            )}
            {onExportEnvelope && (
              <Button size="sm" variant="outline" className="h-7 text-[11px] cursor-pointer" onClick={onExportEnvelope}>
                Export Envelope v2
              </Button>
            )}
          </div>
        </div>
      </StudioCardHeader>

      <StudioCardContent className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {/* Column 1: Unit A <-> Unit B Distance Slider & Sibling Switcher */}
        <div className="space-y-2.5 rounded-xl border border-white/10 bg-slate-900/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-medium text-slate-300">
            <span>Unit A ↔ Unit B Separation (Drag in 3D or Slide)</span>
            <span className="font-mono text-cyan-300">{distanceMeters.toFixed(1)} m</span>
          </div>
          <input
            aria-label="Unit A to Unit B distance meters"
            type="range"
            min={0.4}
            max={16.0}
            step={0.2}
            value={distanceMeters}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex flex-wrap gap-1 pt-1">
            {DUO_TRAUMA_EVENTS.map((tb, idx) => {
              const active = (traumaMask & tb.bit) !== 0;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => {
                    if (onSelectTraumaEvent) {
                      onSelectTraumaEvent(idx, tb.bit);
                    } else {
                      setLocalMask((m) => (m ^ tb.bit) || tb.bit);
                      setLocalGagIdx(idx);
                    }
                  }}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[10px] font-medium transition cursor-pointer",
                    active
                      ? "border-orange-400/60 bg-orange-500/20 text-orange-200"
                      : "border-white/10 bg-slate-950/60 text-slate-400 hover:text-white"
                  )}
                >
                  {tb.label}
                </button>
              );
            })}
          </div>
          <div className="rounded-lg border border-white/10 bg-black/50 p-2 font-mono text-[10px] text-emerald-300">
            <div className="text-[9px] uppercase text-slate-400">0xFF BLE Manufacturer Packet (10B)</div>
            {mfgHexPacket}
          </div>
          {siblingProjects.length > 0 && onSwitchProject && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {siblingProjects.map((sib) => {
                const rawName = sib.name.includes("Unit A") || sib.name.includes("Unit B")
                  ? sib.name.replace(/^.*?Unit\s+([AB])\s*[:—-]?\s*/i, "Unit $1: ")
                  : sib.product_family?.unit_label || sib.name;
                return (
                  <Button
                    key={sib.id}
                    size="sm"
                    variant={sib.id === project.id ? "default" : "outline"}
                    className="h-auto min-h-6 max-w-full whitespace-normal px-2 py-1 text-left text-[10px] leading-tight cursor-pointer"
                    onClick={() => onSwitchProject(sib.id)}
                  >
                    {rawName}
                  </Button>
                );
              })}
            </div>
          )}
        </div>

        {/* Column 2: Synchronized 3-Turn Banter Playback */}
        <div className="space-y-2 rounded-xl border border-white/10 bg-slate-900/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Volume2 className="h-3.5 w-3.5 shrink-0 text-orange-400" /> Synchronized Dialogue
            </span>
            <Button
              size="sm"
              className="h-7 shrink-0 gap-1 whitespace-nowrap bg-orange-500 px-2.5 text-[11px] text-black hover:bg-orange-400 cursor-pointer"
              onClick={() => {
                if (onFireBanter) {
                  onFireBanter();
                } else {
                  setLocalDist(1.8);
                  setLocalBanterStep((s) => (s + 1) % 3);
                }
              }}
            >
              <Sparkles className="h-3 w-3" /> Fire Carousel Reunion
            </Button>
          </div>
          <div className="space-y-1.5 text-[11px]">
            <div className={cn("rounded-lg border p-2", banterStep === 0 ? "border-cyan-400/60 bg-cyan-950/40 text-cyan-100" : "border-white/10 bg-black/40 text-slate-300")}>
              <span className="font-mono text-[9px] text-cyan-400">T1 · A_Lead: </span>
              {turns.lead}
            </div>
            <div className={cn("rounded-lg border p-2", banterStep === 1 ? "border-orange-400/60 bg-orange-950/40 text-orange-100" : "border-white/10 bg-black/40 text-slate-300")}>
              <span className="font-mono text-[9px] text-orange-400">T2 · B_Reply (Robotic): </span>
              {turns.reply}
            </div>
            <div className={cn("rounded-lg border p-2", banterStep === 2 ? "border-emerald-400/60 bg-emerald-950/40 text-emerald-100" : "border-white/10 bg-black/40 text-slate-300")}>
              <span className="font-mono text-[9px] text-emerald-400">T3 · A_Punchline: </span>
              {turns.punch}
            </div>
          </div>
        </div>

        {/* Column 3: Snapmaker U1 4-Toolhead + Commercial Economics */}
        <div className="space-y-2 rounded-xl border border-white/10 bg-slate-900/60 p-3">
          <div className="flex items-center justify-between text-xs font-semibold text-white">
            <span className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-emerald-400" /> Snapmaker U1 Single-Setting Recipe
            </span>
            <StudioBadge variant="sky" className="text-[9px]">4 Toolheads</StudioBadge>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
            <div className="rounded border border-white/10 bg-black/40 p-1.5">
              <div className="font-mono text-amber-300">T0 · Chassis</div>
              <div className="text-slate-300">PETG Peanut Brown (240°C)</div>
            </div>
            <div className="rounded border border-white/10 bg-black/40 p-1.5">
              <div className="font-mono text-amber-200">T1 · Inlay</div>
              <div className="text-slate-300">PETG Cream 0.4mm Stitch</div>
            </div>
            <div className="rounded border border-white/10 bg-black/40 p-1.5">
              <div className="font-mono text-cyan-300">T2 · Seal</div>
              <div className="text-slate-300">TPU 95A Gasket &amp; Bumpers</div>
            </div>
            <div className="rounded border border-white/10 bg-black/40 p-1.5">
              <div className="font-mono text-emerald-300">T3 · Support</div>
              <div className="text-slate-300">PVA Soluble (0mm Z-gap)</div>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1.5 text-[10px] text-emerald-200">
            <span className="flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" /> Pro Duo DTC Hero SKU
            </span>
            <span className="font-mono font-semibold">$64.99 Retail · $21.00 COGS (~68%)</span>
          </div>
        </div>
      </StudioCardContent>
    </StudioCard>
  );
}
