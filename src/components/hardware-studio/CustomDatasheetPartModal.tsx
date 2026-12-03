"use client";

import React, { useState } from "react";
import { Cpu, FileText, Loader2, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MicrobitAccessorySpec } from "@/lib/hardware-studio/api";
import {
  StudioBadge,
  StudioCard,
  StudioCardContent,
  StudioCardHeader,
  StudioCardTitle,
} from "./StudioCard";

interface CustomDatasheetPartModalProps {
  open: boolean;
  onClose: () => void;
  customParts: MicrobitAccessorySpec[];
  onExtractDatasheet: (payload: { filename: string; raw_text: string }) => Promise<void>;
  onCreateCustomPart: (payload: {
    name: string;
    category: string;
    dimensions_mm: [number, number, number];
    voltage_v: number;
    current_ma: number;
    unit_cost_usd: number;
    protocol: string;
    color_hex: string;
  }) => Promise<void>;
  onDeleteCustomPart: (partId: string) => Promise<void>;
}

/**
 * Dedicated modal for creating custom hardware parts via AI datasheet extraction or exact mm specs.
 */
export function CustomDatasheetPartModal({
  open,
  onClose,
  customParts,
  onExtractDatasheet,
  onCreateCustomPart,
  onDeleteCustomPart,
}: CustomDatasheetPartModalProps): React.JSX.Element | null {
  const [mode, setMode] = useState<"datasheet" | "manual">("datasheet");
  const [dsFilename, setDsFilename] = useState("bme680_datasheet.txt");
  const [dsText, setDsText] = useState("");
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState("Custom Sensor");
  const [category, setCategory] = useState("sensor");
  const [widthMm, setWidthMm] = useState(28);
  const [lengthMm, setLengthMm] = useState(20);
  const [heightMm, setHeightMm] = useState(10);
  const [voltageV, setVoltageV] = useState(3.3);
  const [currentMa, setCurrentMa] = useState(25);
  const [unitCostUsd, setUnitCostUsd] = useState(5.5);
  const [protocol, setProtocol] = useState("I2C");
  const [colorHex, setColorHex] = useState("#14b8a6");

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-datasheet-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <StudioCard className="w-full max-w-2xl border-sky-400/35 bg-charcoalBand shadow-2xl">
        <StudioCardHeader className="flex flex-row items-center justify-between border-b border-white/10 pb-3">
          <div>
            <StudioCardTitle
              id="custom-datasheet-modal-title"
              className="flex items-center gap-2 text-sm font-semibold text-white"
            >
              <FileText className="h-4 w-4 text-sky-400" />
              Custom Datasheet Part Creator
            </StudioCardTitle>
            <p className="mt-1 text-[11px] text-slate-400">
              Extract pinout, voltage, current, dimensions &amp; starter driver from any datasheet or register a manual part.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} className="cursor-pointer text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </Button>
        </StudioCardHeader>

        <StudioCardContent className="space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={mode === "datasheet" ? "default" : "outline"}
              className="h-7 text-xs cursor-pointer"
              onClick={() => setMode("datasheet")}
            >
              <Cpu className="h-3.5 w-3.5" /> Extract from Datasheet Text
            </Button>
            <Button
              size="sm"
              variant={mode === "manual" ? "default" : "outline"}
              className="h-7 text-xs cursor-pointer"
              onClick={() => setMode("manual")}
            >
              <Plus className="h-3.5 w-3.5" /> Enter Specs Manually
            </Button>
          </div>

          {mode === "datasheet" ? (
            <div className="space-y-2 rounded-lg border border-white/10 bg-obsidian p-3">
              <div className="space-y-1">
                <label className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Datasheet Filename / Label
                </label>
                <Input
                  value={dsFilename}
                  onChange={(e) => setDsFilename(e.target.value)}
                  placeholder="e.g. vl53l0x_tof_datasheet.txt"
                  className="h-8 bg-slate-900 text-xs text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Paste Spec Excerpt (Dimensions, Voltage, Interface, Pinout)
                </label>
                <textarea
                  rows={5}
                  value={dsText}
                  onChange={(e) => setDsText(e.target.value)}
                  placeholder="Example: NULLLAB NS4168 I2S 3.2W Class D mono amplifier, 3.0-5.5V, BCLK/LRCLK/DIN, 18x14x3 mm..."
                  className="w-full rounded-md border border-white/15 bg-slate-900 p-2 font-mono text-[11px] text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={busy || !dsText.trim()}
                  className="h-8 text-xs cursor-pointer"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onExtractDatasheet({
                        filename: dsFilename.trim() || "datasheet.txt",
                        raw_text: dsText.trim(),
                      });
                      setDsText("");
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
                  {busy ? "Extracting..." : "Extract Spec & Register Part"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border border-white/10 bg-obsidian p-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Part name" className="h-8 bg-slate-900 text-xs text-white" />
                <select
                  aria-label="Custom part category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="h-8 rounded border border-white/15 bg-slate-900 px-2 text-xs text-slate-200"
                >
                  <option value="sensor">sensor</option>
                  <option value="audio">audio</option>
                  <option value="actuator">actuator</option>
                  <option value="power">power</option>
                  <option value="display">display</option>
                  <option value="comms">comms</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Input type="number" step="0.5" value={widthMm} onChange={(e) => setWidthMm(Number(e.target.value) || 20)} placeholder="W mm" className="h-8 bg-slate-900 text-xs text-white" />
                <Input type="number" step="0.5" value={lengthMm} onChange={(e) => setLengthMm(Number(e.target.value) || 20)} placeholder="L mm" className="h-8 bg-slate-900 text-xs text-white" />
                <Input type="number" step="0.5" value={heightMm} onChange={(e) => setHeightMm(Number(e.target.value) || 5)} placeholder="H mm" className="h-8 bg-slate-900 text-xs text-white" />
              </div>
              <div className="grid grid-cols-4 gap-2">
                <Input type="number" step="0.1" value={voltageV} onChange={(e) => setVoltageV(Number(e.target.value) || 3.3)} placeholder="V" className="h-8 bg-slate-900 text-xs text-white" />
                <Input type="number" value={currentMa} onChange={(e) => setCurrentMa(Number(e.target.value) || 10)} placeholder="mA" className="h-8 bg-slate-900 text-xs text-white" />
                <Input type="number" step="0.25" value={unitCostUsd} onChange={(e) => setUnitCostUsd(Number(e.target.value) || 1)} placeholder="USD" className="h-8 bg-slate-900 text-xs text-white" />
                <Input value={protocol} onChange={(e) => setProtocol(e.target.value)} placeholder="I2C / UART" className="h-8 bg-slate-900 text-xs text-white" />
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                  Color <input type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} />
                </label>
                <Button
                  size="sm"
                  disabled={busy || !name.trim()}
                  className="h-8 text-xs cursor-pointer"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onCreateCustomPart({
                        name: name.trim(),
                        category,
                        dimensions_mm: [widthMm, lengthMm, heightMm],
                        voltage_v: voltageV,
                        current_ma: currentMa,
                        unit_cost_usd: unitCostUsd,
                        protocol: protocol.trim() || "Digital",
                        color_hex: colorHex,
                      });
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Save Custom Part
                </Button>
              </div>
            </div>
          )}

          {customParts.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-white/10 bg-obsidian p-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Registered Custom Catalog Parts ({customParts.length})
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {customParts.map((part) => (
                  <div key={part.id} className="flex items-center justify-between gap-2 rounded border border-white/10 bg-charcoalBand px-2 py-1 text-[11px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-semibold text-white">{part.name}</span>
                      <StudioBadge variant="sky" className="text-[9px]">{part.protocol || "Custom"}</StudioBadge>
                      <span className="font-mono text-[10px] text-slate-400">
                        {part.dimensions_mm?.join("×") || "20×20×5"} mm
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-red-400 hover:text-red-300"
                      onClick={() => void onDeleteCustomPart(part.id)}
                      title={`Delete ${part.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </StudioCardContent>
      </StudioCard>
    </div>
  );
}
