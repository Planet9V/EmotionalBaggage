import { afterEach, describe, expect, it, vi } from "vitest";
import {
  API_BASE,
  getCadPreviewGlbUrl,
  getFirmwareBundleZipUrl,
  getMicrobitCatalog,
  getMountingTemplateSvgUrl,
  getProjectGerbersZipUrl,
  getProjectKicadPcbUrl,
  grantJitLease,
  normalizeBoardsMap,
  normalizeCatalogList,
  parseDesignFile,
  type BoardProfile,
} from "./api";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hardware-studio api", () => {
  it("normalizes array and dictionary catalog structures without runtime TypeErrors", async () => {
    const sampleBoard: BoardProfile = {
      id: "xiao_esp32s3",
      name: "Seeed XIAO ESP32S3",
      mcu: "ESP32-S3",
      logic_v: 3.3,
      has_5v_rail: true,
      language: "cpp",
      pins: [],
      sensors: [],
      wireless: ["BLE", "WiFi"],
    };

    expect(normalizeCatalogList(null)).toEqual([]);
    expect(normalizeCatalogList({ a: { id: "a" }, b: { id: "b" } })).toEqual([{ id: "a" }, { id: "b" }]);
    expect(normalizeBoardsMap([sampleBoard]).xiao_esp32s3?.name).toBe("Seeed XIAO ESP32S3");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          board: sampleBoard,
          boards: { xiao_esp32s3: sampleBoard },
          pins: [],
          accessories: {
            max98357a: {
              id: "max98357a",
              name: "MAX98357A",
              category: "audio",
              color_hex: "#f59e0b",
              allowed_signal_pins: ["D1"],
              default_pin: "D1",
              secondary_pin: "D2",
              needs_power: true,
              power_note: "5V VBAT",
              wires: [],
              summary: "I2S amp",
            },
          },
          templates: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const catalog = await getMicrobitCatalog();
    expect(fetchSpy).toHaveBeenCalledWith(
      `${API_BASE}/api/microbit/catalog`,
      expect.objectContaining({ credentials: "same-origin" })
    );
    expect(Array.isArray(catalog.accessories)).toBe(true);
    expect(catalog.accessories[0]?.id).toBe("max98357a");
    expect(catalog.boards?.xiao_esp32s3?.mcu).toBe("ESP32-S3");
  });

  it("builds same-origin proxy URLs for binary CAD, PCB, firmware, and drill templates", () => {
    expect(getCadPreviewGlbUrl("mb 1", 4, { plate: true, overhang: true })).toBe(
      `${API_BASE}/api/microbit/projects/mb%201/cad/preview.glb?rev=4&plate=true&overhang=true`
    );
    expect(getProjectGerbersZipUrl("mb_1")).toBe(`${API_BASE}/api/microbit/projects/mb_1/pcb/gerbers.zip`);
    expect(getProjectKicadPcbUrl("mb_1")).toBe(`${API_BASE}/api/microbit/projects/mb_1/pcb/kicad`);
    expect(getFirmwareBundleZipUrl("mb_1")).toBe(`${API_BASE}/api/microbit/projects/mb_1/firmware/platformio.zip`);
    expect(getMountingTemplateSvgUrl("mb_1")).toBe(`${API_BASE}/api/microbit/projects/mb_1/prototype/template.svg`);
  });

  it("retries transient 503 responses and supports multipart FormData & policy lease POSTs", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            lease: {
              lease_id: "lease_1",
              actor: "human_operator",
              scope: "hardware:deploy",
              reason: "Flash unit",
              granted_at: "2026-12-02T00:00:00Z",
              expires_at: "2026-12-02T00:10:00Z",
              revoked: false,
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            blueprint: {
              family_name: "Pro Duo",
              source_filename: "spec.md",
              units: [],
              economics: [],
            },
          }),
          { status: 200 }
        )
      );

    const granted = await grantJitLease({ scope: "hardware:deploy", reason: "Flash unit" });
    expect(granted.lease.lease_id).toBe("lease_1");
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      `${API_BASE}/api/policy/leases`,
      expect.objectContaining({ method: "POST", credentials: "same-origin" })
    );

    const file = new File(["# Pro Duo"], "spec.md", { type: "text/markdown" });
    const parsed = await parseDesignFile(file, { use_ai: true, enrich_web: false });
    expect(parsed.blueprint.family_name).toBe("Pro Duo");
    expect(fetchSpy.mock.calls[2]?.[0]).toBe(`${API_BASE}/api/microbit/design/parse-file`);
    expect(fetchSpy.mock.calls[2]?.[1]?.body).toBeInstanceOf(FormData);
  });
});
