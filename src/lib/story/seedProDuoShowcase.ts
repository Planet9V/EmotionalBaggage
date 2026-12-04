/**
 * Idempotent boot-time upgrade of the seeded example concept (`baggage-claims`) into the
 * unified Baggage Claims Pro Duo (Unit A + Unit B) flagship showcase across Stages 01–07.
 *
 * Uses a PostgreSQL advisory transaction lock and one-time event marker (`seed.pro_duo_showcase_v3`)
 * so both fresh installs and existing Railway databases receive all 14 BOM parts, 26 0-ERC wiring
 * connections, zero-collision Unit A + Unit B STL/3MF CAD files, 7 enclosure renders, complete
 * Stage 01–07 Pro Duo content, bidirectional traceability links, and `assembly.ready`.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import { logEventIn } from "@/lib/db";
import { authoredEnclosure } from "@/lib/enclosure/authored";
import { sha256 } from "@/lib/hash";
import { SEED_PROJECT } from "@/lib/seed";
import { SOURCES_STORE, STORY_STORE, storyPart, type StoryPartKey } from "./parts";
import {
  PRO_DUO_BRIEF_UPDATES,
  PRO_DUO_STORY_UPDATES,
  PRO_DUO_SUPPLIER_MAP,
  PRO_DUO_TRACE_LINKS,
  getAllProDuoStageRows,
  type ProDuoSeedRow,
} from "./proDuoContent";

export const PRO_DUO_CONCEPT_NAME = "Baggage Claims Pro Duo (Unit A + Unit B)";
export const PRO_DUO_ONE_LINER =
  "A motion- and grip-reactive audio Pro Duo: Carry-On Pro handle pod (Unit A) and Baggage Tag Sidekick (Unit B) that swap heckling banter over BLE 5.0.";
export const PRO_DUO_SHOWCASE_EVENT = "seed.pro_duo_showcase_v5";

const PRO_DUO_ASSETS_DIR = join("seed", "concepts", "baggage-claims", "pro-duo");

interface AssetSpec {
  file: string;
  kind: "upload" | "stl" | "3mf";
  mime: string;
  sourceKind: "image" | "other";
  description: string;
}

const PRO_DUO_ASSETS: readonly AssetSpec[] = [
  {
    file: "carryon_pro_hero.png",
    kind: "upload",
    mime: "image/png",
    sourceKind: "image",
    description: "Unit A: Carry-On Pro Handle Pod — Heritage Saddle & Charcoal Hero render.",
  },
  {
    file: "carryon_pro_underside.png",
    kind: "upload",
    mime: "image/png",
    sourceKind: "image",
    description: "Unit A: Underside Telescoping Handle Saddle & FSR Grip Channel render.",
  },
  {
    file: "baggage-claims-pro-duo-unit-a-carry-on-pro-enclosure.stl",
    kind: "stl",
    mime: "model/stl",
    sourceKind: "other",
    description: "Watertight Unit A Carry-On Pro enclosure STL (96 × 50 × 30 mm, 0 collisions).",
  },
  {
    file: "baggage-claims-pro-duo-unit-a-carry-on-pro-snapmaker-u1.3mf",
    kind: "3mf",
    mime: "model/3mf",
    sourceKind: "other",
    description: "Snapmaker U1 multi-toolhead 3MF plate for Unit A Carry-On Pro.",
  },
  {
    file: "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-enclosure.stl",
    kind: "stl",
    mime: "model/stl",
    sourceKind: "other",
    description: "Watertight Unit B Baggage Tag Sidekick enclosure STL (62 × 92 × 12.8 mm, 0 collisions).",
  },
  {
    file: "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-snapmaker-u1.3mf",
    kind: "3mf",
    mime: "model/3mf",
    sourceKind: "other",
    description: "Snapmaker U1 multi-toolhead 3MF plate for Unit B Baggage Tag Sidekick.",
  },
];

async function upsertProDuoAsset(
  c: PoolClient,
  projectId: string,
  spec: AssetSpec,
  bytes: Buffer
): Promise<number> {
  const digest = sha256(bytes);
  const existingFile = await c.query<{ id: number }>(
    `SELECT id FROM files WHERE project_id=$1 AND sha256=$2 ORDER BY id DESC LIMIT 1`,
    [projectId, digest]
  );

  let fileId: number;
  if (existingFile.rows.length > 0) {
    fileId = Number(existingFile.rows[0].id);
  } else {
    const inserted = await c.query<{ id: number }>(
      `INSERT INTO files (project_id, name, mime, kind, size, sha256, bytes, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [
        projectId,
        spec.file,
        spec.mime,
        spec.kind,
        bytes.length,
        digest,
        bytes,
        JSON.stringify({ seed: true, proDuoShowcase: true }),
      ]
    );
    fileId = Number(inserted.rows[0].id);
  }

  const sourceData = {
    kind: spec.sourceKind,
    fileId,
    fileName: spec.file,
    mime: spec.mime,
    size: bytes.length,
    origin: "Baggage Claims Pro Duo Showcase",
    proDuoShowcase: true,
  };

  const existingItem = await c.query<{ id: number }>(
    `SELECT id FROM items WHERE project_id=$1 AND section=$2 AND title=$3 ORDER BY id LIMIT 1`,
    [projectId, SOURCES_STORE, spec.file]
  );

  if (existingItem.rows.length > 0) {
    await c.query(
      `UPDATE items SET data = data || $2::jsonb, status='stored', updated_at=now() WHERE id=$1`,
      [existingItem.rows[0].id, JSON.stringify(sourceData)]
    );
  } else {
    await c.query(
      `INSERT INTO items (project_id, section, title, body, data, status, sort)
       VALUES ($1,$2,$3,$4,$5,'stored',(SELECT COALESCE(MAX(sort),0)+1 FROM items WHERE project_id=$1))`,
      [projectId, SOURCES_STORE, spec.file, spec.description, JSON.stringify(sourceData)]
    );
  }

  return fileId;
}

function buildProDuoBomRows(unitAStlId: number, unitBStlId: number) {
  const rows = [
    {
      section: "design/bom",
      title: "[Unit A] Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP)",
      body: "Espressif ESP32-S3R8 Dual-Core LX7 @ 240MHz (8MB Flash, 8MB PSRAM, Pre-Soldered X004IJNBVP) · Arduino C++ (.ino) · Wi-Fi 2.4 GHz/Bluetooth 5.0 LE (Mesh/Banter)",
      status: "in hand",
      data: {
        qty: 1,
        ref: "A-U1",
        line: 7.5,
        pins: ["D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "3V3", "5V", "GND"],
        source: "Hardware Studio Catalog",
        boardId: "xiao_esp32s3",
        library: "xiao-esp32s3-ext-3v3",
        geometry: { pos: [-65, 5.9, 0], size: [21, 11.8, 17.8], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "solder",
        unitPrefix: "A",
        hardwareStudioId: "A-xiao_esp32s3",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] MAX98357A 3.2W Class-D I2S Amp",
      body: "I2S Audio · 3.2W Class-D I2S mono audio amp (DIN=D3, BCLK=D1, LRC=D2, 2.7-5.5V). · 3.7V / ~180 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "A-M1",
        line: 5.95,
        pins: ["LRC", "BCLK", "DIN", "GAIN", "SD", "GND", "Vin", "+", "-"],
        source: "Adafruit / Amazon",
        boardId: "xiao_esp32s3",
        library: "max98357a-breakout",
        geometry: { pos: [-43.5, 3.6, -11], size: [19.4, 3.2, 17.8], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        currentMa: 180,
        connection: "solder",
        unitPrefix: "A",
        accessoryId: "bc_max98357a",
        hardwareStudioId: "A-att_8fdf37",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] 40mm 4Ω 3W Cavity Speaker",
      body: "Audio Out · 40mm 4-ohm 3W full-range enclosed cavity speaker driven from audio amp. · 3.7V / ~0 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "A-M2",
        line: 4,
        pins: ["+", "-"],
        source: "Amazon / DigiKey",
        boardId: "xiao_esp32s3",
        library: "speaker-small",
        geometry: { pos: [-89.9, 13.5, 0], size: [40, 18, 40], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "solder",
        unitPrefix: "A",
        accessoryId: "bc_speaker_40mm_3w",
        hardwareStudioId: "A-att_bb0412",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] Interlink FSR 408 Handle Strip",
      body: "Analog ADC · Luggage handle grip force strip with 10kΩ voltage divider on D0/A0. · 3.3V / ~2 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "A-M3",
        line: 3.99,
        pins: ["SIG", "VCC", "GND"],
        source: "Amazon / DigiKey",
        boardId: "xiao_esp32s3",
        geometry: { pos: [-44, 13.1, 0], size: [46, 1.8, 12.7], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        currentMa: 2,
        connection: "solder",
        unitPrefix: "A",
        accessoryId: "bc_fsr_408_strip",
        hardwareStudioId: "A-att_a10a83",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] LSM6DS3 6-Axis IMU Breakout",
      body: "I2C (0x6A) · 6-axis accelerometer & gyro over I2C (0x6A) for impact, drop & lift detection. · 3.3V / ~5 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "A-M4",
        line: 6,
        pins: ["SCL", "SDA", "VCC", "GND"],
        source: "Amazon / SparkFun",
        boardId: "xiao_esp32s3",
        geometry: { pos: [-43, 3.5, 11], size: [20, 3, 15], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        currentMa: 5,
        connection: "solder",
        unitPrefix: "A",
        accessoryId: "bc_lsm6ds3_imu",
        hardwareStudioId: "A-att_3bf4b7",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] 3.7V 1000mAh Li-Po (JST-PH)",
      body: "Power · Cabin-legal 3.7V 1000mAh Li-Po battery with JST-PH connector. · 3.7V / ~0 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "A-M5",
        line: 8.95,
        pins: ["+", "-"],
        source: "Adafruit / Amazon",
        boardId: "xiao_esp32s3",
        library: "battery-holder-18650",
        geometry: { pos: [-44.9, 19, 0], size: [50, 6, 34], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "jst-ph",
        unitPrefix: "A",
        accessoryId: "bc_lipo_1000mah_jst",
        hardwareStudioId: "A-att_2a0a9b",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] 10 kOhm FSR Divider Resistor + Handle Wrap Kit",
      body: "Mechanical · 10 kOhm pull-down divider for FSR 408 on D0 + neoprene handle wrap & 26 AWG wire. · 3.3V / ~0 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "A-M6",
        line: 6,
        pins: ["1", "2"],
        source: "Amazon / Hardware store",
        boardId: "xiao_esp32s3",
        library: "resistor-axial",
        geometry: { pos: [-27, 4, 0], size: [10, 4, 4], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        currentMa: 0.5,
        connection: "solder",
        unitPrefix: "A",
        accessoryId: "bc_resistor_10k_fsr_divider",
        hardwareStudioId: "A-att_fb5e50",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit A] Baggage Claims Pro Duo — Unit A: Carry-On Pro Enclosure",
      body: "Hardware Studio CSG case (96 × 50 × 30 mm, 26.9 g filament)",
      status: "to print",
      data: {
        qty: 1,
        ref: "A-ENC1",
        line: 0.7,
        pins: [],
        source: "Snapmaker U1 (4-toolhead)",
        boardId: "xiao_esp32s3",
        geometry: {
          pos: [-65, 15, 0],
          file: {
            id: unitAStlId,
            name: "baggage-claims-pro-duo-unit-a-carry-on-pro-enclosure.stl",
            scale: 1,
            format: "stl",
          },
          size: [96, 30, 50],
          basis: "doc",
          print: true,
          shape: "box",
          explode: [0, 35, 0],
          basisSource: "Hardware Studio CSG",
        },
        unitPrefix: "A",
        hardwareStudioId: "A-enclosure",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit B] Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE)",
      body: "Nordic nRF52840 ARM Cortex-M4F @ 64MHz + Onboard LSM6DS3TR-C IMU + PDM Mic · Arduino C++ (.ino) · Bluetooth 5.0 LE/NFC",
      status: "in hand",
      data: {
        qty: 1,
        ref: "B-U1",
        line: 9.9,
        pins: ["D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D10", "3V3", "5V", "GND"],
        source: "Hardware Studio Catalog",
        boardId: "xiao_nrf52840",
        geometry: { pos: [65, 3.6, 0], size: [21, 7.2, 17.8], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "solder",
        unitPrefix: "B",
        hardwareStudioId: "B-xiao_nrf52840",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit B] WT588F02B-8S Voice Module",
      body: "UART Serial · Compact flash voice prompt synthesizer driven via UART/One-Wire. · 3.3V / ~45 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "B-M1",
        line: 2.5,
        pins: ["TX", "RX", "VCC", "GND", "SPK+", "SPK-"],
        source: "DFRobot / Amazon",
        boardId: "xiao_nrf52840",
        geometry: { pos: [51, 3.5, -17], size: [18, 3, 14], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        currentMa: 45,
        connection: "solder",
        unitPrefix: "B",
        accessoryId: "bc_wt588f02b_voice",
        hardwareStudioId: "B-att_b60f03",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit B] 20mm 8Ω 0.5W Mylar Speaker",
      body: "Audio Out · Ultra-thin 20mm 8-ohm 0.5W speaker for compact voice tags. · 3.3V / ~0 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "B-M2",
        line: 1.5,
        pins: ["+", "-"],
        source: "Amazon / DigiKey",
        boardId: "xiao_nrf52840",
        library: "speaker-small",
        geometry: { pos: [79, 4.25, -20], size: [20, 4.5, 20], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "solder",
        unitPrefix: "B",
        accessoryId: "bc_speaker_20mm_05w",
        hardwareStudioId: "B-att_8d7326",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit B] 2x CR2032 Holder (UL 4200A)",
      body: "Power · Parallel 2xCR2032 pack (3.0V, 0.14g Li-metal < 0.3g IATA limit) w/ UL 4200A M2 captive screw. · 3.0V / ~0 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "B-M3",
        line: 2,
        pins: ["+", "-"],
        source: "Amazon / DigiKey",
        boardId: "xiao_nrf52840",
        library: "battery-holder-18650",
        geometry: { pos: [65, 5.25, 21], size: [42, 6.5, 22], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "solder",
        unitPrefix: "B",
        accessoryId: "bc_cr2032_dual_holder",
        hardwareStudioId: "B-att_daa019",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit B] Braided Steel Tag Cable Loop",
      body: "Mechanical · Stainless luggage-tag cable loop anchor requiring reinforced case eyelet. · 3.3V / ~0 mA component.",
      status: "to buy",
      data: {
        qty: 1,
        ref: "B-M4",
        line: 1,
        pins: ["Mount"],
        source: "Amazon",
        boardId: "xiao_nrf52840",
        geometry: { pos: [65, 5, -38], size: [12, 6, 10], basis: "library", shape: "box", explode: [0, 0, 0], basisSource: "Hardware Studio" },
        connection: "solder",
        unitPrefix: "B",
        accessoryId: "bc_steel_tag_cable",
        hardwareStudioId: "B-att_be4a50",
        hardwareStudioSource: true,
      },
    },
    {
      section: "design/bom",
      title: "[Unit B] Baggage Claims Pro Duo — Unit B: Baggage Tag Sidekick Enclosure",
      body: "Hardware Studio CSG case (62 × 92 × 12.8 mm, 21.7 g filament)",
      status: "to print",
      data: {
        qty: 1,
        ref: "B-ENC1",
        line: 0.56,
        pins: [],
        source: "Snapmaker U1 (4-toolhead)",
        boardId: "xiao_nrf52840",
        geometry: {
          pos: [65, 6.4, 0],
          file: {
            id: unitBStlId,
            name: "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-enclosure.stl",
            scale: 1,
            format: "stl",
          },
          size: [62, 12.8, 92],
          basis: "doc",
          print: true,
          shape: "box",
          explode: [0, 35, 0],
          basisSource: "Hardware Studio CSG",
        },
        unitPrefix: "B",
        hardwareStudioId: "B-enclosure",
        hardwareStudioSource: true,
      },
    },
  ];
  return rows.map((row) => {
    const ref = String((row.data as { ref?: string }).ref ?? "");
    const supplier = PRO_DUO_SUPPLIER_MAP[ref];
    return {
      ...row,
      data: {
        ...row.data,
        ...(ref ? { key: ref.toLowerCase() } : {}),
        ...(supplier ? { supplier } : {}),
      },
    };
  });
}

function buildProDuoWiringRows() {
  const rows: Array<{
    section: string;
    title: string;
    body: string;
    status: string;
    data: Record<string, unknown>;
  }> = [
      { section: "design/wiring", title: "A-U1 D1 → A-M1 BCLK", body: "Connect BCLK on MAX98357A 3.2W Class-D I2S Amp → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) D1", status: "to solder", data: { to: "A-M1", net: "D1_A-M1", from: "A-U1", order: 1, toPin: "BCLK", colour: "blue", boardId: "xiao_esp32s3", fromPin: "D1", netClass: "signal", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 D2 → A-M1 LRC", body: "Connect LRC / WS on MAX98357A 3.2W Class-D I2S Amp → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) D2", status: "to solder", data: { to: "A-M1", net: "D2_A-M1", from: "A-U1", order: 2, toPin: "LRC", colour: "purple", boardId: "xiao_esp32s3", fromPin: "D2", netClass: "signal", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 3V3 → A-M1 Vin", body: "Connect VIN (3.7V) on MAX98357A 3.2W Class-D I2S Amp → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) 3V3", status: "to solder", data: { to: "A-M1", net: "A_3V3", from: "A-U1", order: 3, toPin: "Vin", colour: "red", boardId: "xiao_esp32s3", fromPin: "3V3", netClass: "power", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 GND → A-M1 GND", body: "Connect GND on MAX98357A 3.2W Class-D I2S Amp → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) GND", status: "to solder", data: { to: "A-M1", net: "GND", from: "A-U1", order: 4, toPin: "GND", colour: "black", boardId: "xiao_esp32s3", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-M1 + → A-M2 +", body: "Connect MAX98357A Class-D Amp speaker output + to 40mm 4Ω 3W Cavity Speaker +", status: "to solder", data: { to: "A-M2", net: "A_SPK_POS", from: "A-M1", order: 5, toPin: "+", colour: "orange", boardId: "xiao_esp32s3", fromPin: "+", netClass: "audio", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-M1 - → A-M2 -", body: "Connect MAX98357A Class-D Amp speaker output - to 40mm 4Ω 3W Cavity Speaker -", status: "to solder", data: { to: "A-M2", net: "A_SPK_NEG", from: "A-M1", order: 6, toPin: "-", colour: "black", boardId: "xiao_esp32s3", fromPin: "-", netClass: "audio", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 D0 → A-M3 SIG", body: "Connect SIG on Interlink FSR 408 Handle Strip → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) D0", status: "to solder", data: { to: "A-M3", net: "D0_A-M3", from: "A-U1", order: 7, toPin: "SIG", colour: "yellow", boardId: "xiao_esp32s3", fromPin: "D0", netClass: "signal", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 3V3 → A-M3 VCC", body: "Connect VCC (3.3V) on Interlink FSR 408 Handle Strip → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) 3V3", status: "to solder", data: { to: "A-M3", net: "A_3V3", from: "A-U1", order: 8, toPin: "VCC", colour: "red", boardId: "xiao_esp32s3", fromPin: "3V3", netClass: "power", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 GND → A-M3 GND", body: "Connect GND on Interlink FSR 408 Handle Strip → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) GND", status: "to solder", data: { to: "A-M3", net: "GND", from: "A-U1", order: 9, toPin: "GND", colour: "black", boardId: "xiao_esp32s3", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 D4 → A-M4 SCL", body: "Connect SCL on LSM6DS3 6-Axis IMU Breakout → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) D4", status: "to solder", data: { to: "A-M4", net: "D4_A-M4", from: "A-U1", order: 10, toPin: "SCL", colour: "yellow", boardId: "xiao_esp32s3", fromPin: "D4", netClass: "signal", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 D5 → A-M4 SDA", body: "Connect SDA on LSM6DS3 6-Axis IMU Breakout → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) D5", status: "to solder", data: { to: "A-M4", net: "D5_A-M4", from: "A-U1", order: 11, toPin: "SDA", colour: "blue", boardId: "xiao_esp32s3", fromPin: "D5", netClass: "signal", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 3V3 → A-M4 VCC", body: "Connect VCC (3.3V) on LSM6DS3 6-Axis IMU Breakout → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) 3V3", status: "to solder", data: { to: "A-M4", net: "A_3V3", from: "A-U1", order: 12, toPin: "VCC", colour: "red", boardId: "xiao_esp32s3", fromPin: "3V3", netClass: "power", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 GND → A-M4 GND", body: "Connect GND on LSM6DS3 6-Axis IMU Breakout → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) GND", status: "to solder", data: { to: "A-M4", net: "GND", from: "A-U1", order: 13, toPin: "GND", colour: "black", boardId: "xiao_esp32s3", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 3V3 → A-M5 +", body: "Connect +3.7V on 3.7V 1000mAh Li-Po (JST-PH) → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) 3V3", status: "to solder", data: { to: "A-M5", net: "A_3V3", from: "A-U1", order: 14, toPin: "+", colour: "red", boardId: "xiao_esp32s3", fromPin: "3V3", netClass: "power", connection: "jst-ph", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 GND → A-M5 -", body: "Connect GND on 3.7V 1000mAh Li-Po (JST-PH) → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) GND", status: "to solder", data: { to: "A-M5", net: "GND", from: "A-U1", order: 15, toPin: "-", colour: "black", boardId: "xiao_esp32s3", fromPin: "GND", netClass: "ground", connection: "jst-ph", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 3V3 → A-M6 1", body: "Connect +3.3V on 10 kOhm FSR Divider Resistor + Handle Wrap Kit → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) 3V3", status: "to solder", data: { to: "A-M6", net: "A_3V3", from: "A-U1", order: 16, toPin: "1", colour: "red", boardId: "xiao_esp32s3", fromPin: "3V3", netClass: "power", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "A-U1 GND → A-M6 2", body: "Connect GND on 10 kOhm FSR Divider Resistor + Handle Wrap Kit → Seeed Studio XIAO ESP32S3 (Pre-Soldered X004IJNBVP) GND", status: "to solder", data: { to: "A-M6", net: "GND", from: "A-U1", order: 17, toPin: "2", colour: "black", boardId: "xiao_esp32s3", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "A", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 D6 → B-M1 TX", body: "Connect TX on WT588F02B-8S Voice Module → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) D6", status: "to solder", data: { to: "B-M1", net: "D6_B-M1", from: "B-U1", order: 18, toPin: "TX", colour: "blue", boardId: "xiao_nrf52840", fromPin: "D6", netClass: "signal", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 D7 → B-M1 RX", body: "Connect RX on WT588F02B-8S Voice Module → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) D7", status: "to solder", data: { to: "B-M1", net: "D7_B-M1", from: "B-U1", order: 19, toPin: "RX", colour: "yellow", boardId: "xiao_nrf52840", fromPin: "D7", netClass: "signal", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 3V3 → B-M1 VCC", body: "Connect VCC (3.3V) on WT588F02B-8S Voice Module → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) 3V3", status: "to solder", data: { to: "B-M1", net: "B_3V3", from: "B-U1", order: 20, toPin: "VCC", colour: "red", boardId: "xiao_nrf52840", fromPin: "3V3", netClass: "power", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 GND → B-M1 GND", body: "Connect GND on WT588F02B-8S Voice Module → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) GND", status: "to solder", data: { to: "B-M1", net: "GND", from: "B-U1", order: 21, toPin: "GND", colour: "black", boardId: "xiao_nrf52840", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-M1 SPK+ → B-M2 +", body: "Connect WT588F02B-8S Voice Module SPK+ to 20mm 8Ω 0.5W Mylar Speaker +", status: "to solder", data: { to: "B-M2", net: "B_SPK_POS", from: "B-M1", order: 22, toPin: "+", colour: "orange", boardId: "xiao_nrf52840", fromPin: "SPK+", netClass: "audio", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-M1 SPK- → B-M2 -", body: "Connect WT588F02B-8S Voice Module SPK- to 20mm 8Ω 0.5W Mylar Speaker -", status: "to solder", data: { to: "B-M2", net: "B_SPK_NEG", from: "B-M1", order: 23, toPin: "-", colour: "black", boardId: "xiao_nrf52840", fromPin: "SPK-", netClass: "audio", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 3V3 → B-M3 +", body: "Connect +3.0V on 2x CR2032 Holder (UL 4200A) → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) 3V3", status: "to solder", data: { to: "B-M3", net: "B_3V3", from: "B-U1", order: 24, toPin: "+", colour: "red", boardId: "xiao_nrf52840", fromPin: "3V3", netClass: "power", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 GND → B-M3 -", body: "Connect GND on 2x CR2032 Holder (UL 4200A) → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) GND", status: "to solder", data: { to: "B-M3", net: "GND", from: "B-U1", order: 25, toPin: "-", colour: "black", boardId: "xiao_nrf52840", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
      { section: "design/wiring", title: "B-U1 GND → B-M4 Mount", body: "Connect Mount on Braided Steel Tag Cable Loop → Seeed Studio XIAO nRF52840 Sense (3PCS · IMU + Mic + BLE) GND", status: "to solder", data: { to: "B-M4", net: "GND", from: "B-U1", order: 26, toPin: "Mount", colour: "grey", boardId: "xiao_nrf52840", fromPin: "GND", netClass: "ground", connection: "solder", unitPrefix: "B", hardwareStudioSource: true } },
    ];
  return rows;
}

function buildProDuoEnclosureRow() {
  const authored = authoredEnclosure.parse({
    name: "Baggage Claims Pro Duo — Unit A Handle Pod & Unit B Rev D Tag",
    size: [96, 50, 30],
    model: "baggage-claims-pro-duo-unit-a-carry-on-pro-enclosure.stl",
    printFiles: [
      "baggage-claims-pro-duo-unit-a-carry-on-pro-snapmaker-u1.3mf",
      "baggage-claims-pro-duo-unit-a-carry-on-pro-enclosure.stl",
      "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-snapmaker-u1.3mf",
      "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-enclosure.stl",
      "BaggageClaims_Tag_RevD_A_print_plate_PETG.3mf",
      "BaggageClaims_Tag_RevD_A_print_plate_TPU.3mf",
      "BaggageClaims_Tag_RevD_A_assembly.3mf",
    ],
    renders: [
      { file: "carryon_pro_hero.png", label: "Unit A: Carry-On Pro Handle Pod — Heritage Saddle & Charcoal Hero" },
      { file: "carryon_pro_underside.png", label: "Unit A: Underside Telescoping Handle Saddle & FSR Grip Channel" },
      { file: "BaggageClaims_Tag_RevD_A1_hero.jpg", label: "Unit B: Direction A1 Heritage Saddle — Hero" },
      { file: "BaggageClaims_Tag_RevD_A1_back.jpg", label: "Unit B: Direction A1 Heritage Saddle — Back & Tracker Door" },
      { file: "BaggageClaims_Tag_RevD_A1_on_handle.jpg", label: "Unit B: Scale on Luggage Handle" },
      { file: "BaggageClaims_Tag_RevD_A_exploded.jpg", label: "Unit B: Exploded View (Bayonet Doors & Speaker Chamber)" },
      { file: "BaggageClaims_Tag_RevD_A_dimensioned.jpg", label: "Unit B: Dimensioned Drawings (62 × 92 × 12.8 mm)" },
    ],
    documents: ["BaggageClaims_Tag_RevD_Design.md", "BaggageClaims_Tag_RevD_Engineering.md"],
    decision:
      "Ships Unit A Heritage Saddle Handle Pod (96 × 50 × 30 mm) + Unit B Rev D Heritage Saddle Tag (62 × 92 × 12.8 mm) inside one unified Pro Duo assembly.",
    checks: [
      { label: "Electrical rules check (ERC)", ok: true },
      { label: "3D collision clearance (0 collisions)", ok: true },
      { label: "Unit A outer dimensions 96 × 50 × 30 mm", ok: true },
      { label: "Unit B outer dimensions 62 × 92 × 12.8 mm", ok: true },
    ],
    checkedBy: "Hardware Studio CSG Kernel + Rev D DFM",
    designedBy: "Baggage Claims Pro Duo — Heritage Saddle Series",
  });

  return {
    section: "design/enclosure",
    title: authored.name,
    body: "Materialized directly from Hardware Studio CSG CAD.",
    status: "done",
    data: {
      enclosureSource: "authored",
      authored,
      hardwareStudioSource: true,
    },
  };
}

async function upsertSingleStageRow(c: PoolClient, projectId: string, row: ProDuoSeedRow): Promise<void> {
  const rowKey = typeof row.data.key === "string" ? row.data.key : null;
  const isBrandKit = row.section === "marketing/brand" && row.data.kind === "kit";

  let existingId: number | null = null;
  if (rowKey) {
    const found = await c.query<{ id: number }>(
      `SELECT id FROM items WHERE project_id=$1 AND section=$2 AND data->>'key'=$3 ORDER BY id LIMIT 1`,
      [projectId, row.section, rowKey]
    );
    if (found.rows.length > 0) existingId = Number(found.rows[0].id);
  } else if (isBrandKit) {
    const found = await c.query<{ id: number }>(
      `SELECT id FROM items WHERE project_id=$1 AND section=$2 AND data->>'kind'='kit' ORDER BY id LIMIT 1`,
      [projectId, row.section]
    );
    if (found.rows.length > 0) existingId = Number(found.rows[0].id);
  } else {
    const found = await c.query<{ id: number }>(
      `SELECT id FROM items WHERE project_id=$1 AND section=$2 AND title=$3 ORDER BY id LIMIT 1`,
      [projectId, row.section, row.title]
    );
    if (found.rows.length > 0) existingId = Number(found.rows[0].id);
  }

  const dataJson = JSON.stringify({ ...row.data, proDuoShowcase: true });
  if (existingId !== null) {
    await c.query(
      `UPDATE items SET title=$2, body=$3, data = COALESCE(data, '{}'::jsonb) || $4::jsonb, status=$5, updated_at=now() WHERE id=$1`,
      [existingId, row.title, row.body, dataJson, row.status]
    );
  } else {
    await c.query(
      `INSERT INTO items (project_id, section, title, body, data, status, sort)
       VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(sort),0)+1 FROM items WHERE project_id=$1))`,
      [projectId, row.section, row.title, row.body, dataJson, row.status]
    );
  }
}

async function wireProDuoTraceLinks(c: PoolClient, projectId: string): Promise<void> {
  const partReqs = new Map<string, string[]>();
  const testReqs = new Map<string, string[]>();

  for (const link of PRO_DUO_TRACE_LINKS) {
    const partKeys = link.partRefs.map((r) => r.toLowerCase());
    for (const pk of partKeys) {
      partReqs.set(pk, [...(partReqs.get(pk) ?? []), link.requirementKey]);
    }
    for (const tk of link.testKeys) {
      testReqs.set(tk, [...(testReqs.get(tk) ?? []), link.requirementKey]);
    }

    await c.query(
      `UPDATE items
       SET data = COALESCE(data, '{}'::jsonb) || jsonb_build_object('parts', $3::jsonb, 'tests', $4::jsonb),
           updated_at = now()
       WHERE project_id=$1 AND section='design/requirements' AND data->>'key'=$2`,
      [projectId, link.requirementKey, JSON.stringify(partKeys), JSON.stringify(link.testKeys)]
    );
  }

  for (const [ref, supplier] of Object.entries(PRO_DUO_SUPPLIER_MAP)) {
    const partKey = ref.toLowerCase();
    const reqs = [...new Set(partReqs.get(partKey) ?? [])];
    await c.query(
      `UPDATE items
       SET data = COALESCE(data, '{}'::jsonb) || jsonb_build_object('key', $3::text, 'supplier', $4::text, 'requirements', $5::jsonb),
           updated_at = now()
       WHERE project_id=$1 AND section='design/bom' AND data->>'ref'=$2`,
      [projectId, ref, partKey, supplier, JSON.stringify(reqs)]
    );
  }

  for (const [testKey, reqKeys] of testReqs.entries()) {
    await c.query(
      `UPDATE items
       SET data = COALESCE(data, '{}'::jsonb) || jsonb_build_object('requirements', $3::jsonb),
           updated_at = now()
       WHERE project_id=$1 AND section='prototype/tests' AND data->>'key'=$2`,
      [projectId, testKey, JSON.stringify([...new Set(reqKeys)])]
    );
  }
}

async function cleanupLegacyMk1SeedRows(c: PoolClient, projectId: string): Promise<void> {
  await c.query(
    `DELETE FROM items
     WHERE project_id=$1
       AND section IN (
         'design/requirements',
         'prototype/tests',
         'prototype/printing',
         'prototype/builds',
         'production/economics',
         'sales/listing',
         'sales/channels'
       )
       AND (
         data ? 'proposal'
         OR title LIKE 'Detect:%'
         OR title IN (
           'Governor',
           'Power',
           'Controls',
           'Enclosure',
           'Firmware sketch compiles',
           'Hinge clearance coupon',
           'Print-in-place clamshell',
           'Voice pack (DLC)',
           'Amazon listing not started',
           'Build guide — all 8 checks',
           'Drop',
           'Weigh-in',
           'Carry',
           'Idle',
           'Sleep current',
           'Own site',
           'Kickstarter',
           'TikTok Shop',
           'Amazon',
           'Airport gift-shop wholesale',
           'Amazon FBA',
           'Kickstarter early bird',
           'Kickstarter standard',
           'DTC site / TikTok Shop',
           'Wholesale (airport / gift retail)',
           '1 unit (prototype)',
           '100 units (first small run)',
           '1,000 units'
         )
       )
       AND COALESCE(data->>'proDuoShowcase', 'false') <> 'true'`,
    [projectId]
  );
}

/**
 * Upserts Stage 01–07 Pro Duo content (Concept Story, Brief, Press/FAQ, Requirements, Printing,
 * Assembly, Tests, Builds, Suppliers, Methods, Compliance, Economics, Batches, Brand Kit,
 * Positioning, Amazon Listing, Channels, Marketing copy) and bidirectional traceability links.
 *
 * @param c - Active PostgreSQL transaction client (never calls `q()` to avoid startup deadlocks).
 * @param projectId - Seeded Showcase project identifier (`baggage-claims`).
 */
export async function upsertProDuoStageRows(c: PoolClient, projectId: string): Promise<void> {
  await c.query(
    `UPDATE projects
     SET sales_regions = '["us","eu"]'::jsonb, updated_at=now()
     WHERE id=$1 AND (sales_regions IS NULL OR sales_regions = '[]'::jsonb)`,
    [projectId]
  );

  await cleanupLegacyMk1SeedRows(c, projectId);

  for (const [partKey, update] of Object.entries(PRO_DUO_STORY_UPDATES) as Array<
    [StoryPartKey, (typeof PRO_DUO_STORY_UPDATES)[StoryPartKey]]
  >) {
    const meta = storyPart(partKey);
    const title = meta?.heading ?? partKey;
    const found = await c.query<{ id: number }>(
      `SELECT id FROM items WHERE project_id=$1 AND section=$2 AND data->>'part'=$3 ORDER BY id LIMIT 1`,
      [projectId, STORY_STORE, partKey]
    );
    const patchData: Record<string, unknown> = {
      part: partKey,
      ...(update.position ? { position: update.position } : {}),
      ...(update.examples ? { examples: update.examples } : {}),
    };
    if (found.rows.length > 0) {
      await c.query(
        `UPDATE items
         SET title=$2, body=$3, data = COALESCE(data, '{}'::jsonb) || $4::jsonb, status='written', updated_at=now()
         WHERE id=$1`,
        [found.rows[0].id, title, update.body, JSON.stringify(patchData)]
      );
    } else {
      await c.query(
        `INSERT INTO items (project_id, section, title, body, data, status, sort)
         VALUES ($1,$2,$3,$4,$5,'written',(SELECT COALESCE(MAX(sort),0)+1 FROM items WHERE project_id=$1))`,
        [projectId, STORY_STORE, title, update.body, JSON.stringify(patchData)]
      );
    }
  }

  for (const briefUpdate of PRO_DUO_BRIEF_UPDATES) {
    await c.query(
      `UPDATE items SET body=$3, status=$4, updated_at=now()
       WHERE project_id=$1 AND section='concept/brief' AND title=$2`,
      [projectId, briefUpdate.title, briefUpdate.body, briefUpdate.status]
    );
  }

  for (const row of getAllProDuoStageRows()) {
    await upsertSingleStageRow(c, projectId, row);
  }

  await wireProDuoTraceLinks(c, projectId);
}

/**
 * Idempotently upgrades the `baggage-claims` concept to the Baggage Claims Pro Duo (Unit A + Unit B)
 * flagship showcase on startup, preserving any already-populated dual-unit Pro Duo edits.
 *
 * @param db - PostgreSQL owner connection pool.
 * @param root - Workspace root containing `seed/concepts/baggage-claims/pro-duo`.
 * @returns Upgrade summary (`upgraded`, `bomCount`, `wireCount`).
 */
export async function seedProDuoShowcase(
  db: Pool,
  root = process.cwd()
): Promise<{ upgraded: boolean; bomCount: number; wireCount: number }> {
  const id = SEED_PROJECT.id;
  if (!(await db.query("SELECT 1 FROM projects WHERE id=$1", [id])).rowCount) {
    return { upgraded: false, bomCount: 0, wireCount: 0 };
  }
  if (
    (await db.query("SELECT 1 FROM events WHERE project_id=$1 AND kind=$2", [id, PRO_DUO_SHOWCASE_EVENT])).rowCount
  ) {
    return { upgraded: false, bomCount: 0, wireCount: 0 };
  }

  const assetBytes = new Map<string, Buffer>();
  for (const spec of PRO_DUO_ASSETS) {
    const bytes = await readFile(join(root, PRO_DUO_ASSETS_DIR, spec.file));
    assetBytes.set(spec.file, bytes);
  }

  const c = await db.connect();
  let bomCount = 0;
  let wireCount = 0;

  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${PRO_DUO_SHOWCASE_EVENT}:${id}`]);
    if (
      (await c.query("SELECT 1 FROM events WHERE project_id=$1 AND kind=$2", [id, PRO_DUO_SHOWCASE_EVENT])).rowCount
    ) {
      await c.query("ROLLBACK");
      return { upgraded: false, bomCount: 0, wireCount: 0 };
    }

    const fileIds = new Map<string, number>();
    for (const spec of PRO_DUO_ASSETS) {
      const fid = await upsertProDuoAsset(c, id, spec, assetBytes.get(spec.file)!);
      fileIds.set(spec.file, fid);
    }

    await c.query(`UPDATE projects SET name=$2, one_liner=$3, updated_at=now() WHERE id=$1`, [
      id,
      PRO_DUO_CONCEPT_NAME,
      PRO_DUO_ONE_LINER,
    ]);

    // Determine whether design/bom + design/wiring already hold complete dual-unit Pro Duo data
    const existingBomRes = await c.query<{ ref: string | null }>(
      `SELECT data->>'ref' AS ref FROM items WHERE project_id=$1 AND section='design/bom'`,
      [id]
    );
    const existingWireRes = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM items WHERE project_id=$1 AND section='design/wiring'`,
      [id]
    );
    const legacySwappedRes = await c.query(
      `SELECT 1 FROM items
       WHERE project_id=$1 AND section='design/wiring'
         AND (data->>'toPin' = 'SPK_OUT' OR data->>'fromPin' = 'BCLK')
       LIMIT 1`,
      [id]
    );
    const refs = new Set(existingBomRes.rows.map((r) => String(r.ref ?? "")));
    const existingWires = Number(existingWireRes.rows[0]?.count ?? "0");
    const hasCompleteProDuo = refs.has("A-U1") && refs.has("B-U1") && existingBomRes.rows.length >= 12 && existingWires >= 20;
    const hasLegacySwappedWires = (legacySwappedRes.rowCount ?? 0) > 0;

    if (!hasCompleteProDuo || hasLegacySwappedWires) {
      const unitAStlId = fileIds.get("baggage-claims-pro-duo-unit-a-carry-on-pro-enclosure.stl")!;
      const unitBStlId = fileIds.get("baggage-claims-pro-duo-unit-b-baggage-tag-sideki-enclosure.stl")!;
      const bomRows = buildProDuoBomRows(unitAStlId, unitBStlId);
      const wireRows = buildProDuoWiringRows();
      const enclosureRow = buildProDuoEnclosureRow();

      await c.query(
        `DELETE FROM items WHERE project_id=$1 AND section IN ('design/bom','design/wiring','design/enclosure')`,
        [id]
      );

      let sort = 1;
      for (const row of [...bomRows, ...wireRows, enclosureRow]) {
        await c.query(
          `INSERT INTO items (project_id, section, title, body, data, status, sort)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, row.section, row.title, row.body, JSON.stringify(row.data), row.status, sort++]
        );
      }
      bomCount = bomRows.length;
      wireCount = wireRows.length;
    } else {
      bomCount = existingBomRes.rows.length;
      wireCount = existingWires;
    }

    // Align untouched legacy Concept Brief rows with the Pro Duo flagship
    await c.query(
      `UPDATE items SET body=$2, updated_at=now()
       WHERE project_id=$1 AND section='concept/brief' AND title='One-liner'
         AND body LIKE 'A $25 motion-reactive audio gadget%'`,
      [id, PRO_DUO_ONE_LINER]
    );
    await c.query(
      `UPDATE items SET body=$2, updated_at=now()
       WHERE project_id=$1 AND section='concept/brief' AND title='How it works'
         AND body LIKE 'ESP32-S3 with radios off%'`,
      [
        id,
        "Paired BLE 5.0 system: Unit A Carry-On Pro (XIAO ESP32S3 + MAX98357A 3.2W Class-D amp + 40mm 3W speaker + FSR 408 grip + LSM6DS3 IMU + 1000mAh Li-Po) scans & greets Unit B Baggage Tag Sidekick (XIAO nRF52840 Sense + WT588F02B-8S voice + 20mm speaker + IATA-compliant dual CR2032).",
      ]
    );

    // Upgrade Stage 01-07 content, Concept Story, Brand Kit, Compliance, Amazon Listing, and A-*/B-* Traceability
    await upsertProDuoStageRows(c, id);

    // Clear broken blank-stub hardware link (0 wires / <= 1 part) so Hardware Studio auto-heals to Unit A + Unit B
    await c.query(
      `DELETE FROM settings
       WHERE key=$1
         AND (
           COALESCE((value->'lastMaterializedSummary'->>'wireCount')::int, 0) = 0
           OR COALESCE((value->'lastMaterializedSummary'->>'bomCount')::int, 0) <= 1
         )`,
      [`twinscan.conceptLink.${id}`]
    );

    await logEventIn(
      c,
      id,
      PRO_DUO_SHOWCASE_EVENT,
      `Upgraded concept to ${PRO_DUO_CONCEPT_NAME} (${bomCount} BOM parts, ${wireCount} wires, Unit A + Unit B enclosures)`,
      { bomCount, wireCount, assets: PRO_DUO_ASSETS.map((a) => a.file) }
    );
    const hasAssemblyReady = await c.query(
      `SELECT 1 FROM events WHERE project_id=$1 AND kind='assembly.ready' LIMIT 1`,
      [id]
    );
    if (!hasAssemblyReady.rowCount) {
      await logEventIn(
        c,
        id,
        "assembly.ready",
        "Virtual Assembly video is ready to generate for 2 units",
        {
          trigger: PRO_DUO_SHOWCASE_EVENT,
          state: "ready",
          unitIds: ["unit_a", "unit_b"],
        }
      );
    }
    await c.query("COMMIT");
  } catch (err) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    c.release();
  }

  return { upgraded: true, bomCount, wireCount };
}
