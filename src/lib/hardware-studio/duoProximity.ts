import type { BoardId, MicrobitProject } from "./api";

/** Hysteresis phase of the Baggage Claims Pro Duo BLE 5.0 proximity link. */
export type DuoProximityPhase = "OUT_OF_RANGE" | "HYSTERESIS_HOLD" | "TRIGGERED" | "COOLDOWN";

/** Protocol trigger parameters read from `device_link_protocol.trigger_rules`. */
export interface DuoTriggerRules {
  triggerRssiDbm: number;
  rearmRssiDbm: number;
  cooldownS: number;
}

/** Stateful proximity + hysteresis record for the Dual-Unit BLE interaction engine. */
export interface DuoProximityState {
  phase: DuoProximityPhase;
  armed: boolean;
  rssiDbm: number;
  lastTriggeredMs: number | null;
  sequence: number;
}

/** Baggage trauma event descriptor shared between 3D canvas animation and BLE packet encoder. */
export interface DuoTraumaEvent {
  id: string;
  label: string;
  bit: number;
  pulseKind: "shake" | "lift" | "tilt_left" | "tilt_right";
  lead: string;
  reply: string;
  punch: string;
}

/** Paired peer configuration rendered inside the unified `Hardware3DCanvas` scene. */
export interface PairedPeer3DConfig {
  peerProjectId: string;
  peerName: string;
  peerBoardId: BoardId;
  peerGlbUrl: string | null;
  peerColorHex?: string;
  distanceMeters: number;
  rssiDbm: number;
  phase: DuoProximityPhase;
  triggerRssiDbm: number;
  rearmRssiDbm: number;
  activeSpeaker: "unit_a" | "unit_b" | null;
  peerPulseNonce: number;
  peerPulseKind: "shake" | "lift" | "tilt_left" | "tilt_right";
}

export const DUO_TRAUMA_EVENTS: readonly DuoTraumaEvent[] = [
  {
    id: "drop",
    label: "Drop > 4G",
    bit: 0x01,
    pulseKind: "shake",
    lead: "Unit A: Did you just hear a tarmac luggage thud?",
    reply: "Unit B (Tag): OW! I felt that in my flip-flops.",
    punch: "Unit A: Stay strong little tag, baggage claim is ahead.",
  },
  {
    id: "carousel",
    label: "Carousel Spin",
    bit: 0x02,
    pulseKind: "tilt_right",
    lead: "Unit A: Hey Sidekick! Survived the checked bag carousel?",
    reply: "Unit B (Tag): Barely. My trauma mask has seen things.",
    punch: "Unit A: Carousel reunion complete — humans are waiting at Belt 4!",
  },
  {
    id: "cargo_dark",
    label: "Cargo Dark 2h+",
    bit: 0x04,
    pulseKind: "lift",
    lead: "Unit A: Cabin overhead check — you awake down in cargo?",
    reply: "Unit B (Tag): Hello? ...Anyone? *muffled robotic snore*",
    punch: "Unit A: Touchdown! Landing gear is out, wake up!",
  },
  {
    id: "inverted",
    label: "Inverted > 90°",
    bit: 0x08,
    pulseKind: "tilt_left",
    lead: "Unit A: Telemetry says someone stacked you upside down.",
    reply: "Unit B (Tag): I'm inverted. Somebody call Goose.",
    punch: "Unit A: Flipping your pride back upright now!",
  },
  {
    id: "low_batt",
    label: "Coin Cell Low",
    bit: 0x10,
    pulseKind: "shake",
    lead: "Unit A: Battery telemetry ping on CR2032 parallel bus.",
    reply: "Unit B (Tag): Running on supercap reserve — feed me fresh coin cells!",
    punch: "Unit A: Noted — logging refill alert in Builds.",
  },
] as const;

const MIN_SCENE_X = 9.2;
const MAX_SCENE_X = 24.0;
const MIN_DIST_M = 0.4;
const MAX_DIST_M = 16.0;

/**
 * Extracts BLE trigger/rearm/cooldown rules from a project's `device_link_protocol`,
 * falling back cleanly to Baggage Claims Pro Duo defaults (`-68 dBm`, `-82 dBm`, `30 s`).
 *
 * @param project - Active Hardware Studio project (optional).
 * @returns Validated trigger rules object.
 */
export function extractDuoTriggerRules(project: MicrobitProject | null | undefined): DuoTriggerRules {
  const pf = project?.product_family as Record<string, unknown> | null | undefined;
  const projProto = (project as unknown as Record<string, unknown> | null | undefined)?.device_link_protocol;
  const rawProto = (pf?.device_link_protocol ?? projProto) as Record<string, unknown> | undefined;
  const rawRules = rawProto?.trigger_rules as Record<string, unknown> | undefined;

  const triggerRssi = Number(rawRules?.trigger_rssi_dbm);
  const rearmRssi = Number(rawRules?.rearm_rssi_dbm);
  const cooldownS = Number(rawRules?.cooldown_s);

  return {
    triggerRssiDbm: Number.isFinite(triggerRssi) ? triggerRssi : -68,
    rearmRssiDbm: Number.isFinite(rearmRssi) ? rearmRssi : -82,
    cooldownS: Number.isFinite(cooldownS) && cooldownS >= 0 ? cooldownS : 30,
  };
}

/**
 * Computes simulated BLE 5.0 RSSI (dBm) from separation distance using log-distance path loss
 * anchored at `-58 dBm @ 1 m`.
 *
 * @param distanceMeters - Separation distance in meters.
 * @returns Rounded RSSI value in dBm.
 */
export function computeBleRssiDbm(distanceMeters: number): number {
  const clamped = Math.max(MIN_DIST_M, Math.min(20.0, distanceMeters));
  return Math.round(-58 - 20 * Math.log10(clamped));
}

/**
 * Converts physical separation distance (0.4..12 m) to compact Three.js scene X coordinate (9.2..24.0).
 * Ensures Unit A (`X=0`) and Unit B (`X>=9.2`) never visually overlap while fitting on the workbench.
 *
 * @param distanceMeters - Separation distance in meters.
 * @returns Three.js X offset in scene units (cm).
 */
export function distanceMetersToSceneX(distanceMeters: number): number {
  const clamped = Math.max(MIN_DIST_M, Math.min(MAX_DIST_M, distanceMeters));
  const t = (clamped - MIN_DIST_M) / (MAX_DIST_M - MIN_DIST_M);
  return Math.round((MIN_SCENE_X + t * (MAX_SCENE_X - MIN_SCENE_X)) * 100) / 100;
}

/**
 * Converts a Three.js scene X coordinate back to separation distance in meters (`0.4..12.0 m`).
 *
 * @param sceneX - Three.js X coordinate of the peer unit.
 * @returns Quantized separation distance in meters (0.1 m precision).
 */
export function sceneXToDistanceMeters(sceneX: number): number {
  const clampedX = Math.max(MIN_SCENE_X, Math.min(MAX_SCENE_X, sceneX));
  const t = (clampedX - MIN_SCENE_X) / (MAX_SCENE_X - MIN_SCENE_X);
  const meters = MIN_DIST_M + t * (MAX_DIST_M - MIN_DIST_M);
  return Math.round(meters * 10) / 10;
}

/**
 * Advances the BLE 5.0 hysteresis state machine when separation distance changes.
 * Prevents chatter by requiring separation back past `rearmRssiDbm` (or elapsed cooldown)
 * before triggering another reunion banter sequence.
 *
 * @param prev - Previous proximity state snapshot.
 * @param distanceMeters - Current separation in meters.
 * @param nowMs - Monotonic/epoch timestamp in milliseconds.
 * @param rules - Trigger, re-arm, and cooldown thresholds.
 * @returns Updated proximity state and whether a new trigger fired on this step.
 */
export function stepDuoProximityState(
  prev: DuoProximityState,
  distanceMeters: number,
  nowMs: number,
  rules: DuoTriggerRules
): { next: DuoProximityState; didTrigger: boolean } {
  const rssi = computeBleRssiDbm(distanceMeters);
  const cooldownMs = rules.cooldownS * 1000;
  const cooldownElapsed = prev.lastTriggeredMs === null || nowMs - prev.lastTriggeredMs >= cooldownMs;

  if (rssi >= rules.triggerRssiDbm) {
    if (prev.armed && cooldownElapsed) {
      return {
        didTrigger: true,
        next: {
          phase: "TRIGGERED",
          armed: false,
          rssiDbm: rssi,
          lastTriggeredMs: nowMs,
          sequence: prev.sequence + 1,
        },
      };
    }
    return {
      didTrigger: false,
      next: {
        ...prev,
        phase: prev.phase === "TRIGGERED" ? "TRIGGERED" : "COOLDOWN",
        rssiDbm: rssi,
      },
    };
  }

  if (rssi <= rules.rearmRssiDbm) {
    return {
      didTrigger: false,
      next: {
        ...prev,
        phase: "OUT_OF_RANGE",
        armed: true,
        rssiDbm: rssi,
      },
    };
  }

  return {
    didTrigger: false,
    next: {
      ...prev,
      phase: "HYSTERESIS_HOLD",
      rssiDbm: rssi,
    },
  };
}

/**
 * Encodes the 10-byte `0xFFFF` BLE Manufacturer Advertisement payload matching Pro Duo firmware.
 *
 * @param traumaMask - Active trauma bitmask (`0x01..0x1F`).
 * @param phase - Current BLE proximity phase.
 * @param gagIdx - Zero-based active trauma gag index.
 * @param seq - Rolling 16-bit sequence counter.
 * @returns Space-separated uppercase hex byte string.
 */
export function buildBleMfgPacketHex(
  traumaMask: number,
  phase: DuoProximityPhase,
  gagIdx: number,
  seq: number
): string {
  const stateByte = phase === "TRIGGERED" || phase === "COOLDOWN" ? "02" : "01";
  const gagVal = (gagIdx + 1) & 0xff;
  const maskVal = traumaMask & 0xff;
  const seqNum = (17 + seq) & 0xffff;
  const gagHex = gagVal.toString(16).padStart(2, "0").toUpperCase();
  const maskHex = maskVal.toString(16).padStart(2, "0").toUpperCase();
  const seqHi = ((seqNum >> 8) & 0xff).toString(16).padStart(2, "0").toUpperCase();
  const seqLo = (seqNum & 0xff).toString(16).padStart(2, "0").toUpperCase();
  const crcVal = (0x42 ^ maskVal ^ gagVal ^ (seqNum & 0xff)) & 0xff;
  const crcHex = crcVal.toString(16).padStart(2, "0").toUpperCase();
  return `BC 44 0A ${maskHex} ${stateByte} ${gagHex} ${seqHi} ${seqLo} 9F ${crcHex}`;
}

/**
 * Resolves 3-turn synchronized dialogue from `device_link_protocol.interaction_scripts`
 * when available, or returns the matching Luggage Trauma Gag turns.
 *
 * @param project - Active Hardware Studio project.
 * @param traumaIdx - Selected index into `DUO_TRAUMA_EVENTS`.
 * @returns Three structured spoken dialogue lines (`lead`, `reply`, `punch`).
 */
export function resolveDuoBanterTurns(
  project: MicrobitProject | null | undefined,
  traumaIdx: number
): { lead: string; reply: string; punch: string } {
  const fallback = DUO_TRAUMA_EVENTS[traumaIdx] ?? DUO_TRAUMA_EVENTS[1];
  if (traumaIdx !== 1) {
    return { lead: fallback.lead, reply: fallback.reply, punch: fallback.punch };
  }

  const pf = project?.product_family as Record<string, unknown> | null | undefined;
  const proto = pf?.device_link_protocol as Record<string, unknown> | undefined;
  const scripts = proto?.interaction_scripts as Array<Record<string, unknown>> | undefined;
  const turns = scripts?.[0]?.turns as Array<Record<string, unknown>> | undefined;
  if (turns && turns.length >= 2) {
    const t0 = String(turns[0]?.transcript ?? "").trim();
    const t1 = String(turns[1]?.transcript ?? "").trim();
    if (t0 && t1) {
      return {
        lead: `Unit A: ${t0}`,
        reply: `Unit B (Tag): ${t1}`,
        punch: fallback.punch,
      };
    }
  }
  return { lead: fallback.lead, reply: fallback.reply, punch: fallback.punch };
}
