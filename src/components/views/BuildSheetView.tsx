"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Printer, RotateCcw, Save } from "lucide-react";
import {
  VirtualAssemblyStudio,
  type AssemblyFocusRequest,
  type PrintableSafetySummary,
} from "@/components/assembly/VirtualAssemblyStudio";
import { Button } from "@/components/ui/button";
import { api, useFilesChanged, useItems } from "@/lib/client";
import { STORE } from "@/lib/domain";
import { Checklist } from "@/components/buildsheet/Checklist";
import { ConnectionsTable } from "@/components/buildsheet/ConnectionsTable";
import { CutList } from "@/components/buildsheet/CutList";
import { HarnessPanel } from "@/components/buildsheet/HarnessPanel";
import { Joints } from "@/components/buildsheet/Joints";
import { Progress } from "@/components/buildsheet/Progress";
import { WireSpec } from "@/components/buildsheet/WireSpec";
import { DEFAULT_STRIP, specRows } from "@/components/buildsheet/wiresheet";
import { StepCard } from "@/components/buildsheet/StepCard";
import {
  DEFAULT_ALLOWANCE, DEFAULT_ROUTING, beforePower, connectionsByPart, consumables, counts, cutList,
  groupByPart, hubRef, partMap, sequence, toWires, isSoldered,
} from "@/components/buildsheet/derive";
import { buildMarkdown } from "@/components/buildsheet/markdown";
import { usePins } from "@/lib/parts/client";
import type { ViewProps } from "./types";
import { EmptyState, ErrorLine, LoadingBlocks } from "@/components/ui/states";
import { Modal } from "@/components/ui/modal";
import { downloadFile } from "@/lib/download";

type Mode = "order" | "part";

const PRINT_CSS = `
@media print {
  .bs-root, .bs-root * { color: #000 !important; background: transparent !important; border-color: #000 !important; box-shadow: none !important; }
  .bs-root { background: #fff !important; }
  .bs-root .bs-dot { border: 1px solid #000 !important; }
  .bs-root [role="progressbar"] > div { background: #000 !important; }
}
`;

const EYEBROW = "font-mono text-[10px] uppercase tracking-[0.2em] text-link";

function Section({ n, title, blurb, children }: { n: string; title: string; blurb?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3" aria-labelledby={`bs-${n}`}>
      <div>
        <p className={EYEBROW}>{n}</p>
        <h3 id={`bs-${n}`} className="mt-1 text-lg font-semibold tracking-tight text-primary">{title}</h3>
        {blurb && <p className="mt-0.5 max-w-3xl text-sm text-secondary">{blurb}</p>}
      </div>
      {children}
    </section>
  );
}

const parseNum = (s: string): number | null => {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export function BuildSheetView({ project, store }: ViewProps) {
  const wiring = useItems(project.id, store || STORE.wiring);
  const partItems = useItems(project.id, STORE.parts);
  const filesChanged = useFilesChanged(project.id);
  const [mode, setMode] = useState<Mode>("order");
  const [routing, setRouting] = useState({ text: String(DEFAULT_ROUTING), value: DEFAULT_ROUTING });
  const [allowance, setAllowance] = useState({ text: String(DEFAULT_ALLOWANCE), value: DEFAULT_ALLOWANCE });
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [actionError, setActionError] = useState("");
  const [focusRequest, setFocusRequest] = useState<AssemblyFocusRequest | null>(null);
  const [printDiagram, setPrintDiagram] = useState<{
    dataUrl: string;
    summary: PrintableSafetySummary;
  } | null>(null);

  const handleWatchStep = useCallback((wireIdOrRef: string) => {
    setFocusRequest({ token: wireIdOrRef, nonce: Date.now() });
  }, []);

  const handleCaptureKeyframe = useCallback(
    (dataUrl: string, summary: PrintableSafetySummary) => {
      setPrintDiagram({ dataUrl, summary });
    },
    []
  );

  const wires = useMemo(() => toWires(wiring.items), [wiring.items]);
  const parts = useMemo(() => partMap(partItems.items), [partItems.items]);
  const steps = useMemo(() => sequence(wires), [wires]);
  const c = useMemo(() => counts(steps), [steps]);
  const hub = useMemo(() => hubRef(wires), [wires]);
  const groups = useMemo(() => groupByPart(steps, hub), [steps, hub]);
  const blocks = useMemo(() => connectionsByPart(steps), [steps]);
  const { pins: pinRows } = usePins(project.id);
  const cuts = useMemo(() => cutList(steps, parts, routing.value, allowance.value, pinRows), [steps, parts, routing.value, allowance.value, pinRows]);
  const [strips, setStrips] = useState<Record<string, number>>(DEFAULT_STRIP);
  const spec = useMemo(() => specRows(steps, parts, routing.value, allowance.value, strips), [steps, parts, routing.value, allowance.value, strips]);
  const refs = useMemo(() => [...new Set(wires.flatMap((w) => [w.from, w.to]))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [wires]);
  const k = useMemo(() => consumables(wires), [wires]);
  const lines = useMemo(() => beforePower(wires), [wires]);

  const setStatus = (id: number, current: string, next: string) => {
    if (next === "tested" && !isSoldered(current)) return;
    void wiring.patch(id, { status: next });
  };

  const markdown = () => buildMarkdown({ projectName: project.name, steps, parts, routing: routing.value, allowance: allowance.value, strips, pins: pinRows });

  const save = async () => {
    setSaving(true);
    setSaved("");
    setActionError("");
    try {
      const file = new File([markdown()], `${project.id}-build-sheet.md`, { type: "text/markdown" });
      const form = new FormData();
      form.append("file", file);
      form.append("kind", "buildsheet");
      form.append("meta", JSON.stringify({ format: "markdown", wires: c.total, soldered: c.soldered, tested: c.tested }));
      const r = await api<{ file: { id: number; name: string } }>(`/api/projects/${project.id}/files`, { method: "POST", body: form });
      void filesChanged();
      setSaved(`Saved as ${r.file.name} (file ${r.file.id}).`);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const resetAll = async () => {
    setResetting(true);
    setActionError("");
    try {
      await Promise.all(wires.filter((w) => w.status !== "to solder").map((w) => wiring.patch(w.item.id, { status: "to solder" })));
      setConfirmReset(false);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setResetting(false);
    }
  };

  if (wiring.loading || partItems.loading) return <LoadingBlocks rows={2} label="Loading the build sheet" />;

  if (steps.length === 0) {
    return (
      <div className="space-y-4">
        {wiring.error && <ErrorLine>{wiring.error}</ErrorLine>}
        <EmptyState title="No wires yet, so there is nothing to build from">
          <p>
            This sheet is generated from the schematic. Draw the wires there (each one a part, a pin and a net) and the soldering steps, connection tables and cut list appear here.
          </p>
          <p className="mt-3">
            <Link href="/s/design/schematic" className="font-medium text-link underline-offset-2 hover:underline">Open the schematic</Link>
          </p>
        </EmptyState>
      </div>
    );
  }

  const stepList = (list: typeof steps) => (
    <ol className="space-y-3">
      {list.map((s) => (
        <StepCard
          key={s.wire.item.id}
          step={s}
          parts={parts}
          onStatus={(next) => setStatus(s.wire.item.id, s.wire.status, next)}
          onWatchStep={handleWatchStep}
        />
      ))}
    </ol>
  );

  return (
    <div className="animate-enter bs-root space-y-8">
      <style>{PRINT_CSS}</style>

      <div className="hidden space-y-4 print:block">
        <h2 className="text-xl font-semibold">Build sheet: {project.name}</h2>

        {printDiagram && (
          <figure className="space-y-1.5 print:break-inside-avoid">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={printDiagram.dataUrl}
              alt={`Top-down annotated wiring reference for ${printDiagram.summary.unitLabel}`}
              className="w-full max-w-3xl rounded border border-black object-contain"
            />
            <figcaption className="font-mono text-[11px]">
              Top-down annotated reference · {printDiagram.summary.unitLabel} ·{" "}
              {printDiagram.summary.partCount} parts · {printDiagram.summary.wireCount} wires
            </figcaption>
          </figure>
        )}

        <div className="space-y-2 rounded border border-black p-3 print:break-inside-avoid">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em]">
            Beginner Safety Summary
          </p>
          {printDiagram && printDiagram.summary.callouts.length > 0 ? (
            <ul className="list-disc space-y-1 pl-4 text-xs">
              {printDiagram.summary.callouts.map((c) => (
                <li key={c.id}>
                  <span className="font-semibold">{c.title}:</span> {c.body}
                </li>
              ))}
            </ul>
          ) : (
            <ul className="list-disc space-y-1 pl-4 text-xs">
              <li>
                <span className="font-semibold">Soldering Iron Safety:</span> Set iron to 320–350°C (lead-free) or 300°C (leaded), use fume extraction and eye protection, and tin wire tips before joining.
              </li>
              <li>
                <span className="font-semibold">Battery Polarity &amp; Unpowered Bench:</span> Keep batteries and USB-C unplugged during assembly. Verify red (+) and black (-) polarity on JST-PH plugs before mating.
              </li>
              <li>
                <span className="font-semibold">Before First Power:</span> Check 3V3-to-GND continuity with a multimeter before connecting power or USB-C.
              </li>
            </ul>
          )}
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" aria-hidden /> Print
        </Button>
        <Button variant="outline" size="sm" onClick={() => downloadFile(`${project.id}-build-sheet.md`, markdown(), "text/markdown;charset=utf-8")}>
          <Download className="h-3.5 w-3.5" aria-hidden /> Download Markdown
        </Button>
        <Button variant="outline" size="sm" onClick={() => void save()} disabled={saving}>
          <Save className="h-3.5 w-3.5" aria-hidden /> {saving ? "Saving" : "Save to concept"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setConfirmReset(true)} disabled={c.soldered === 0}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset all
        </Button>
        <span className="ml-auto flex flex-wrap items-center gap-4 text-xs">
          <Link href="/s/design/schematic" className="text-link underline-offset-2 hover:underline">Change wiring in the schematic</Link>
          <Link href="/s/prototype/assembly" className="text-link underline-offset-2 hover:underline">Assembly, the wider build</Link>
        </span>
      </div>

      {saved && <p role="status" className="no-print rounded-md bg-success-soft px-3 py-2 text-sm text-success">{saved}</p>}
      {(actionError || wiring.writeError || wiring.error || partItems.error) && <ErrorLine>{actionError || wiring.writeError || wiring.error || partItems.error}</ErrorLine>}

      <Progress c={c} label="Whole sheet" />

      <VirtualAssemblyStudio
        projectId={project.id}
        projectName={project.name}
        focusRequest={focusRequest}
        onCaptureKeyframe={handleCaptureKeyframe}
      />

      <Section n="01" title="Soldering sequence" blurb="One step per wire, in the order set in the schematic. Mark a wire soldered, then tested.">
        <div className="no-print inline-flex rounded-md border border-hairline bg-subtle p-0.5" role="group" aria-label="Order of steps">
          {(["order", "part"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`h-7 rounded px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-dutchOrange ${
                mode === m ? "bg-surface text-primary shadow-xs" : "text-secondary hover:text-primary"
              }`}
            >
              {m === "order" ? "In order" : "By part"}
            </button>
          ))}
        </div>
        {mode === "order" ? (
          stepList(steps)
        ) : (
          <div className="space-y-6">
            {groups.map((g) => {
              const p = parts.get(g.ref);
              const label = g.ref === hub && g.steps.every((s) => s.wire.from === hub && s.wire.to === hub) ? `${g.ref} on its own` : g.ref;
              return (
                <div key={g.key} className="space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-2">
                    <div>
                      <p className="text-sm font-semibold tracking-tight text-primary">
                        <span className="font-mono">{label}</span> <span className="font-normal text-secondary">{p ? p.title : "not in the bill of materials"}</span>
                      </p>
                    </div>
                    <div className="w-56"><Progress c={counts(g.steps)} label={`Progress for ${g.ref}`} /></div>
                  </div>
                  {stepList(g.steps)}
                </div>
              );
            })}
            <p className="no-print text-xs text-muted">
              Grouped by the part each wire shares, other than {hub}, the part most wires meet at. Step numbers stay global.
            </p>
          </div>
        )}
      </Section>

      <Section n="02" title="Connections by part" blurb="Every pin in use, what it connects to and its status. A shared joint is a pin where more than one wire meets.">
        <ConnectionsTable blocks={blocks} parts={parts} />
      </Section>

      <Section n="03" title="Wire cut list" blurb="One row per wire, in soldering order.">
        <CutList
          rows={cuts}
          routing={routing.text}
          allowance={allowance.text}
          routingValue={routing.value}
          allowanceValue={allowance.value}
          routingOk={parseNum(routing.text) !== null}
          allowanceOk={parseNum(allowance.text) !== null}
          onRouting={(v) => { const n = parseNum(v); setRouting((r) => ({ text: v, value: n ?? r.value })); }}
          onAllowance={(v) => { const n = parseNum(v); setAllowance((r) => ({ text: v, value: n ?? r.value })); }}
        />
      </Section>

      <Section n="03a" title="Harness drawing" blurb="The wires drawn as a harness, with WireViz. Lengths are the routed ones; a wire that has not been routed is drawn without one.">
        <HarnessPanel projectId={project.id} allowanceMm={allowance.value} />
      </Section>

      <Section n="04" title="Wire gauge, colour and strip lengths" blurb="The cut list again, sorted by colour and gauge, with the gauge chosen from each wire's current, the total to cut per colour, and the strip length at each end.">
        <WireSpec
          rows={spec}
          parts={parts}
          refs={refs}
          strips={strips}
          onStrip={(key, mm) => setStrips((v) => ({ ...v, [key]: mm }))}
          onPartData={async (id, data) => { await partItems.patch(id, { data }); }}
          onWireData={async (id, data) => { await wiring.patch(id, { data }); }}
        />
      </Section>

      <Section n="05" title="Joints and consumables" blurb="Counted from the wires. No solder or flux quantities are given, because they are not derivable.">
        <Joints k={k} wireCount={wires.length} parts={parts} />
      </Section>

      <Section n="06" title="Before power" blurb="Live from the statuses above.">
        <Checklist lines={lines} />
      </Section>

      <Modal
        open={confirmReset}
        onOpenChange={(o) => { if (!resetting) setConfirmReset(o); }}
        title="Reset every wire to to solder?"
        description="This clears soldered and tested on all wires. The wires themselves are not changed."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setConfirmReset(false)} disabled={resetting}>Cancel</Button>
          <Button size="sm" onClick={() => void resetAll()} disabled={resetting}>{resetting ? "Resetting" : "Reset all"}</Button>
        </div>
      </Modal>
    </div>
  );
}
