"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  CopilotToolStep,
  PendingApprovalRequest,
  VisualCriticReport,
} from "@/lib/hardware-studio/api";
import {
  StudioBadge,
  StudioCard,
  StudioCardContent,
  StudioCardHeader,
  StudioCardTitle,
} from "./StudioCard";

interface AgentTraceCardProps {
  steps: CopilotToolStep[];
  canUndo?: boolean;
  onUndo?: () => void;
  onClear?: () => void;
}

const DECISION_VARIANT: Record<CopilotToolStep["decision"], "sky" | "amber" | "fault" | "neutral"> = {
  permit: "sky",
  warn: "amber",
  step_up: "amber",
  deny: "fault",
};

/** Reusable PolicyGate + ToolRegistry execution timeline card with 1-click Undo. */
export function AgentTraceCard({
  steps,
  canUndo = false,
  onUndo,
  onClear,
}: AgentTraceCardProps): React.JSX.Element | null {
  if (!steps.length) return null;

  return (
    <StudioCard className="border-white/10 bg-obsidian/95">
      <StudioCardHeader className="flex flex-row items-center justify-between gap-2 px-3 py-2">
        <StudioCardTitle className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-400">
          <Wrench className="h-3 w-3" />
          Tool &amp; PolicyGate Trace ({steps.length})
        </StudioCardTitle>
        <div className="flex items-center gap-1">
          {canUndo && onUndo && (
            <Button size="sm" variant="outline" className="h-5 px-1.5 text-[10px]" onClick={onUndo}>
              <Undo2 className="h-2.5 w-2.5" /> Undo
            </Button>
          )}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="cursor-pointer font-mono text-[9px] text-slate-400 hover:text-white"
            >
              Hide
            </button>
          )}
        </div>
      </StudioCardHeader>
      <StudioCardContent className="flex flex-col gap-1.5 px-3 pb-2.5 pt-0">
        {steps.map((s, idx) => (
          <div
            key={`${s.tool}_${idx}`}
            className="flex flex-col gap-0.5 rounded border border-white/10 bg-charcoalBand px-2 py-1.5 text-[10px]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono font-semibold text-white">
                <ShieldCheck className="h-3 w-3 text-sky-400" />
                <span>{s.tool}</span>
              </div>
              <div className="flex items-center gap-1">
                <StudioBadge variant={DECISION_VARIANT[s.decision] || "neutral"}>
                  {s.decision.toUpperCase()}
                </StudioBadge>
                <span className="font-mono text-[9px] text-slate-400">{s.duration_ms}ms</span>
              </div>
            </div>
            <p className="text-[10px] leading-snug text-slate-300">{s.summary}</p>
          </div>
        ))}
      </StudioCardContent>
    </StudioCard>
  );
}

interface ProactiveFixBannerProps {
  report: VisualCriticReport | null;
  onTriggerFix: (fixAction: string) => void;
  onDismiss: () => void;
}

/** Shared Multimodal Visual & DFM Critic findings card with 1-click remediation buttons. */
export function ProactiveFixBanner({
  report,
  onTriggerFix,
  onDismiss,
}: ProactiveFixBannerProps): React.JSX.Element | null {
  if (!report) return null;

  return (
    <StudioCard className="border-sky-400/35 bg-obsidian/95">
      <StudioCardHeader className="flex flex-row items-center justify-between gap-2 px-3 py-2">
        <StudioCardTitle className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-400">
          <Sparkles className="h-3.5 w-3.5" />
          AI Visual &amp; DFM Critic · {report.score_10}/10
        </StudioCardTitle>
        <div className="flex items-center gap-1.5">
          <StudioBadge variant={report.score_10 >= 8.5 ? "sky" : "amber"}>
            {report.provider}
          </StudioBadge>
          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer font-mono text-[9px] text-slate-400 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      </StudioCardHeader>
      <StudioCardContent className="flex flex-col gap-2 px-3 pb-3 pt-0 text-[11px]">
        <p className="text-slate-300">{report.summary}</p>
        {report.findings.length === 0 ? (
          <div className="flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1.5 text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Zero electrical, DFM, or interference blockers detected.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {report.findings.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-charcoalBand px-2.5 py-1.5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <div className="min-w-0">
                    <div className="font-semibold text-white">{f.title}</div>
                    <div className="text-[10px] text-slate-400">{f.detail}</div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => onTriggerFix(f.fix_action)}
                >
                  {f.fix_label}
                </Button>
              </div>
            ))}
          </div>
        )}
      </StudioCardContent>
    </StudioCard>
  );
}

interface StepUpApprovalModalProps {
  request: PendingApprovalRequest | null;
  onApprove: (reason: string) => void;
  onDeny: () => void;
}

/** Zero-Standing-Privilege step-up approval dialog for privileged hardware/USB/SSH actions. */
export function StepUpApprovalModal({
  request,
  onApprove,
  onDeny,
}: StepUpApprovalModalProps): React.JSX.Element | null {
  const [reason, setReason] = useState("Verified 3D layout & ERC checks for physical deployment");
  if (!request) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="step-up-approval-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <StudioCard className="w-full max-w-md border-amber-500/40 bg-charcoalBand shadow-2xl">
        <StudioCardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <StudioCardTitle
            id="step-up-approval-title"
            className="flex items-center gap-2 text-sm font-semibold text-amber-300"
          >
            <ShieldAlert className="h-4 w-4" />
            Step-Up JIT Approval Required
          </StudioCardTitle>
          <StudioBadge variant="amber">{request.risk_tier.toUpperCase()}</StudioBadge>
        </StudioCardHeader>
        <StudioCardContent className="flex flex-col gap-3 text-xs text-slate-200">
          <div className="rounded-md border border-white/10 bg-obsidian p-2.5 font-mono text-[11px]">
            <div className="flex items-center justify-between text-sky-400">
              <span>Scope: {request.scope}</span>
              <span>TTL: {Math.round((request.ttl_seconds || 600) / 60)} min</span>
            </div>
            <p className="mt-1 text-slate-300">{request.reason}</p>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              Audit Log Justification
            </span>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for granting temporary hardware privilege..."
              className="h-8 bg-slate-900 text-xs text-white"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={onDeny}>
              Deny Action
            </Button>
            <Button size="sm" onClick={() => onApprove(reason)}>
              <LockKeyhole className="h-3.5 w-3.5" />
              Grant JIT Lease &amp; Execute
            </Button>
          </div>
        </StudioCardContent>
      </StudioCard>
    </div>
  );
}
