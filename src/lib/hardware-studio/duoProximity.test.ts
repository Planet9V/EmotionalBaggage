import { describe, expect, it } from "vitest";
import {
  buildBleMfgPacketHex,
  computeBleRssiDbm,
  distanceMetersToSceneX,
  extractDuoTriggerRules,
  resolveDuoBanterTurns,
  sceneXToDistanceMeters,
  stepDuoProximityState,
  type DuoProximityState,
} from "./duoProximity";

describe("Pro Duo BLE proximity hysteresis engine", () => {
  it("computes log-distance RSSI and lossless workbench coordinate roundtrip", () => {
    expect(computeBleRssiDbm(1.0)).toBe(-58);
    expect(computeBleRssiDbm(3.16)).toBe(-68);
    expect(computeBleRssiDbm(12.0)).toBe(-80);

    for (const d of [0.5, 1.5, 3.2, 6.0, 12.0]) {
      const sx = distanceMetersToSceneX(d);
      expect(sx).toBeGreaterThanOrEqual(9.2);
      expect(sx).toBeLessThanOrEqual(24.0);
      expect(sceneXToDistanceMeters(sx)).toBeCloseTo(d, 0);
    }
  });

  it("enforces trigger (-68 dBm), cooldown, and re-arm hysteresis (-82 dBm)", () => {
    const rules = { triggerRssiDbm: -68, rearmRssiDbm: -82, cooldownS: 30 };
    const start: DuoProximityState = {
      phase: "OUT_OF_RANGE",
      armed: true,
      rssiDbm: -84,
      lastTriggeredMs: null,
      sequence: 0,
    };

    // Moving into trigger zone (1.5 m -> -62 dBm >= -68 dBm) fires once
    const step1 = stepDuoProximityState(start, 1.5, 10_000, rules);
    expect(step1.didTrigger).toBe(true);
    expect(step1.next.phase).toBe("TRIGGERED");
    expect(step1.next.armed).toBe(false);
    expect(step1.next.sequence).toBe(1);

    // Staying inside zone during cooldown does NOT re-trigger
    const step2 = stepDuoProximityState(step1.next, 1.2, 15_000, rules);
    expect(step2.didTrigger).toBe(false);
    expect(step2.next.phase).toBe("TRIGGERED");

    // Moving into middle band (6.0 m -> -74 dBm between -82 and -68) stays HYSTERESIS_HOLD & unarmed
    const step3 = stepDuoProximityState(step2.next, 6.0, 20_000, rules);
    expect(step3.didTrigger).toBe(false);
    expect(step3.next.phase).toBe("HYSTERESIS_HOLD");
    expect(step3.next.armed).toBe(false);

    // Moving past -82 dBm (16.0 m -> -82 dBm) re-arms
    const step4 = stepDuoProximityState(step3.next, 16.0, 25_000, rules);
    expect(step4.didTrigger).toBe(false);
    expect(step4.next.phase).toBe("OUT_OF_RANGE");
    expect(step4.next.armed).toBe(true);

    // Once cooldown elapsed AND re-armed, moving to 1.8 m triggers sequence #2
    const step5 = stepDuoProximityState(step4.next, 1.8, 50_000, rules);
    expect(step5.didTrigger).toBe(true);
    expect(step5.next.phase).toBe("TRIGGERED");
    expect(step5.next.sequence).toBe(2);
  });

  it("extracts rules, resolves interaction scripts, and builds valid 10B BLE frames", () => {
    const project = {
      id: "mb_a",
      name: "Unit A",
      description: "",
      attachments: [],
      code: "",
      wiring: { ok: true, conflicts: [], warnings: [], used_pins: [], wiring_steps: [] },
      created_at: 0,
      updated_at: 0,
      product_family: {
        family_id: "fam_1",
        family_name: "Pro Duo",
        unit_label: "Unit A",
        unit_index: 0,
        total_units: 2,
        device_link_protocol: {
          trigger_rules: { trigger_rssi_dbm: -66, rearm_rssi_dbm: -80, cooldown_s: 15 },
          interaction_scripts: [
            {
              id: "carousel_reunion",
              turns: [
                { transcript: "Hey Sidekick! Made it out of cargo?" },
                { transcript: "Bar codes bruised, spirit unbroken." },
              ],
            },
          ],
        },
      },
    } as unknown as Parameters<typeof extractDuoTriggerRules>[0];

    expect(extractDuoTriggerRules(project)).toEqual({
      triggerRssiDbm: -66,
      rearmRssiDbm: -80,
      cooldownS: 15,
    });

    const turns = resolveDuoBanterTurns(project, 1);
    expect(turns.lead).toContain("Hey Sidekick! Made it out of cargo?");
    expect(turns.reply).toContain("Bar codes bruised, spirit unbroken.");

    const hex = buildBleMfgPacketHex(0x02, "TRIGGERED", 1, 3);
    expect(hex.split(" ")).toHaveLength(10);
    expect(hex).toContain(" 02 02 ");
  });
});
