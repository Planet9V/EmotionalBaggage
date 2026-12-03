"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Variant names supported by ported Hardware Studio badges on top of shadcn Badge. */
export type StudioBadgeTone = "default" | "secondary" | "outline" | "sky" | "amber" | "fault" | "neutral" | "lime";

const TONE_CLASS: Record<StudioBadgeTone, string> = {
  default: "",
  secondary: "",
  outline: "border-white/20 text-slate-200 bg-transparent",
  sky: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  amber: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  fault: "border-red-500/40 bg-red-500/15 text-red-300",
  neutral: "border-white/15 bg-white/5 text-slate-300",
  lime: "border-lime-500/40 bg-lime-500/15 text-lime-300",
};

/**
 * Hardware Studio badge wrapping shadcn/ui `Badge` with telemetry/DFM/ERC tone presets.
 */
export function StudioBadge({
  variant = "neutral",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "variant"> & { variant?: StudioBadgeTone }) {
  const baseVariant = variant === "default" ? "default" : variant === "secondary" ? "secondary" : "outline";
  return (
    <Badge variant={baseVariant} className={cn(TONE_CLASS[variant], className)} {...props}>
      {children}
    </Badge>
  );
}

/**
 * Dark precision studio surface container using Tailwind utilities (no case collision with `ui/Card.tsx`).
 */
export function StudioCard({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-cardBorder bg-cardSurface text-slate-100 shadow-sm",
        className
      )}
      {...props}
    />
  );
}

/** Header container for `StudioCard`. */
export function StudioCardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 px-4 pt-4", className)} {...props} />;
}

/** Title heading inside `StudioCardHeader`. */
export function StudioCardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("text-sm font-semibold leading-none text-white", className)} {...props} />;
}

/** Body content container inside `StudioCard`. */
export function StudioCardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("px-4 pb-4", className)} {...props} />;
}
