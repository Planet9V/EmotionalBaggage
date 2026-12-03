import { describe, expect, it } from "vitest";
import {
  buildParametricFootprint,
  getHardwareFootprint,
  HARDWARE_FOOTPRINTS,
  RESISTOR_10K_BANDS,
  resolveFootprintId,
  resolvePinPad,
} from "./hardwareFootprints";

describe("canonical hardware footprints registry", () => {
  it("defines XIAO ESP32S3, MG24 Sense, and nRF52840 Sense with canonical axes and underside BAT pads", () => {
    for (const id of ["xiao_esp32s3", "xiao_mg24_sense", "xiao_nrf52840_sense"] as const) {
      const fp = HARDWARE_FOOTPRINTS[id];
      expect(fp).toBeDefined();
      expect(fp.dimsMm[0]).toBe(17.8);
      expect(fp.dimsMm[2]).toBe(21.0);
      expect(fp.usbEdge).toBe("-z");
      expect(fp.hasUndersidePads).toBe(true);
      expect(fp.backfeedWarning).toBe(true);

      // Left row D0..D6 at x = -7.62 mm
      for (let i = 0; i <= 6; i++) {
        const pad = fp.pins[`D${i}`];
        expect(pad).toBeDefined();
        expect(pad.localPosMm[0]).toBe(-7.62);
        expect(pad.side).toBe("top");
      }

      // Right row 5V, GND, 3V3, D10..D7 at x = +7.62 mm
      for (const name of ["5V", "GND", "3V3", "D10", "D9", "D8", "D7"]) {
        const pad = fp.pins[name];
        expect(pad).toBeDefined();
        expect(pad.localPosMm[0]).toBe(7.62);
        expect(pad.side).toBe("top");
      }

      // Underside LiPo pads
      expect(fp.pins["BAT+"]?.side).toBe("bottom");
      expect(fp.pins["BAT-"]?.side).toBe("bottom");
      expect(fp.pins["BAT+"]?.localPosMm[1]).toBeLessThan(0);
      expect(fp.pins["BAT-"]?.localPosMm[1]).toBeLessThan(0);

      // Alias lookups
      expect(resolvePinPad(fp, "3V")?.name).toBe("3V3");
      expect(resolvePinPad(fp, "SDA")?.name).toBe("D4");
    }
  });

  it("defines MAX98357A, FSR 408 + 10kΩ dual-band resistor, IMU, LiPo JST-PH, WT588F02B, 2×CR2032, and speakers", () => {
    const amp = HARDWARE_FOOTPRINTS.max98357a;
    expect(amp.dimsMm).toEqual([19.4, 3.2, 17.8]);
    expect(Object.keys(amp.pins)).toEqual(
      expect.arrayContaining(["LRC", "BCLK", "DIN", "GAIN", "SD", "GND", "Vin", "+", "-"])
    );
    expect(Math.abs(amp.pins["+"].localPosMm[0] - amp.pins["-"].localPosMm[0])).toBe(5.0);
    expect(resolvePinPad(amp, "SPK+")?.name).toBe("+");
    expect(resolvePinPad(amp, "VCC")?.name).toBe("Vin");

    const fsr = HARDWARE_FOOTPRINTS.fsr_408;
    expect(fsr.pins.TAB1).toBeDefined();
    expect(fsr.pins.TAB2).toBeDefined();
    expect(fsr.resistorBands?.nonPolarized).toBe(true);

    const res = HARDWARE_FOOTPRINTS.resistor_10k_axial;
    expect(res.resistorBands).toEqual(RESISTOR_10K_BANDS);
    expect(res.resistorBands?.fourBand.bands).toEqual(["Brown", "Black", "Orange", "Gold"]);
    expect(res.resistorBands?.fiveBand.bands).toEqual(["Brown", "Black", "Black", "Red", "Brown"]);
    expect(res.resistorBands?.nonPolarized).toBe(true);

    const imu = HARDWARE_FOOTPRINTS.lsm6ds3_imu;
    expect(imu.dimsMm).toEqual([20.0, 3.0, 16.0]);
    expect(imu.pins.SDA).toBeDefined();
    expect(imu.pins.SCL).toBeDefined();

    const lipo = HARDWARE_FOOTPRINTS.lipo_1000mah_jst_ph;
    expect(lipo.defaultConnection).toBe("jst-ph");
    expect(lipo.polarityWarning).toBe(true);
    expect(Math.abs(lipo.pins["+"].localPosMm[0] - lipo.pins["-"].localPosMm[0])).toBe(2.0);

    const voice = HARDWARE_FOOTPRINTS.wt588f02b_8s;
    expect(voice.pins["SPK+"]).toBeDefined();
    expect(voice.pins.BUSY).toBeDefined();

    const coin = HARDWARE_FOOTPRINTS.cr2032_dual_holder;
    expect(coin.requiresUl4200aScrew).toBe(true);
    expect(coin.polarityWarning).toBe(true);

    expect(HARDWARE_FOOTPRINTS.speaker_40mm.dimsMm[0]).toBe(40.0);
    expect(HARDWARE_FOOTPRINTS.speaker_20mm.dimsMm[0]).toBe(20.0);
  });

  it("infers canonical footprints from legacy rows and provides parametric fallback for unknown parts", () => {
    expect(resolveFootprintId({ hardwareStudioId: "A-xiao_esp32s3" })).toBe("xiao_esp32s3");
    expect(resolveFootprintId({ title: "[Unit B] Seeed Studio XIAO MG24 Sense" })).toBe("xiao_mg24_sense");
    expect(resolveFootprintId({ libraryId: "max98357a-breakout" })).toBe("max98357a");
    expect(resolveFootprintId({ title: "Interlink FSR 408 Handle Strip" })).toBe("fsr_408");
    expect(resolveFootprintId({ title: "2xCR2032 Coin-Cell Battery Holder" })).toBe("cr2032_dual_holder");
    expect(resolveFootprintId({ title: "40mm 4Ω 3W Cavity Speaker" })).toBe("speaker_40mm");
    expect(resolveFootprintId({ title: "Custom Mystery Sensor Board" })).toBeNull();
    expect(getHardwareFootprint("xiao-esp32s3-ext-3v3")?.id).toBe("xiao_esp32s3");

    const fallback = buildParametricFootprint(
      "custom_sensor",
      "Custom Sensor",
      [24, 4, 18],
      ["VCC", "GND", "TX", "RX", "INT"]
    );
    expect(Object.keys(fallback.pins)).toHaveLength(5);
    for (const pad of Object.values(fallback.pins)) {
      expect(Math.abs(pad.localPosMm[0])).toBeLessThanOrEqual(12);
      expect(Math.abs(pad.localPosMm[2])).toBeLessThanOrEqual(9);
      expect(pad.side).toBe("top");
    }
  });
});
