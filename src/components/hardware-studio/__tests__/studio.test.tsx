// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  HardwareResearchReport,
  MicrobitAccessorySpec,
  MicrobitAttachment,
  MicrobitProject,
} from "@/lib/hardware-studio/api";
import { ComponentToolbar } from "../ComponentToolbar";
import { CopilotResearchCard } from "../CopilotResearchCard";
import { CustomDatasheetPartModal } from "../CustomDatasheetPartModal";
import { DesignFileImportModal } from "../DesignFileImportModal";
import { PairedDuoStagePanel } from "../PairedDuoStagePanel";
import { PcbFabricationPanel } from "../PcbFabricationPanel";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_ACCESSORIES: MicrobitAccessorySpec[] = [
  {
    id: "max98357a",
    name: "NULLLAB NS4168 I2S Amp",
    vendor: "NULLLAB",
    category: "audio",
    color_hex: "#f59e0b",
    protocol: "I2S",
    allowed_signal_pins: ["D1", "D2", "D3"],
    default_pin: "D1",
    secondary_pin: "D2",
    needs_power: true,
    power_note: "Power VIN from VBAT",
    wires: [],
    summary: "3.2W Class D I2S amplifier",
    dimensions_mm: [18, 14, 3],
    in_stock: true,
    on_hand_qty: 2,
  },
  {
    id: "remote_lidar_module",
    name: "Future Sensor Probe",
    category: "sensor",
    color_hex: "#38bdf8",
    protocol: "I2C",
    allowed_signal_pins: ["D4"],
    default_pin: "D4",
    secondary_pin: "D5",
    needs_power: true,
    power_note: "3.3V",
    wires: [],
    summary: "Backordered sensor",
    dimensions_mm: [20, 20, 4],
    in_stock: false,
    order_status: "Ordered",
  },
];

const SAMPLE_ATTACHMENTS: MicrobitAttachment[] = [
  { id: "att_1", accessory_id: "max98357a", label: "NS4168 Amp", pin: "D1", secondary_pin: "D2" },
];

describe("Hardware Studio ported component suite", () => {
  it("renders ComponentToolbar search and On Hand filter", () => {
    render(
      <ComponentToolbar
        boardId="xiao_esp32s3"
        accessories={SAMPLE_ACCESSORIES}
        attachments={SAMPLE_ATTACHMENTS}
        pins={[
          { id: "D1", label: "D1", pad_type: "edge", x_mm: 2, capabilities: ["I2S", "Digital"], voltage: "3.3V", max_ma: 40, notes: "" },
        ]}
        onAddAccessory={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onChangePin={vi.fn()}
        onShowInfo={vi.fn()}
        infoAccId={null}
        selectedAttachmentId={null}
        onSelectAttachment={vi.fn()}
      />
    );

    expect(screen.getByText("NULLLAB NS4168 I2S Amp")).toBeTruthy();
    expect(screen.getByText("Future Sensor Probe")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "On Hand" }));
    expect(screen.getByText("NULLLAB NS4168 I2S Amp")).toBeTruthy();
    expect(screen.queryByText("Future Sensor Probe")).toBeNull();
  });

  it("loads and toggles layers cleanly in PcbFabricationPanel", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          board: { name: "Carry-On Pro", board_id: "xiao_esp32s3", width_mm: 64, height_mm: 48, thickness_mm: 1.6, layers: 2, finish: "HASL" },
          nets: [{ id: 1, name: "VBAT" }],
          mounting_holes: [{ id: "MH1", x_mm: 4, y_mm: 4, drill_mm: 3.2, pad_mm: 5.5 }],
          footprints: [],
          traces: [{ net: "VBAT", net_id: 1, layer: "F.Cu", width_mm: 0.4, x1_mm: 5, y1_mm: 5, x2_mm: 20, y2_mm: 20 }],
          vias: [],
          drc: { status: "PASS", rules: [], stats: { footprints: 2, pads: 12, traces: 8, vias: 2, unrouted: 0 } },
        }),
        { status: 200 }
      )
    );

    render(<PcbFabricationPanel projectId="mb_1" revisionKey={1} />);

    await waitFor(() => {
      expect(screen.getByText(/DRC: PASS/)).toBeTruthy();
    });
    expect(screen.getByText(/64×48 mm · 8 traces · 2 vias/)).toBeTruthy();
    expect(screen.getByText("Gerbers .ZIP (JLCPCB)").closest("a")?.getAttribute("href")).toContain(
      "/api/integrations/twinscan/proxy/api/microbit/projects/mb_1/pcb/gerbers.zip"
    );
  });

  it("renders PairedDuoStagePanel unit proximity controls and Snapmaker U1 matrix", () => {
    const unitA: MicrobitProject = {
      id: "mb_a",
      name: "Unit A Carry-On Pro",
      board_id: "xiao_esp32s3",
      description: "",
      attachments: [],
      code: "",
      wiring: { ok: true, conflicts: [], warnings: [], used_pins: [], wiring_steps: [] },
      created_at: 1,
      updated_at: 1,
      product_family: {
        family_id: "fam_pro_duo",
        family_name: "Pro Duo",
        unit_label: "Unit A",
        unit_index: 0,
        total_units: 2,
      },
    };
    const unitB: MicrobitProject = {
      ...unitA,
      id: "mb_b",
      name: "Unit B Tag Sidekick",
      board_id: "xiao_nrf52840",
      product_family: {
        family_id: "fam_pro_duo",
        family_name: "Pro Duo",
        unit_label: "Unit B",
        unit_index: 1,
        total_units: 2,
      },
    };

    render(
      <PairedDuoStagePanel
        project={unitA}
        allProjects={[unitA, unitB]}
        onSwitchProject={vi.fn()}
        onExportEnvelope={vi.fn()}
      />
    );

    expect(screen.getByText(/Pro Duo Paired Stage/)).toBeTruthy();
    expect(screen.getByText(/4 Toolheads/)).toBeTruthy();
    expect(screen.getByText(/Fire Carousel Reunion/)).toBeTruthy();
  });

  it("renders CopilotResearchCard citations and CustomDatasheetPartModal + DesignFileImportModal", () => {
    const report: HardwareResearchReport = {
      ok: true,
      query: "I2S amp for XIAO ESP32S3",
      board_id: "xiao_esp32s3",
      mode: "auto",
      provider: "perplexity",
      model_used: "sonar-pro",
      summary: "Use NS4168 powered from VBAT.",
      schematic_notes: ["Wire BCLK to D1"],
      code_example: { language: "cpp", filename: "amp.ino", code: "void setup() {}" },
      discovered_components: [
        {
          name: "NS4168 Breakout",
          category: "audio",
          dimensions_mm: [18, 14, 3],
          voltage_v: 5,
          current_ma: 400,
          unit_cost_usd: 2.25,
          protocol: "I2S",
          summary: "3W amp",
        },
      ],
      citations: [{ title: "Seeed Wiki", url: "https://wiki.seeedstudio.com", snippet: "Pinout" }],
    };

    const onAdd = vi.fn();
    render(
      <>
        <CopilotResearchCard
          report={report}
          addingKey={null}
          onAddComponent={onAdd}
          onLoadCode={vi.fn()}
          onDismiss={vi.fn()}
        />
        <CustomDatasheetPartModal
          open
          onClose={vi.fn()}
          customParts={[]}
          onExtractDatasheet={vi.fn(async () => undefined)}
          onCreateCustomPart={vi.fn(async () => undefined)}
          onDeleteCustomPart={vi.fn(async () => undefined)}
        />
        <DesignFileImportModal
          open
          initialBlueprint={null}
          boards={[]}
          onClose={vi.fn()}
          onBuilt={vi.fn()}
        />
      </>
    );

    expect(screen.getByText("NS4168 Breakout")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Add & Wire to Canvas/i }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Custom Datasheet Part Creator")).toBeTruthy();
    expect(screen.getByText(/Full Design File Importer/i)).toBeTruthy();
  });
});
