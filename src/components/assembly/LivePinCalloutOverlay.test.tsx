// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ActivePinOverlay } from "./AssemblyVideoCompositor";
import { LivePinCalloutOverlay } from "./LivePinCalloutOverlay";

function makeWireOverlays(): ActivePinOverlay[] {
  return [
    {
      id: 1,
      ref: "A-U1",
      pin: "BAT+",
      label: "A-U1.BAT+",
      role: "from",
      side: "bottom",
      screenX: 0.35,
      screenY: 0.45,
      accentHex: "#22d3ee",
      visible: true,
    },
    {
      id: 2,
      ref: "A-BT1",
      pin: "POS",
      label: "A-BT1.POS",
      role: "to",
      side: "top",
      screenX: 0.68,
      screenY: 0.55,
      accentHex: "#f59e0b",
      visible: true,
    },
  ];
}

describe("LivePinCalloutOverlay", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders FROM · and TO · pills, SVG elbow leader lines, and UNDERSIDE PAD badge", () => {
    const overlays = makeWireOverlays();
    const { container } = render(<LivePinCalloutOverlay overlays={overlays} phase="trace" />);

    expect(screen.getByTestId("live-pin-callout-overlay")).toBeTruthy();
    expect(screen.getByText("FROM · A-U1.BAT+")).toBeTruthy();
    expect(screen.getByText("TO · A-BT1.POS")).toBeTruthy();

    // Only the bottom-side pad renders the amber UNDERSIDE PAD warning badge
    const undersideBadges = screen.getAllByText("UNDERSIDE PAD");
    expect(undersideBadges).toHaveLength(1);

    // SVG layer renders one elbow path and one pad anchor dot per visible overlay
    const paths = container.querySelectorAll("svg path");
    const circles = container.querySelectorAll("svg circle");
    expect(paths).toHaveLength(2);
    expect(circles).toHaveLength(2);
    expect(paths[0]?.getAttribute("stroke")).toBe("#22d3ee");
    expect(paths[1]?.getAttribute("stroke")).toBe("#f59e0b");
  });

  it("switches leader lines and pill borders to emerald during verify phase", () => {
    const { container } = render(
      <LivePinCalloutOverlay overlays={makeWireOverlays()} phase="verify" />
    );

    const paths = container.querySelectorAll("svg path");
    expect(paths[0]?.getAttribute("stroke")).toBe("#10b981");
    expect(paths[1]?.getAttribute("stroke")).toBe("#10b981");
  });

  it("returns null cleanly when visible is false, overlays is empty, or all overlays are hidden", () => {
    const overlays = makeWireOverlays();

    const { container, rerender } = render(
      <LivePinCalloutOverlay overlays={overlays} visible={false} />
    );
    expect(container.firstChild).toBeNull();

    rerender(<LivePinCalloutOverlay overlays={[]} visible />);
    expect(container.firstChild).toBeNull();

    rerender(
      <LivePinCalloutOverlay
        overlays={overlays.map((o) => ({ ...o, visible: false }))}
        visible
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("tracks container dimensions via ResizeObserver and disconnects on unmount", () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCallback = cb;
      }
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }

    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    const { container, unmount } = render(
      <LivePinCalloutOverlay overlays={makeWireOverlays()} />
    );

    expect(observeSpy).toHaveBeenCalledTimes(1);
    act(() => {
      observerCallback?.(
        [
          {
            contentRect: { width: 960, height: 540 } as DOMRectReadOnly,
          } as ResizeObserverEntry,
        ],
        {} as ResizeObserver
      );
    });

    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 960 540");

    unmount();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });
});
