import { describe, expect, it, vi } from "vitest";
import { evaluateAssemblyReadiness } from "@/lib/assembly/readiness";
import { geometry as geometrySchema } from "@/lib/domain/schemas";
import { authoredEnclosure } from "@/lib/enclosure/authored";
import type { MicrobitCatalog, MicrobitProject } from "@/lib/hardware-studio/api";
import { ercSummary } from "@/lib/parts/erc";
import type { Item } from "@/lib/types";
import type { HardwareEnvelopeV2 } from "./client";
import {
  EmptyOverwriteError,
  buildMaterializedBomItems,
  buildMaterializedEnclosureItem,
  buildMaterializedWireItems,
  materializeTwinscanToShipwright,
  twinscanToShipwrightGeometry,
} from "./materialize";

const mockTx = vi.hoisted(() => vi.fn());
const mockProxyTwinscanRequest = vi.hoisted(() => vi.fn());
const mockSetConceptHardwareLink = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({
  tx: mockTx,
  auditIn: vi.fn(),
  logEventIn: vi.fn(),
}));

vi.mock("@/lib/assembly/server", () => ({
  emitAssemblyReadyIfEligible: vi.fn().mockResolvedValue(false),
}));

vi.mock("./client", () => ({
  proxyTwinscanRequest: mockProxyTwinscanRequest,
}));

vi.mock("./link", () => ({
  setConceptHardwareLink: mockSetConceptHardwareLink,
}));

const SAMPLE_CATALOG: MicrobitCatalog = {
  ok: true,
  board: {
    id: "xiao_esp32s3",
    name: "Seeed Studio XIAO ESP32S3",
    mcu: "ESP32-S3R8",
    logic_v: 3.3,
    has_5v_rail: true,
    language: "Arduino C++",
    wireless: ["BLE 5.0", "Wi-Fi"],
    dimensions_mm: [21, 17.8, 11.8],
    in_stock: true,
    pins: [
      { id: "D0", label: "D0", pad_type: "edge", x_mm: 2, capabilities: ["Analog"], voltage: "3.3V", max_ma: 40, notes: "" },
      { id: "D1", label: "D1", pad_type: "edge", x_mm: 4, capabilities: ["I2S"], voltage: "3.3V", max_ma: 40, notes: "" },
    ],
    sensors: ["IMU"],
  },
  accessories: [
    {
      id: "bc_fsr_408_strip",
      name: "Interlink FSR 408 Handle Strip",
      vendor: "Interlink",
      category: "sensor",
      color_hex: "#f59e0b",
      protocol: "Analog ADC",
      allowed_signal_pins: ["D0"],
      default_pin: "D0",
      secondary_pin: null,
      needs_power: true,
      power_note: "10k divider",
      wires: [],
      summary: "Handle squeeze sensor",
      dimensions_mm: [46, 12.7, 1.8],
      unit_cost_usd: 3.99,
      in_stock: true,
    },
  ],
  pins: [],
  templates: [],
};

const SAMPLE_PROJECT: MicrobitProject = {
  id: "mb_9a04d116",
  name: "Unit A Carry-On Pro",
  board_id: "xiao_esp32s3",
  description: "Carry-on unit",
  attachments: [
    {
      id: "att_fsr",
      accessory_id: "bc_fsr_408_strip",
      label: "Interlink FSR 408 Handle Strip",
      pin: "D0",
      position_mm: [0, 32, 2],
      rotation_deg: [0, 0, 90],
    },
  ],
  enclosure_config: {
    enabled: true,
    style: "box_with_lid",
    width_mm: 68,
    length_mm: 69,
    height_mm: 28,
    wall_mm: 2.4,
    clearance_mm: 1,
    corner_radius_mm: 3,
    floor_mm: 2.4,
    standoff_height_mm: 3,
    include_lid: true,
    lid_explode_mm: 20,
    include_standoffs: true,
    include_vent_slots: true,
    include_cutouts: true,
    color_hex: "#38bdf8",
  },
  code: "",
  wiring: {
    ok: true,
    conflicts: [],
    warnings: [],
    used_pins: ["D0"],
    wiring_steps: [
      {
        step: "1",
        accessory: "Interlink FSR 408 Handle Strip",
        from_pin: "D0",
        to_pin: "SIG",
        color: "#38bdf8",
        instruction: "Connect FSR divider output to D0",
      },
      {
        step: "2",
        accessory: "Interlink FSR 408 Handle Strip",
        from_pin: "GND",
        to_pin: "GND",
        color: "#000000",
        instruction: "Common ground",
      },
    ],
  },
  created_at: 1,
  updated_at: 2,
};

const SAMPLE_ENVELOPE: HardwareEnvelopeV2 = {
  schema_version: "hardware.envelope/v2",
  family_id: "fam_duo",
  family_name: "Pro Duo",
  revision: { seq: 5, sha256: "abc", source: "twinscan" },
  decisions: [],
  units: [
    {
      unit_id: "unit_a",
      project_id: "mb_9a04d116",
      name: "Unit A Carry-On Pro",
      board_id: "xiao_esp32s3",
      bom: [
        {
          item_id: "xiao_esp32s3",
          name: "Seeed Studio XIAO ESP32S3",
          role: "mcu",
          qty: 1,
          dims_mm: [21, 17.5, 4],
          cost_usd: 7.49,
          in_stock: true,
          claim_ids: [],
        },
      ],
      wiring: [],
      erc: { ok: true, conflicts: [], warnings: [] },
      mechanics: {
        printer_id: "snapmaker_u1",
        outer_dims_mm: [67.8, 69, 27.7],
        estimated_filament_g: 19.8,
        filament_cost_usd: 0.55,
        collision_count: 0,
        enclosure_config: {},
        cad_document: {},
        toolhead_map: {},
      },
      unit_cost_rollup: {
        prototype_bom_usd: 11.48,
        filament_cost_usd: 0.55,
        total_prototype_unit_usd: 12.03,
        fba_small_standard_compliant: true,
      },
      product_family: {},
      behavior: { sim_rules: [], code_sha256: "abc" },
    },
  ],
  economics: { total_prototype_cost_usd: 12.03, total_filament_g: 19.8, recommended_printer: "snapmaker_u1", sku_ladder: [] },
  claims: [],
};

describe("TwinScan -> Shipwright materialization builders", () => {
  it("converts Z-up TwinScan coordinates into valid Y-up Shipwright Geometry", () => {
    const g = twinscanToShipwrightGeometry([46, 12.7, 1.8], [0, 32, 2], [0, 0, 90]);
    expect(g.size).toEqual([46, 1.8, 12.7]);
    expect(g.pos).toEqual([0, 2.9, -32]);
    expect(g.rotation).toEqual([0, 90, -0]);
    expect(geometrySchema.safeParse(g).success).toBe(true);
  });

  it("materializes valid BOM items with U1 board, M1 accessory, and ENC1 attached STL", () => {
    const bom = buildMaterializedBomItems(SAMPLE_PROJECT, SAMPLE_CATALOG, SAMPLE_ENVELOPE, {
      id: 99,
      name: "unit-a-enclosure.stl",
      kind: "stl",
      mime: "model/stl",
      size: 65084,
      sha256: "deadbeef",
    });

    expect(bom).toHaveLength(3);
    expect(bom[0]?.data.ref).toBe("U1");
    expect(bom[0]?.data.line).toBe(7.49);
    expect(bom[1]?.data.ref).toBe("M1");
    expect(bom[1]?.data.line).toBe(3.99);
    expect(bom[2]?.data.ref).toBe("ENC1");
    expect(bom[2]?.data.line).toBe(0.55);

    for (const row of bom) {
      const parsed = geometrySchema.safeParse(row.data.geometry);
      expect(parsed.success).toBe(true);
    }
    expect((bom[2]?.data.geometry as { shape: string; file?: { id: number } }).shape).toBe("box");
    expect((bom[2]?.data.geometry as { file?: { id: number } }).file?.id).toBe(99);
  });

  it("materializes wiring nets and valid authored enclosure metadata", () => {
    const wires = buildMaterializedWireItems(SAMPLE_PROJECT);
    expect(wires).toHaveLength(2);
    expect(wires[0]?.data).toMatchObject({ from: "U1", fromPin: "D0", to: "M1", toPin: "SIG", netClass: "signal" });
    expect(wires[1]?.data).toMatchObject({ from: "U1", fromPin: "GND", to: "M1", toPin: "GND", netClass: "ground" });

    const enc = buildMaterializedEnclosureItem(
      SAMPLE_PROJECT,
      SAMPLE_ENVELOPE,
      { id: 99, name: "unit-a-enclosure.stl", kind: "stl", mime: "model/stl", size: 65084, sha256: "a" },
      { id: 100, name: "unit-a-snapmaker-u1.3mf", kind: "3mf", mime: "model/3mf", size: 20103, sha256: "b" }
    );
    expect(enc).not.toBeNull();
    expect(authoredEnclosure.safeParse(enc?.data.authored).success).toBe(true);
  });

  it("preserves authored renders, plates, and imported_mesh bounds across re-materialization", () => {
    const importedProject: typeof SAMPLE_PROJECT = {
      ...SAMPLE_PROJECT,
      cad_document: {
        material_id: "petg",
        printer_id: "snapmaker_u1",
        nozzle_mm: 0.4,
        infill_pct: 20,
        apply_shrinkage: false,
        features: [
          {
            id: "mesh_pod",
            name: "Heritage Saddle Handle Pod",
            kind: "imported_mesh",
            operation: "join",
            enabled: true,
            size_mm: [96, 50, 27],
            position_mm: [0, 0, 0],
            rotation_deg: [0, 0, 0],
            mesh_file_id: "cad_pod",
          },
        ],
      },
    };

    const existingAuthored = {
      name: "Rev D Heritage Saddle Tag",
      decision: "Which enclosure ships?",
      printFiles: ["BaggageClaims_Tag_RevD_A_print_plate_PETG.3mf", "unit-a-enclosure.stl"],
      renders: [{ file: "revd_hero.jpg", label: "Studio hero render" }],
      documents: ["BaggageClaims_Tag_RevD_Design.md"],
      checks: [],
      checkedBy: "Rev D Generator",
      designedBy: "Direction A1 Heritage Saddle",
    };

    const bom = buildMaterializedBomItems(importedProject, SAMPLE_CATALOG, SAMPLE_ENVELOPE, {
      id: 99,
      name: "unit-a-enclosure.stl",
      kind: "stl",
      mime: "model/stl",
      size: 65084,
      sha256: "deadbeef",
    });
    expect((bom[2]?.data.geometry as { size: number[] }).size).toEqual([96, 27, 50]);

    const enc = buildMaterializedEnclosureItem(
      importedProject,
      SAMPLE_ENVELOPE,
      { id: 99, name: "unit-a-enclosure.stl", kind: "stl", mime: "model/stl", size: 65084, sha256: "deadbeef" },
      { id: 100, name: "unit-a-snapmaker-u1.3mf", kind: "3mf", mime: "model/3mf", size: 22000, sha256: "cafe" },
      existingAuthored
    );
    expect(enc?.data.authored).toMatchObject({
      name: "Rev D Heritage Saddle Tag",
      size: [96, 50, 27],
      renders: [{ file: "revd_hero.jpg", label: "Studio hero render" }],
      documents: ["BaggageClaims_Tag_RevD_Design.md"],
      printFiles: [
        "unit-a-snapmaker-u1.3mf",
        "unit-a-enclosure.stl",
        "BaggageClaims_Tag_RevD_A_print_plate_PETG.3mf",
      ],
      designedBy: "Direction A1 Heritage Saddle",
    });
  });

  it("prefixes BOM refs, shifts X offsets, and isolates power nets for multi-unit Duo concepts", () => {
    const unitA = { ...SAMPLE_PROJECT, id: "mb_unit_a", name: "Unit A Carry-On Pro" };
    const unitB = { ...SAMPLE_PROJECT, id: "mb_unit_b", name: "Unit B Baggage Tag Sidekick" };

    const bomA = buildMaterializedBomItems(
      unitA,
      SAMPLE_CATALOG,
      SAMPLE_ENVELOPE,
      { id: 101, name: "unit-a-enclosure.stl", kind: "stl", mime: "model/stl", size: 12000, sha256: "a1" },
      { prefix: "A", xOffsetMm: -65 }
    );
    const bomB = buildMaterializedBomItems(
      unitB,
      SAMPLE_CATALOG,
      SAMPLE_ENVELOPE,
      { id: 102, name: "unit-b-enclosure.stl", kind: "stl", mime: "model/stl", size: 12000, sha256: "b2" },
      { prefix: "B", xOffsetMm: 65 }
    );

    expect(bomA[0]?.data.ref).toBe("A-U1");
    expect((bomA[0]?.data.geometry as { pos: number[] }).pos[0]).toBe(-65);
    expect(bomA[2]?.data.ref).toBe("A-ENC1");
    expect((bomA[2]?.data.geometry as { pos: number[] }).pos[0]).toBe(-65);

    expect(bomB[0]?.data.ref).toBe("B-U1");
    expect((bomB[0]?.data.geometry as { pos: number[] }).pos[0]).toBe(65);
    expect(bomB[2]?.data.ref).toBe("B-ENC1");
    expect((bomB[2]?.data.geometry as { pos: number[] }).pos[0]).toBe(65);

    const wiresA = buildMaterializedWireItems(unitA, "A");
    const wiresB = buildMaterializedWireItems(unitB, "B");
    expect(wiresA[0]?.data).toMatchObject({ from: "A-U1", to: "A-M1", net: "D0_A-M1" });
    expect(wiresB[0]?.data).toMatchObject({ from: "B-U1", to: "B-M1", net: "D0_B-M1" });
    expect(wiresA.find((w) => w.data.netClass === "ground")?.data.net).toBe("GND");
    expect(wiresB.find((w) => w.data.netClass === "ground")?.data.net).toBe("GND");

    const fallbackWiresA = buildMaterializedWireItems({
      ...unitA,
      wiring: { ...SAMPLE_PROJECT.wiring, wiring_steps: [] },
    }, "A");
    const fallbackWiresB = buildMaterializedWireItems({
      ...unitB,
      wiring: { ...SAMPLE_PROJECT.wiring, wiring_steps: [] },
    }, "B");
    expect(fallbackWiresA.find((w) => w.data.netClass === "power")?.data.net).toBe("A_3V3");
    expect(fallbackWiresB.find((w) => w.data.netClass === "power")?.data.net).toBe("B_3V3");
  });

  it("blocks overwriting a populated concept with an empty 0-part/0-wire board unless allowEmptyOverwrite is true", async () => {
    const emptyProj: MicrobitProject = {
      ...SAMPLE_PROJECT,
      id: "mb_empty_stub",
      name: "Blank Stub",
      attachments: [],
      enclosure_config: { ...SAMPLE_PROJECT.enclosure_config!, enabled: false },
      cad_document: undefined,
      wiring: { ok: true, conflicts: [], warnings: [], used_pins: [], wiring_steps: [] },
    };

    mockProxyTwinscanRequest.mockImplementation(async (_method: string, path: string) => {
      if (path.includes("/catalog")) {
        return { status: 200, body: Buffer.from(JSON.stringify(SAMPLE_CATALOG)) };
      }
      if (path.includes("/envelope")) {
        return { status: 404, body: Buffer.from("{}") };
      }
      return { status: 200, body: Buffer.from(JSON.stringify({ project: emptyProj })) };
    });

    const queryCalls: string[] = [];
    mockTx.mockImplementation(async (fn: (c: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) => Promise<unknown>) => {
      return fn({
        query: async (sql: string) => {
          queryCalls.push(sql);
          if (sql.includes("GROUP BY section")) {
            return {
              rows: [
                { section: "design/bom", count: "14" },
                { section: "design/wiring", count: "26" },
              ],
            };
          }
          return { rows: [] };
        },
      });
    });
    mockSetConceptHardwareLink.mockResolvedValue({
      twinscanProjectId: "mb_empty_stub",
      familyId: null,
      lastSyncedRev: 1,
      lastSyncedAt: "2026-12-03T00:00:00.000Z",
      lastMaterializedSummary: null,
    });

    await expect(
      materializeTwinscanToShipwright({
        shipwrightProjectId: "baggage-claims",
        twinscanProjectId: "mb_empty_stub",
        actor: "demo",
        workspaceId: "ws_123",
        replaceExisting: true,
      })
    ).rejects.toBeInstanceOf(EmptyOverwriteError);
    expect(queryCalls.some((q) => q.includes("DELETE FROM items"))).toBe(false);

    const allowed = await materializeTwinscanToShipwright({
      shipwrightProjectId: "baggage-claims",
      twinscanProjectId: "mb_empty_stub",
      actor: "demo",
      workspaceId: "ws_123",
      replaceExisting: true,
      allowEmptyOverwrite: true,
    });
    expect(allowed.ok).toBe(true);
    expect(queryCalls.some((q) => q.includes("DELETE FROM items"))).toBe(true);
  });

  it("orients TwinScan catalog.py wiring_steps, routes speakers via amps, and passes ERC with 0 errors for Pro Duo", () => {
    const proUnitA: MicrobitProject = {
      id: "mb_unit_a",
      name: "Baggage Claims Pro Duo — Unit A: Carry-On Pro",
      board_id: "xiao_esp32s3",
      description: "Carry-On Pro unit",
      attachments: [
        { id: "att_amp", accessory_id: "bc_max98357a", label: "MAX98357A 3.2W Class-D I2S Amp", pin: "D1", secondary_pin: "D2", position_mm: [21.5, 11, 2] },
        { id: "att_spk", accessory_id: "bc_speaker_40mm_3w", label: "40mm 4Ω 3W Cavity Speaker", pin: "SPK_OUT", position_mm: [-24.9, 0, 4.5] },
        { id: "att_fsr", accessory_id: "bc_fsr_408_strip", label: "Interlink FSR 408 Handle Strip", pin: "D0", position_mm: [21, 0, 12.2] },
        { id: "att_imu", accessory_id: "bc_lsm6ds3_imu", label: "LSM6DS3 6-Axis IMU Breakout", pin: "D4", secondary_pin: "D5", position_mm: [22, -11, 2] },
        { id: "att_bat", accessory_id: "bc_lipo_1000mah_jst", label: "3.7V 1000mAh Li-Po (JST-PH)", pin: "3V3", position_mm: [20.1, 0, 16] },
        { id: "att_res", accessory_id: "bc_resistor_10k_fsr_divider", label: "10 kOhm FSR Divider Resistor + Handle Wrap Kit", pin: "3V3", position_mm: [38, 0, 2] },
      ],
      enclosure_config: { ...SAMPLE_PROJECT.enclosure_config!, enabled: true, width_mm: 96, length_mm: 50, height_mm: 30 },
      code: "",
      wiring: {
        ok: true,
        conflicts: [],
        warnings: [],
        used_pins: ["D0", "D1", "D2", "D4", "D5"],
        wiring_steps: [
          { step: "1", accessory: "MAX98357A 3.2W Class-D I2S Amp", from_pin: "BCLK", to_pin: "D1", color: "#38bdf8", instruction: "I2S BCLK" },
          { step: "2", accessory: "MAX98357A 3.2W Class-D I2S Amp", from_pin: "LRC / WS", to_pin: "D2", color: "#a855f7", instruction: "I2S WS" },
          { step: "3", accessory: "MAX98357A 3.2W Class-D I2S Amp", from_pin: "VIN (3.7V)", to_pin: "3V3", color: "#ef4444", instruction: "Amp Vin" },
          { step: "4", accessory: "MAX98357A 3.2W Class-D I2S Amp", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "Amp GND" },
          { step: "5", accessory: "40mm 4Ω 3W Cavity Speaker", from_pin: "SPK+", to_pin: "SPK_OUT", color: "#f97316", instruction: "Speaker +" },
          { step: "6", accessory: "40mm 4Ω 3W Cavity Speaker", from_pin: "SPK-", to_pin: "GND", color: "#334155", instruction: "Speaker -" },
          { step: "7", accessory: "Interlink FSR 408 Handle Strip", from_pin: "SIG", to_pin: "D0", color: "#eab308", instruction: "FSR SIG" },
          { step: "8", accessory: "Interlink FSR 408 Handle Strip", from_pin: "VCC (3.3V)", to_pin: "3V3", color: "#ef4444", instruction: "FSR VCC" },
          { step: "9", accessory: "Interlink FSR 408 Handle Strip", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "FSR GND" },
          { step: "10", accessory: "LSM6DS3 6-Axis IMU Breakout", from_pin: "SCL", to_pin: "D4", color: "#facc15", instruction: "IMU SCL" },
          { step: "11", accessory: "LSM6DS3 6-Axis IMU Breakout", from_pin: "SDA", to_pin: "D5", color: "#22d3ee", instruction: "IMU SDA" },
          { step: "12", accessory: "LSM6DS3 6-Axis IMU Breakout", from_pin: "VCC (3.3V)", to_pin: "3V3", color: "#ef4444", instruction: "IMU VCC" },
          { step: "13", accessory: "LSM6DS3 6-Axis IMU Breakout", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "IMU GND" },
          { step: "14", accessory: "3.7V 1000mAh Li-Po (JST-PH)", from_pin: "+3.7V", to_pin: "3V3", color: "#ef4444", instruction: "LiPo +" },
          { step: "15", accessory: "3.7V 1000mAh Li-Po (JST-PH)", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "LiPo -" },
          { step: "16", accessory: "10 kOhm FSR Divider Resistor + Handle Wrap Kit", from_pin: "+3.3V", to_pin: "3V3", color: "#ef4444", instruction: "Divider 3V3" },
          { step: "17", accessory: "10 kOhm FSR Divider Resistor + Handle Wrap Kit", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "Divider GND" },
        ],
      },
      created_at: 1,
      updated_at: 2,
    };

    const proUnitB: MicrobitProject = {
      id: "mb_unit_b",
      name: "Baggage Claims Pro Duo — Unit B: Baggage Tag Sidekick",
      board_id: "xiao_nrf52840",
      description: "Baggage Tag Sidekick unit",
      attachments: [
        { id: "att_voice", accessory_id: "bc_wt588f02b_voice", label: "WT588F02B-8S Voice Module", pin: "D6", secondary_pin: "D7", position_mm: [-14, 17, 2] },
        { id: "att_spk20", accessory_id: "bc_speaker_20mm_05w", label: "20mm 8Ω 0.5W Mylar Speaker", pin: "SPK_OUT", position_mm: [14, 20, 2] },
        { id: "att_cr2032", accessory_id: "bc_cr2032_dual_holder", label: "2x CR2032 Holder (UL 4200A)", pin: "3V3", position_mm: [0, -21, 2] },
        { id: "att_cable", accessory_id: "bc_steel_tag_cable", label: "Braided Steel Tag Cable Loop", pin: "MECH", position_mm: [0, 38, 2] },
      ],
      enclosure_config: { ...SAMPLE_PROJECT.enclosure_config!, enabled: true, width_mm: 62, length_mm: 92, height_mm: 12.8 },
      code: "",
      wiring: {
        ok: true,
        conflicts: [],
        warnings: [],
        used_pins: ["D6", "D7"],
        wiring_steps: [
          { step: "1", accessory: "WT588F02B-8S Voice Module", from_pin: "TX", to_pin: "D6", color: "#38bdf8", instruction: "UART TX" },
          { step: "2", accessory: "WT588F02B-8S Voice Module", from_pin: "RX", to_pin: "D7", color: "#facc15", instruction: "UART RX" },
          { step: "3", accessory: "WT588F02B-8S Voice Module", from_pin: "VCC (3.3V)", to_pin: "3V3", color: "#ef4444", instruction: "Voice VCC" },
          { step: "4", accessory: "WT588F02B-8S Voice Module", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "Voice GND" },
          { step: "5", accessory: "20mm 8Ω 0.5W Mylar Speaker", from_pin: "SPK+", to_pin: "SPK_OUT", color: "#f97316", instruction: "Speaker +" },
          { step: "6", accessory: "20mm 8Ω 0.5W Mylar Speaker", from_pin: "SPK-", to_pin: "GND", color: "#334155", instruction: "Speaker -" },
          { step: "7", accessory: "2x CR2032 Holder (UL 4200A)", from_pin: "+3.0V", to_pin: "3V3", color: "#ef4444", instruction: "Coin cell +" },
          { step: "8", accessory: "2x CR2032 Holder (UL 4200A)", from_pin: "GND", to_pin: "GND", color: "#334155", instruction: "Coin cell -" },
          { step: "9", accessory: "Braided Steel Tag Cable Loop", from_pin: "Mount", to_pin: "GND", color: "#94a3b8", instruction: "Loop anchor" },
        ],
      },
      created_at: 1,
      updated_at: 2,
    };

    const bomA = buildMaterializedBomItems(proUnitA, SAMPLE_CATALOG, SAMPLE_ENVELOPE, {
      id: 201, name: "unit-a.stl", kind: "stl", mime: "model/stl", size: 12000, sha256: "a",
    }, { prefix: "A", xOffsetMm: -65 });
    const bomB = buildMaterializedBomItems(proUnitB, SAMPLE_CATALOG, SAMPLE_ENVELOPE, {
      id: 202, name: "unit-b.stl", kind: "stl", mime: "model/stl", size: 12000, sha256: "b",
    }, { prefix: "B", xOffsetMm: 65 });
    const wiresA = buildMaterializedWireItems(proUnitA, "A", SAMPLE_CATALOG);
    const wiresB = buildMaterializedWireItems(proUnitB, "B", SAMPLE_CATALOG);

    expect(wiresA.find((w) => w.data.to === "A-M2" && w.data.netClass === "audio")?.data).toMatchObject({
      from: "A-M1", fromPin: "+", to: "A-M2", toPin: "+",
    });
    expect(wiresB.find((w) => w.data.to === "B-M2" && w.data.netClass === "audio")?.data).toMatchObject({
      from: "B-M1", fromPin: "SPK+", to: "B-M2", toPin: "+",
    });

    const toItems = (rows: typeof bomA): Item[] =>
      rows.map((r, idx) => ({
        id: idx + 1,
        projectId: "baggage-claims",
        section: r.section,
        title: r.title,
        body: r.body,
        data: r.data,
        status: r.status,
        sort: idx + 1,
      }));

    const partsItems = toItems([...bomA, ...bomB]);
    const wireItems = toItems([...wiresA, ...wiresB]).map((w, idx) => ({ ...w, id: 100 + idx }));
    const erc = ercSummary({ parts: partsItems, wires: wireItems, pins: [] }, { projectId: "baggage-claims" });
    expect(erc.errors).toBe(0);
    expect(erc.ok).toBe(true);

    const readiness = evaluateAssemblyReadiness({
      productType: "electronics",
      items: [...partsItems, ...wireItems],
      facts: { erc },
    });
    expect(readiness.canGenerate).toBe(true);
    expect(readiness.unitIds).toEqual(["A", "B"]);
  });
});
