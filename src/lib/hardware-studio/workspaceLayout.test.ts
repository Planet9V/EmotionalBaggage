import { describe, expect, it } from "vitest";
import {
  computeBoardCameraPreset,
  createDefaultWorkspaceLayout,
  deserializeWorkspaceLayout,
  moveFloatingPanel,
  resizeDockedPanel,
  resizeFloatingPanel,
  restoreMaximized,
  serializeWorkspaceLayout,
  setPanelMode,
  swapPanelDockSide,
  toggleCanvasMaximized,
} from "./workspaceLayout";

describe("hardware-studio workspaceLayout", () => {
  it("supports Split, Focus, and Float presets cleanly", () => {
    const split = createDefaultWorkspaceLayout("split_studio");
    expect(split.panels.parts.mode).toBe("docked");
    expect(split.panels.copilot.mode).toBe("docked");

    const focus = createDefaultWorkspaceLayout("canvas_focus");
    expect(focus.panels.parts.mode).toBe("minimized");
    expect(focus.headerCompact).toBe(true);

    const floatHud = createDefaultWorkspaceLayout("floating_hud");
    expect(floatHud.panels.parts.mode).toBe("floating");
    expect(floatHud.panels.copilot.mode).toBe("floating");
  });

  it("handles maximize, restore, swap, floating drag, and clamping", () => {
    let layout = createDefaultWorkspaceLayout("split_studio");
    layout = setPanelMode(layout, "copilot", "maximized");
    expect(layout.panels.copilot.mode).toBe("maximized");

    layout = toggleCanvasMaximized(layout);
    expect(layout.canvasMaximized).toBe(true);
    expect(layout.panels.copilot.mode).toBe("docked");

    layout = restoreMaximized(layout);
    expect(layout.canvasMaximized).toBe(false);

    layout = swapPanelDockSide(layout, "parts");
    expect(layout.panels.parts.dockSide).toBe("right");

    layout = resizeDockedPanel(layout, "parts", 999);
    expect(layout.panels.parts.dockedSizePx).toBe(560);

    layout = moveFloatingPanel(layout, "parts", 900, 700, { containerWidth: 800, containerHeight: 600 });
    expect(layout.panels.parts.floatingRect.x).toBeLessThanOrEqual(752);

    layout = resizeFloatingPanel(layout, "parts", 120, 120, { containerWidth: 800, containerHeight: 600 });
    expect(layout.panels.parts.floatingRect.width).toBe(260);
    expect(layout.panels.parts.floatingRect.height).toBe(220);

    const roundtrip = deserializeWorkspaceLayout(serializeWorkspaceLayout(layout));
    expect(roundtrip.panels.parts.dockSide).toBe("right");
  });

  it("computes board-scale-aware camera presets", () => {
    const xiao = computeBoardCameraPreset("xiao_esp32s3", "iso");
    const pi5 = computeBoardCameraPreset("rpi5_16gb", "top");
    expect(xiao.minDistance).toBe(1.2);
    expect(pi5.position[1]).toBeGreaterThan(10);
  });
});
