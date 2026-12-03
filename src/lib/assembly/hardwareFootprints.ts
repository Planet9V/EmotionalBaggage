/**
 * Canonical 1:1 mm physical equipment footprint registry for Guided Virtual Assembly.
 *
 * Uses Shipwright's Y-up scene coordinate system (`dimsMm = [widthX, heightY, depthZ]`):
 * - Top-down orthographic camera looks straight down `-Y` with `up = [0, 0, -1]`,
 *   so `-Z` is screen-UP (where the XIAO USB-C receptacle sits) and `+X` is screen-RIGHT.
 * - Every pad records exact local `[x, y, z]` coordinates in mm plus `side: "top" | "bottom"`
 *   so underside pads (`BAT+`, `BAT-`) trigger the `"FLIP BOARD — UNDERSIDE PADS"` inset.
 */
import type { NetClass } from "@/lib/domain/schemas";
import type {
  FootprintCategory,
  HardwareFootprint,
  PinPad3D,
  PinPadKind,
  ResistorBandSpec,
  TerminationKind,
  Vec3,
} from "./types";

/**
 * Dual color-band specification for the 10kΩ 1/4W axial voltage-divider resistor used with
 * the Interlink FSR 408 strip (covers both 5% 4-band tan and 1% 5-band blue kits).
 */
export const RESISTOR_10K_BANDS: ResistorBandSpec = {
  resistanceOhms: 10_000,
  label: "10kΩ",
  nonPolarized: true,
  fourBand: {
    bodyColorHex: "#d2b48c",
    tolerancePct: 5,
    bands: ["Brown", "Black", "Orange", "Gold"],
    bandHexes: ["#7b4b2a", "#18181b", "#e07b1a", "#d4af37"],
  },
  fiveBand: {
    bodyColorHex: "#3b82f6",
    tolerancePct: 1,
    bands: ["Brown", "Black", "Black", "Red", "Brown"],
    bandHexes: ["#7b4b2a", "#18181b", "#18181b", "#c0392b", "#7b4b2a"],
  },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function inferPinNetHint(name: string): NetClass | undefined {
  const n = name.trim().toLowerCase();
  if (/^(gnd|agnd|dgnd|vss|bat-|-)$/.test(n)) return "ground";
  if (/^(3v3|3v|5v|vin|vcc|vdd|vbat|bat\+|\+)$/.test(n)) return "power";
  if (/^(spk\+|spk-|lrc|bclk|din|dac_?[lr])$/.test(n)) return "audio";
  return "signal";
}

function makeXiaoPins(heightY: number): Record<string, PinPad3D> {
  const topY = round2(heightY / 2);
  const bottomY = round2(-heightY / 2);
  const leftNames = ["D0", "D1", "D2", "D3", "D4", "D5", "D6"] as const;
  const rightNames = ["5V", "GND", "3V3", "D10", "D9", "D8", "D7"] as const;
  const pins: Record<string, PinPad3D> = {};

  leftNames.forEach((name, idx) => {
    const z = round2((idx - 3) * 2.54);
    pins[name] = {
      name,
      silkLabel: name,
      localPosMm: [-7.62, topY, z],
      side: "top",
      padKind: "castellated",
      netHint: "signal",
    };
  });

  rightNames.forEach((name, idx) => {
    const z = round2((idx - 3) * 2.54);
    pins[name] = {
      name,
      silkLabel: name,
      localPosMm: [7.62, topY, z],
      side: "top",
      padKind: "castellated",
      netHint: inferPinNetHint(name),
      ...(name === "5V" ? { optional: true } : {}),
    };
  });

  // Real XIAO LiPo charge pads sit on the underside of the PCB near the USB-C end (-Z).
  pins["BAT+"] = {
    name: "BAT+",
    silkLabel: "BAT+",
    localPosMm: [-2.0, bottomY, -2.5],
    side: "bottom",
    padKind: "solder_pad",
    netHint: "power",
    optional: true,
  };
  pins["BAT-"] = {
    name: "BAT-",
    silkLabel: "BAT-",
    localPosMm: [2.0, bottomY, -2.5],
    side: "bottom",
    padKind: "solder_pad",
    netHint: "ground",
    optional: true,
  };

  return pins;
}

const XIAO_PIN_ALIASES: Record<string, string> = {
  "3V": "3V3",
  "3.3V": "3V3",
  VCC: "3V3",
  VBUS: "5V",
  A0: "D0",
  A1: "D1",
  A2: "D2",
  A3: "D3",
  SDA: "D4",
  SCL: "D5",
  TX: "D6",
  RX: "D7",
  SCK: "D8",
  MISO: "D9",
  MOSI: "D10",
  GPIO1: "D0",
  GPIO2: "D1",
  GPIO3: "D2",
  GPIO4: "D3",
  GPIO5: "D4",
  GPIO6: "D5",
  GPIO43: "D6",
  GPIO44: "D7",
  GPIO7: "D8",
  GPIO8: "D9",
  GPIO9: "D10",
  "VBAT+": "BAT+",
  "VBAT-": "BAT-",
  VBAT: "BAT+",
};

function makeLinearRow(
  names: readonly string[],
  opts: {
    pitch: number;
    axis: "x" | "z";
    at: number;
    y: number;
    padKind: PinPadKind;
    side?: "top" | "bottom";
  }
): Record<string, PinPad3D> {
  const out: Record<string, PinPad3D> = {};
  const n = names.length;
  names.forEach((name, idx) => {
    const along = round2((idx - (n - 1) / 2) * opts.pitch);
    const localPosMm: Vec3 =
      opts.axis === "x" ? [along, opts.y, opts.at] : [opts.at, opts.y, along];
    out[name] = {
      name,
      silkLabel: name,
      localPosMm,
      side: opts.side ?? "top",
      padKind: opts.padKind,
      netHint: inferPinNetHint(name),
    };
  });
  return out;
}

/**
 * Canonical registry of real hardware footprints with 1:1 mm pin coordinates.
 *
 * Keys are canonical footprint IDs; use `resolveFootprintId()` or `getHardwareFootprint()`
 * to look up by alias, board ID, Shipwright library ID, accessory ID, or part title.
 */
export const HARDWARE_FOOTPRINTS: Readonly<Record<string, HardwareFootprint>> = {
  xiao_esp32s3: {
    id: "xiao_esp32s3",
    label: "Seeed Studio XIAO ESP32S3",
    category: "mcu",
    dimsMm: [17.8, 7.2, 21.0],
    usbEdge: "-z",
    pcbColorHex: "#14161a",
    defaultConnection: "solder",
    pins: makeXiaoPins(7.2),
    pinAliases: XIAO_PIN_ALIASES,
    hasUndersidePads: true,
    backfeedWarning: true,
  },
  xiao_mg24_sense: {
    id: "xiao_mg24_sense",
    label: "Seeed Studio XIAO MG24 Sense",
    category: "mcu",
    dimsMm: [17.8, 4.6, 21.0],
    usbEdge: "-z",
    pcbColorHex: "#14161a",
    defaultConnection: "solder",
    pins: makeXiaoPins(4.6),
    pinAliases: XIAO_PIN_ALIASES,
    hasUndersidePads: true,
    backfeedWarning: true,
  },
  xiao_nrf52840_sense: {
    id: "xiao_nrf52840_sense",
    label: "Seeed Studio XIAO nRF52840 Sense",
    category: "mcu",
    dimsMm: [17.8, 4.6, 21.0],
    usbEdge: "-z",
    pcbColorHex: "#14161a",
    defaultConnection: "solder",
    pins: makeXiaoPins(4.6),
    pinAliases: XIAO_PIN_ALIASES,
    hasUndersidePads: true,
    backfeedWarning: true,
  },
  max98357a: {
    id: "max98357a",
    label: "MAX98357A Class-D I2S Amplifier",
    category: "amp",
    dimsMm: [19.4, 3.2, 17.8],
    pcbColorHex: "#1e3a8a",
    defaultConnection: "solder",
    pins: {
      ...makeLinearRow(["LRC", "BCLK", "DIN", "GAIN", "SD", "GND", "Vin"], {
        pitch: 2.54,
        axis: "x",
        at: -7.6,
        y: 1.6,
        padKind: "header",
      }),
      ...makeLinearRow(["+", "-"], {
        pitch: 5.0,
        axis: "x",
        at: 7.0,
        y: 1.6,
        padKind: "terminal",
      }),
    },
    pinAliases: {
      VIN: "Vin",
      VCC: "Vin",
      "3V3": "Vin",
      "3V": "Vin",
      "5V": "Vin",
      LRCK: "LRC",
      WS: "LRC",
      LRCLK: "LRC",
      "SPK+": "+",
      "SPK-": "-",
      OUTP: "+",
      OUTN: "-",
    },
  },
  fsr_408: {
    id: "fsr_408",
    label: "Interlink FSR 408 Strip",
    category: "sensor",
    dimsMm: [46.0, 1.8, 12.7],
    pcbColorHex: "#92400e",
    defaultConnection: "solder",
    pins: {
      TAB1: {
        name: "TAB1",
        silkLabel: "TAB1",
        localPosMm: [-21.5, 0.9, -2.54],
        side: "top",
        padKind: "tab",
        netHint: "power",
      },
      TAB2: {
        name: "TAB2",
        silkLabel: "TAB2",
        localPosMm: [-21.5, 0.9, 2.54],
        side: "top",
        padKind: "tab",
        netHint: "signal",
      },
    },
    pinAliases: {
      "1": "TAB1",
      "2": "TAB2",
      "3V": "TAB1",
      "3V3": "TAB1",
      VCC: "TAB1",
      SIG: "TAB2",
      OUT: "TAB2",
      ADC: "TAB2",
      GND: "TAB2",
    },
    resistorBands: RESISTOR_10K_BANDS,
  },
  resistor_10k_axial: {
    id: "resistor_10k_axial",
    label: "10kΩ 1/4W Axial Resistor",
    category: "resistor",
    dimsMm: [10.0, 2.5, 2.5],
    pcbColorHex: "#d2b48c",
    defaultConnection: "solder",
    pins: {
      "1": {
        name: "1",
        silkLabel: "1",
        localPosMm: [-5.0, 0, 0],
        side: "top",
        padKind: "axial_lead",
        netHint: "signal",
      },
      "2": {
        name: "2",
        silkLabel: "2",
        localPosMm: [5.0, 0, 0],
        side: "top",
        padKind: "axial_lead",
        netHint: "ground",
      },
    },
    pinAliases: {
      A: "1",
      B: "2",
      SIG: "1",
      GND: "2",
    },
    resistorBands: RESISTOR_10K_BANDS,
  },
  lsm6ds3_imu: {
    id: "lsm6ds3_imu",
    label: "LSM6DS3 6-Axis IMU Breakout",
    category: "imu",
    dimsMm: [20.0, 3.0, 16.0],
    pcbColorHex: "#1d4ed8",
    defaultConnection: "solder",
    pins: makeLinearRow(["VCC", "GND", "SDA", "SCL", "INT1", "INT2"], {
      pitch: 2.54,
      axis: "x",
      at: -6.5,
      y: 1.5,
      padKind: "header",
    }),
    pinAliases: {
      "3V3": "VCC",
      "3V": "VCC",
      VIN: "VCC",
      VDD: "VCC",
      INT: "INT1",
    },
  },
  lipo_1000mah_jst_ph: {
    id: "lipo_1000mah_jst_ph",
    label: "3.7V 1000mAh LiPo Battery (JST-PH 2.0mm)",
    category: "battery",
    dimsMm: [50.0, 6.0, 34.0],
    pcbColorHex: "#cbd5e1",
    defaultConnection: "jst-ph",
    pins: {
      "+": {
        name: "+",
        silkLabel: "+ (RED)",
        localPosMm: [-1.0, 0, -17.0],
        side: "top",
        padKind: "jst_ph",
        netHint: "power",
      },
      "-": {
        name: "-",
        silkLabel: "- (BLK)",
        localPosMm: [1.0, 0, -17.0],
        side: "top",
        padKind: "jst_ph",
        netHint: "ground",
      },
    },
    pinAliases: {
      "BAT+": "+",
      "BAT-": "-",
      "V+": "+",
      "V-": "-",
      VCC: "+",
      "3V3": "+",
      "3V": "+",
      GND: "-",
      RED: "+",
      BLACK: "-",
    },
    polarityWarning: true,
  },
  wt588f02b_8s: {
    id: "wt588f02b_8s",
    label: "WT588F02B-8S Voice Module",
    category: "audio_module",
    dimsMm: [18.0, 2.8, 15.0],
    pcbColorHex: "#0f766e",
    defaultConnection: "solder",
    pins: {
      ...makeLinearRow(["VCC", "GND", "TX", "RX", "BUSY"], {
        pitch: 2.54,
        axis: "x",
        at: -6.2,
        y: 1.4,
        padKind: "header",
      }),
      ...makeLinearRow(["SPK+", "SPK-"], {
        pitch: 5.0,
        axis: "x",
        at: 6.2,
        y: 1.4,
        padKind: "solder_pad",
      }),
    },
    pinAliases: {
      "3V3": "VCC",
      "3V": "VCC",
      DATA: "TX",
      SDA: "TX",
      CLK: "RX",
      SCL: "RX",
      SIG: "TX",
      "+": "SPK+",
      "-": "SPK-",
    },
  },
  cr2032_dual_holder: {
    id: "cr2032_dual_holder",
    label: "2×CR2032 Coin-Cell Holder (UL 4200A M2 Screw)",
    category: "battery",
    dimsMm: [46.0, 7.5, 24.0],
    pcbColorHex: "#18181b",
    defaultConnection: "solder",
    pins: {
      "+": {
        name: "+",
        silkLabel: "+",
        localPosMm: [-21.0, 0, 0],
        side: "top",
        padKind: "coin_lug",
        netHint: "power",
      },
      "-": {
        name: "-",
        silkLabel: "-",
        localPosMm: [21.0, 0, 0],
        side: "top",
        padKind: "coin_lug",
        netHint: "ground",
      },
    },
    pinAliases: {
      "BAT+": "+",
      "BAT-": "-",
      VCC: "+",
      "3V3": "+",
      "3V": "+",
      GND: "-",
    },
    requiresUl4200aScrew: true,
    polarityWarning: true,
  },
  speaker_40mm: {
    id: "speaker_40mm",
    label: "40mm 4Ω 3W Cavity Speaker",
    category: "speaker",
    dimsMm: [40.0, 8.0, 40.0],
    pcbColorHex: "#27272a",
    defaultConnection: "solder",
    pins: {
      "+": {
        name: "+",
        silkLabel: "+ (RED)",
        localPosMm: [-4.0, 0, 18.0],
        side: "top",
        padKind: "solder_pad",
        netHint: "audio",
      },
      "-": {
        name: "-",
        silkLabel: "- (BLK)",
        localPosMm: [4.0, 0, 18.0],
        side: "top",
        padKind: "solder_pad",
        netHint: "audio",
      },
    },
    pinAliases: {
      "SPK+": "+",
      "SPK-": "-",
      "1": "+",
      "2": "-",
      SIG: "+",
      GND: "-",
    },
  },
  speaker_20mm: {
    id: "speaker_20mm",
    label: "20mm 8Ω 0.5W Mylar Speaker",
    category: "speaker",
    dimsMm: [20.0, 4.5, 20.0],
    pcbColorHex: "#3f3f46",
    defaultConnection: "solder",
    pins: {
      "+": {
        name: "+",
        silkLabel: "+ (RED)",
        localPosMm: [-2.5, 0, 8.5],
        side: "top",
        padKind: "solder_pad",
        netHint: "audio",
      },
      "-": {
        name: "-",
        silkLabel: "- (BLK)",
        localPosMm: [2.5, 0, 8.5],
        side: "top",
        padKind: "solder_pad",
        netHint: "audio",
      },
    },
    pinAliases: {
      "SPK+": "+",
      "SPK-": "-",
      "1": "+",
      "2": "-",
      SIG: "+",
      GND: "-",
    },
  },
};

const FOOTPRINT_ALIAS_MAP: Record<string, string> = {
  "xiao-esp32s3-ext-3v3": "xiao_esp32s3",
  xiao_esp32s3_sense: "xiao_esp32s3",
  "xiao-esp32s3": "xiao_esp32s3",
  "xiao-mg24-sense": "xiao_mg24_sense",
  xiao_mg24: "xiao_mg24_sense",
  xiao_nrf52840: "xiao_nrf52840_sense",
  "xiao-nrf52840": "xiao_nrf52840_sense",
  "xiao-nrf52840-sense": "xiao_nrf52840_sense",
  "max98357a-breakout": "max98357a",
  bc_max98357a: "max98357a",
  bc_fsr_408_strip: "fsr_408",
  interlink_fsr_408: "fsr_408",
  "resistor-axial": "resistor_10k_axial",
  resistor_10k: "resistor_10k_axial",
  "10k_resistor": "resistor_10k_axial",
  lsm6ds3: "lsm6ds3_imu",
  "gy-521-mpu6050": "lsm6ds3_imu",
  "adafruit-mpu6050": "lsm6ds3_imu",
  lipo_3v7_1000mah: "lipo_1000mah_jst_ph",
  bc_lipo_1000mah: "lipo_1000mah_jst_ph",
  "jst-ph-2": "lipo_1000mah_jst_ph",
  wt588f02b: "wt588f02b_8s",
  bc_wt588f02b: "wt588f02b_8s",
  "2xcr2032": "cr2032_dual_holder",
  cr2032_holder: "cr2032_dual_holder",
  bc_cr2032_dual: "cr2032_dual_holder",
  bc_speaker_40mm: "speaker_40mm",
  speaker_40mm_4ohm_3w: "speaker_40mm",
  bc_speaker_20mm: "speaker_20mm",
  speaker_20mm_8ohm: "speaker_20mm",
  "speaker-small": "speaker_20mm",
};

/**
 * Retrieves a canonical `HardwareFootprint` by exact ID or known alias.
 *
 * @param id - Canonical footprint ID, Hardware Studio board/accessory ID, or Shipwright library ID.
 * @returns The matching `HardwareFootprint`, or `null` when unknown.
 */
export function getHardwareFootprint(id: string | null | undefined): HardwareFootprint | null {
  if (!id) return null;
  const key = id.trim().toLowerCase();
  if (HARDWARE_FOOTPRINTS[key]) return HARDWARE_FOOTPRINTS[key];
  const aliased = FOOTPRINT_ALIAS_MAP[key];
  if (aliased && HARDWARE_FOOTPRINTS[aliased]) return HARDWARE_FOOTPRINTS[aliased];
  return null;
}

/** Hints used to infer a canonical hardware footprint from a Shipwright BOM row. */
export interface FootprintInferenceHints {
  boardId?: string | null;
  libraryId?: string | null;
  accessoryId?: string | null;
  hardwareStudioId?: string | null;
  title?: string | null;
  body?: string | null;
  kind?: string | null;
  dimsMm?: Vec3 | null;
}

/**
 * Infers the best canonical `HardwareFootprint` ID from Shipwright BOM metadata,
 * including backward-compatible inference for legacy rows missing explicit `boardId`/`library`.
 *
 * @param hints - Identifiers, title, kind, and dimensions read from a part row.
 * @returns Canonical footprint ID, or `null` when parametric fallback should be used.
 */
export function resolveFootprintId(hints: FootprintInferenceHints): string | null {
  const directCandidates = [
    hints.boardId,
    hints.libraryId,
    hints.accessoryId,
    hints.hardwareStudioId?.replace(/^[A-Z]-/i, ""),
  ];
  for (const c of directCandidates) {
    const found = getHardwareFootprint(c);
    if (found) return found.id;
  }

  const hay = [hints.boardId, hints.libraryId, hints.accessoryId, hints.hardwareStudioId, hints.title, hints.body, hints.kind]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (!hay) return null;

  if (hay.includes("xiao")) {
    if (hay.includes("mg24")) return "xiao_mg24_sense";
    if (hay.includes("nrf52840") || hay.includes("nrf52")) return "xiao_nrf52840_sense";
    return "xiao_esp32s3";
  }
  if (hay.includes("max98357")) return "max98357a";
  if (hay.includes("fsr") && (hay.includes("408") || hay.includes("strip") || hay.includes("force") || hay.includes("squeeze"))) {
    return "fsr_408";
  }
  if ((hay.includes("10k") || hay.includes("10 k")) && (hay.includes("resistor") || hay.includes("divider") || hints.kind === "resistor")) {
    return "resistor_10k_axial";
  }
  if (hints.kind === "resistor") return "resistor_10k_axial";
  if (hay.includes("lsm6ds3") || hay.includes("mpu6050") || hay.includes("mpu-6050") || hay.includes("6-axis imu") || hay.includes("imu breakout")) {
    return "lsm6ds3_imu";
  }
  if (hay.includes("cr2032") || hay.includes("coin cell") || hay.includes("coin-cell")) {
    return "cr2032_dual_holder";
  }
  if (hay.includes("lipo") || hay.includes("li-po") || hay.includes("1000mah") || hay.includes("jst-ph") || hay.includes("jst ph")) {
    return "lipo_1000mah_jst_ph";
  }
  if (hay.includes("wt588f") || hay.includes("voice module")) {
    return "wt588f02b_8s";
  }
  if (hay.includes("speaker") || hints.kind === "speaker") {
    const maxDim = hints.dimsMm ? Math.max(hints.dimsMm[0], hints.dimsMm[2]) : 0;
    if (hay.includes("40mm") || hay.includes("40 mm") || hay.includes("3w") || maxDim >= 30) {
      return "speaker_40mm";
    }
    return "speaker_20mm";
  }

  return null;
}

/**
 * Looks up a single pin pad on a `HardwareFootprint` using exact match, case-insensitive match,
 * or alias resolution (e.g. `VCC -> Vin`, `3V -> 3V3`, `SPK+ -> +`).
 *
 * @param footprint - Canonical or parametric hardware footprint.
 * @param pinName - Pin label from a Shipwright wire or schematic pin row.
 * @returns Matching `PinPad3D`, or `null` if the pin does not exist on the footprint.
 */
export function resolvePinPad(footprint: HardwareFootprint, pinName: string): PinPad3D | null {
  const clean = pinName.trim();
  if (!clean) return null;
  if (footprint.pins[clean]) return footprint.pins[clean];

  const upper = clean.toUpperCase();
  if (footprint.pinAliases) {
    const aliasTarget = footprint.pinAliases[clean] ?? footprint.pinAliases[upper];
    if (aliasTarget && footprint.pins[aliasTarget]) return footprint.pins[aliasTarget];
  }

  for (const [k, pad] of Object.entries(footprint.pins)) {
    if (k.toUpperCase() === upper || pad.silkLabel.toUpperCase() === upper) {
      return pad;
    }
  }
  return null;
}

/**
 * Builds a deterministic parametric fallback footprint for any generic part not in `HARDWARE_FOOTPRINTS`.
 *
 * Distributes pins cleanly along the `-Z` edge (and `+Z` edge when more than 8 pins exist)
 * at up to `2.54 mm` pitch, clamped strictly inside the part's physical bounds.
 *
 * @param id - Stable identifier for the fallback footprint.
 * @param label - Human-readable part title.
 * @param dimsMm - Part dimensions `[widthX, heightY, depthZ]` in Y-up mm.
 * @param pinNames - Ordered list of pin names to place on the footprint.
 * @param options - Optional category, connection type, and PCB color override.
 * @returns A complete `HardwareFootprint` suitable for 3D rendering and wire routing.
 */
export function buildParametricFootprint(
  id: string,
  label: string,
  dimsMm: Vec3,
  pinNames: readonly string[],
  options?: {
    category?: FootprintCategory;
    defaultConnection?: TerminationKind;
    pcbColorHex?: string;
  }
): HardwareFootprint {
  const w = Math.max(4, Number.isFinite(dimsMm[0]) ? dimsMm[0] : 20);
  const h = Math.max(1.6, Number.isFinite(dimsMm[1]) ? dimsMm[1] : 4);
  const d = Math.max(4, Number.isFinite(dimsMm[2]) ? dimsMm[2] : 16);
  const uniqueNames = [...new Set(pinNames.map((p) => p.trim()).filter(Boolean))];
  const names = uniqueNames.length > 0 ? uniqueNames : ["VCC", "GND", "SIG"];
  const pins: Record<string, PinPad3D> = {};

  const topY = round2(h / 2);
  const zInset = round2(Math.max(1, d / 2 - 1.4));
  const halfRow = names.length > 8 ? Math.ceil(names.length / 2) : names.length;
  const rows: Array<{ list: string[]; z: number }> =
    names.length > 8
      ? [
          { list: names.slice(0, halfRow), z: -zInset },
          { list: names.slice(halfRow), z: zInset },
        ]
      : [{ list: names, z: -zInset }];

  for (const r of rows) {
    const usableW = Math.max(2, w - 2.4);
    const pitch = r.list.length > 1 ? Math.min(2.54, usableW / (r.list.length - 1)) : 0;
    r.list.forEach((name, idx) => {
      const x = r.list.length > 1 ? round2((idx - (r.list.length - 1) / 2) * pitch) : 0;
      pins[name] = {
        name,
        silkLabel: name,
        localPosMm: [x, topY, r.z],
        side: "top",
        padKind: "generic",
        netHint: inferPinNetHint(name),
      };
    });
  }

  return {
    id,
    label,
    category: options?.category ?? "generic",
    dimsMm: [round2(w), round2(h), round2(d)],
    pcbColorHex: options?.pcbColorHex ?? "#1e293b",
    defaultConnection: options?.defaultConnection ?? "solder",
    pins,
  };
}
