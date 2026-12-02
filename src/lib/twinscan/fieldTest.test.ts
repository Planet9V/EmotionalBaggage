import { describe, expect, it } from "vitest";
import {
  defaultDeviceLinkProtocol,
  detectTelemetryFormat,
  extractDeviceLinkProtocol,
  normalizeDeviceLinkProtocol,
  normalizeFieldTestEvidence,
  resolveVoiceoverCueUrl,
} from "./fieldTest";
import { HARDWARE_ENVELOPE_SCHEMA_VERSION, type HardwareEnvelopeV2, type TwinscanFieldTestResult } from "./client";

describe("Generalized Multi-Device Link Protocol helpers", () => {
  it("extracts schema-driven ESP-NOW / Thread protocols for arbitrary multi-unit IoT products", () => {
    const genericEnvelope: HardwareEnvelopeV2 = {
      schema_version: HARDWARE_ENVELOPE_SCHEMA_VERSION,
      family_id: "fam_coldchain",
      family_name: "Cold-Chain Vaccine Monitor Pair",
      revision: { seq: 1, sha256: "123", source: "twinscan" },
      decisions: [],
      units: [
        {
          unit_id: "gateway_1",
          project_id: "mb_gw_01",
          name: "Cooler Gateway",
          board_id: "xiao_esp32s3",
          product_family: {
            device_link_protocol: {
              protocol_name: "Cold-Chain ESP-NOW Link",
              transport: "esp_now",
              roles: [
                { unit_id: "gateway_1", label: "Cooler Gateway", role: "gateway", board_id: "xiao_esp32s3", scans: true, advertises: false },
                { unit_id: "probe_1", label: "Vial Temp Probe", role: "node", board_id: "xiao_nrf52840", scans: false, advertises: true },
              ],
              trigger_rules: {
                trigger_rssi_dbm: -72,
                rearm_rssi_dbm: -86,
                cooldown_s: 15,
                sensor_thresholds: { max_temp_c: 8.0, min_battery_v: 3.1 },
              },
              payload_schema: {
                manufacturer_id: "0x1234",
                ad_type: "0xFF",
                byte_length: 12,
                crc_mode: "crc16",
              },
              interaction_scripts: [
                {
                  id: "temp_alert",
                  name: "Excursion Alert Handshake",
                  trigger_event: "temp_high",
                  turns: [
                    { actor_unit_id: "probe_1", action: "emit_alert", cue_id: "intro", delay_ms: 0, transcript: "Temperature above 8C" },
                    { actor_unit_id: "gateway_1", action: "play_audio_cue", cue_id: "cue_scale_fat", delay_ms: 400, transcript: "Alert acknowledged" },
                  ],
                },
              ],
            },
          },
          bom: [],
          wiring: [],
          erc: { ok: true, conflicts: [], warnings: [] },
          mechanics: {
            printer_id: "snapmaker_u1",
            outer_dims_mm: [70, 50, 22],
            estimated_filament_g: 25,
            filament_cost_usd: 0.7,
            collision_count: 0,
            enclosure_config: {},
            cad_document: {},
            toolhead_map: {},
          },
          behavior: { sim_rules: [], code_sha256: "abc" },
          unit_cost_rollup: {
            prototype_bom_usd: 15,
            filament_cost_usd: 0.7,
            total_prototype_unit_usd: 15.7,
            fba_small_standard_compliant: true,
          },
        },
      ],
      economics: {
        total_prototype_cost_usd: 15.7,
        total_filament_g: 25,
        recommended_printer: "snapmaker_u1",
        sku_ladder: [],
      },
      claims: [],
    };

    const { protocol, hasExplicitProtocol } = extractDeviceLinkProtocol(genericEnvelope);
    expect(hasExplicitProtocol).toBe(true);
    expect(protocol.protocol_name).toBe("Cold-Chain ESP-NOW Link");
    expect(protocol.transport).toBe("esp_now");
    expect(protocol.roles).toHaveLength(2);
    expect(protocol.trigger_rules.trigger_rssi_dbm).toBe(-72);
    expect(protocol.trigger_rules.sensor_thresholds).toEqual({ max_temp_c: 8, min_battery_v: 3.1 });
    expect(protocol.payload_schema.crc_mode).toBe("crc16");
    expect(protocol.interaction_scripts[0]?.turns).toHaveLength(2);
  });

  it("synthesizes generic roles from envelope units when no explicit device_link_protocol is present", () => {
    const proto = normalizeDeviceLinkProtocol({ transport: "unknown_radio" });
    expect(proto.transport).toBe(defaultDeviceLinkProtocol().transport);

    const { protocol, hasExplicitProtocol } = extractDeviceLinkProtocol({
      schema_version: HARDWARE_ENVELOPE_SCHEMA_VERSION,
      family_id: "fam_agri",
      family_name: "Soil Sensor Mesh",
      revision: { seq: 1, sha256: "x", source: "twinscan" },
      decisions: [],
      units: [
        {
          unit_id: "hub",
          project_id: "mb_hub",
          name: "Field Hub",
          board_id: "xiao_esp32s3",
          product_family: {},
          bom: [],
          wiring: [],
          erc: { ok: true, conflicts: [], warnings: [] },
          mechanics: {
            printer_id: "snapmaker_u1",
            outer_dims_mm: [80, 60, 24],
            estimated_filament_g: 30,
            filament_cost_usd: 0.8,
            collision_count: 0,
            enclosure_config: {},
            cad_document: {},
            toolhead_map: {},
          },
          behavior: { sim_rules: [], code_sha256: "1" },
          unit_cost_rollup: {
            prototype_bom_usd: 20,
            filament_cost_usd: 0.8,
            total_prototype_unit_usd: 20.8,
            fba_small_standard_compliant: true,
          },
        },
        {
          unit_id: "node_a",
          project_id: "mb_node_a",
          name: "Moisture Stake",
          board_id: "xiao_nrf52840",
          product_family: {},
          bom: [],
          wiring: [],
          erc: { ok: true, conflicts: [], warnings: [] },
          mechanics: {
            printer_id: "snapmaker_u1",
            outer_dims_mm: [45, 30, 18],
            estimated_filament_g: 12,
            filament_cost_usd: 0.3,
            collision_count: 0,
            enclosure_config: {},
            cad_document: {},
            toolhead_map: {},
          },
          behavior: { sim_rules: [], code_sha256: "2" },
          unit_cost_rollup: {
            prototype_bom_usd: 11,
            filament_cost_usd: 0.3,
            total_prototype_unit_usd: 11.3,
            fba_small_standard_compliant: true,
          },
        },
      ],
      economics: {
        total_prototype_cost_usd: 32.1,
        total_filament_g: 42,
        recommended_printer: "snapmaker_u1",
        sku_ladder: [],
      },
      claims: [],
    });

    expect(hasExplicitProtocol).toBe(false);
    expect(protocol.roles.map((r) => r.unit_id)).toEqual(["hub", "node_a"]);
    expect(protocol.roles[0]?.role).toBe("central");
    expect(protocol.roles[1]?.role).toBe("peripheral");
  });

  it("maps valid Voiceovers Cast Studio cue IDs and rejects invalid slugs", () => {
    expect(resolveVoiceoverCueUrl("intro")).toEqual({ slug: "intro", url: "/api/voiceovers/intro" });
    expect(resolveVoiceoverCueUrl("cue_scale_fat")).toEqual({
      slug: "scale-fat",
      url: "/api/voiceovers/scale-fat",
    });
    expect(resolveVoiceoverCueUrl("../etc/passwd")).toBeNull();
    expect(resolveVoiceoverCueUrl("cue_with_three_parts_too_many")).toBeNull();
    expect(resolveVoiceoverCueUrl("")).toBeNull();
  });

  it("detects CSV, JSON, JSONL, and key=value WebSerial telemetry formats", () => {
    expect(detectTelemetryFormat("field_run.csv", "a,b\n1,2")).toBe("csv");
    expect(detectTelemetryFormat("capture.jsonl", '{"a":1}\n{"a":2}')).toBe("jsonl");
    expect(detectTelemetryFormat("capture.json", '[{"a":1}]')).toBe("json");
    expect(detectTelemetryFormat(null, "ts_ms=100 rssi=-66 vbat=3.9")).toBe("kv");
    expect(detectTelemetryFormat(null, '{"ts_ms":100}\n{"ts_ms":200}')).toBe("jsonl");
  });

  it("normalizes Hardware Engine evidence_items and checks into unified launch-gate rows", () => {
    const res: TwinscanFieldTestResult = {
      configured: true,
      ok: true,
      passed: false,
      project_id: "mb_1",
      summary: "FAIL (Battery Rail)",
      event_count: 4,
      metrics: { battery_min_v: 2.85 },
      checks: [
        { id: "battery_brownout", name: "Battery Rail & Brownout Margin", passed: false, actual: 2.85, expected: ">= 3.30V" },
      ],
      evidence_items: [
        {
          check_id: "battery_brownout",
          title: "Battery Rail & Brownout Margin",
          status: "fail",
          metric: 2.85,
          detail: "Voltage dipped below 3.30V floor",
        },
      ],
    };

    const rows = normalizeFieldTestEvidence(res);
    expect(rows).toEqual([
      {
        id: "battery_brownout",
        title: "Battery Rail & Brownout Margin",
        passed: false,
        measured: "2.85",
        expected: ">= 3.30V",
        detail: "Voltage dipped below 3.30V floor",
      },
    ]);
  });
});
