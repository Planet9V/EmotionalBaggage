"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { placeTags, type TagSpot } from "@/components/three/showcaseLogic";
import { cn } from "@/lib/utils";
import type { AssemblyPhase } from "@/lib/assembly/timing";
import type { ActivePinOverlay } from "./AssemblyVideoCompositor";

/** Props accepted by `LivePinCalloutOverlay`. */
export interface LivePinCalloutOverlayProps {
  overlays: readonly ActivePinOverlay[];
  phase?: AssemblyPhase;
  visible?: boolean;
  className?: string;
}

const EMPTY_PREVIOUS_TAGS = new Map<number, TagSpot>();
const DEFAULT_VIEWPORT_SIZE = { width: 720, height: 405 };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function estimatePillWidth(mainText: string, hasSubBadge: boolean): number {
  const mainWidth = mainText.length * 7.2 + 24;
  const subWidth = hasSubBadge ? 108 : 0;
  return clamp(Math.max(mainWidth, subWidth), 96, 240);
}

/**
 * Renders non-overlapping 2D HTML pin callout pills (`FROM · <label>` / `TO · <label>`)
 * linked to projected 3D pin anchors via crisp SVG elbow leader lines and pad dots.
 *
 * Mirrors the compositor's `placeTags()` column layout inside the interactive 3D viewport
 * and surfaces amber `UNDERSIDE PAD` sub-badges whenever a step touches a bottom-side pad.
 *
 * @param props - Active pin overlays, optional animation phase, and visibility toggle.
 * @returns Overlay container with SVG leader lines and positioned pills, or `null` when hidden/empty.
 */
export function LivePinCalloutOverlay({
  overlays,
  phase = "trace",
  visible = true,
  className,
}: LivePinCalloutOverlayProps): React.JSX.Element | null {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(
    DEFAULT_VIEWPORT_SIZE
  );

  const visibleOverlays = useMemo(
    () => overlays.filter((overlay) => overlay.visible),
    [overlays]
  );

  const shouldRender = visible && visibleOverlays.length > 0;

  useEffect(() => {
    if (!shouldRender) return;
    const el = containerRef.current;
    if (!el) return;

    const updateSize = (width: number, height: number) => {
      const nextW = Math.round(width);
      const nextH = Math.round(height);
      if (nextW <= 0 || nextH <= 0) return;
      setViewportSize((prev) =>
        prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
      );
    };

    const timer = window.setTimeout(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        updateSize(el.clientWidth, el.clientHeight);
      }
    }, 0);

    if (typeof ResizeObserver === "undefined") {
      return () => window.clearTimeout(timer);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [shouldRender]);

  const placedCallouts = useMemo(() => {
    if (!shouldRender) return [];

    const { width, height } = viewportSize;
    const anchors = new Map<number, { x: number; y: number }>();
    const byId = new Map<number, ActivePinOverlay>();

    for (const overlay of visibleOverlays) {
      anchors.set(overlay.id, {
        x: clamp(overlay.screenX, 0.02, 0.98) * width,
        y: clamp(overlay.screenY, 0.05, 0.95) * height,
      });
      byId.set(overlay.id, overlay);
    }

    const topClearance = Math.max(44, Math.round(height * 0.13));
    const layout = placeTags(anchors, EMPTY_PREVIOUS_TAGS, viewportSize, 1, 40, topClearance);

    const items: Array<{
      overlay: ActivePinOverlay;
      anchor: { x: number; y: number };
      side: -1 | 1;
      attachX: number;
      attachY: number;
      elbowX: number;
      accent: string;
      mainText: string;
      isUnderside: boolean;
    }> = [];

    for (const [id, spot] of layout.spots) {
      const anchor = anchors.get(id);
      const overlay = byId.get(id);
      if (!anchor || !overlay) continue;

      const accent = phase === "verify" ? "#10b981" : overlay.accentHex;
      const rolePrefix =
        overlay.role === "from" ? "FROM · " : overlay.role === "to" ? "TO · " : "";
      const mainText = `${rolePrefix}${overlay.label}`;
      const isUnderside = overlay.side === "bottom";
      const estimatedW = estimatePillWidth(mainText, isUnderside);

      const attachX =
        spot.side < 0
          ? clamp(spot.x, Math.min(width * 0.44, estimatedW + 10), width - 10)
          : clamp(spot.x, 10, Math.max(width * 0.56, width - estimatedW - 10));
      const attachY = clamp(spot.y, 44, Math.max(44, height - 56));
      const elbowX = anchor.x + (attachX - anchor.x) * 0.45;

      items.push({
        overlay,
        anchor,
        side: spot.side,
        attachX,
        attachY,
        elbowX,
        accent,
        mainText,
        isUnderside,
      });
    }

    return items;
  }, [phase, shouldRender, viewportSize, visibleOverlays]);

  if (!shouldRender) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      data-testid="live-pin-callout-overlay"
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}
    >
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
        preserveAspectRatio="none"
      >
        {placedCallouts.map((item) => (
          <g key={`leader-${item.overlay.id}`}>
            <path
              d={`M ${item.anchor.x} ${item.anchor.y} L ${item.elbowX} ${item.attachY} L ${item.attachX} ${item.attachY}`}
              fill="none"
              stroke={item.accent}
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx={item.anchor.x}
              cy={item.anchor.y}
              r={4.2}
              fill={item.accent}
              stroke="#020617"
              strokeWidth={1.5}
            />
          </g>
        ))}
      </svg>

      {placedCallouts.map((item) => (
        <div
          key={`pill-${item.overlay.id}`}
          data-testid={`pin-callout-pill-${item.overlay.id}`}
          style={{
            left: `${item.attachX}px`,
            top: `${item.attachY}px`,
            borderColor: item.accent,
          }}
          className={cn(
            "absolute rounded-md border bg-slate-950/90 px-2.5 py-1 shadow-md backdrop-blur-xs",
            item.side < 0 ? "-translate-x-full -translate-y-1/2" : "-translate-y-1/2"
          )}
        >
          <span className="block whitespace-nowrap font-mono text-[11px] font-semibold leading-tight text-slate-50">
            {item.mainText}
          </span>
          {item.isUnderside && (
            <span className="mt-0.5 block whitespace-nowrap font-sans text-[9px] font-bold uppercase tracking-wider text-amber-400">
              UNDERSIDE PAD
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
