"use client";

/**
 * Dedicated Top-Down Translucent 3D Stage for Shipwright Virtual Assembly & Guided Wiring Studio.
 *
 * Uses an imperative `THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })`
 * with a true top-down `THREE.OrthographicCamera` (`up = [0, 0, -1]`) so the 2D video compositor
 * can safely blit every frame via `drawImage()` and `AssemblyVideoRecorder` can drive deterministic
 * frame-locked playback via `renderAtTime(timeSec)`.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { getHardwareFootprint, RESISTOR_10K_BANDS } from "@/lib/assembly/hardwareFootprints";
import { stepAtTime, type AssemblyPhase, type TimedTimeline } from "@/lib/assembly/timing";
import type {
  AssemblyPartSpec,
  AssemblyStepSpec,
  AssemblyUnitPlan,
  HardwareFootprint,
  PinPad3D,
  TerminationKind,
  Vec3,
  WireConnectStepSpec,
  WireSolderStepSpec,
} from "@/lib/assembly/types";
import type { ActivePinOverlay } from "./AssemblyVideoCompositor";

/** Enclosure translucency mode controlling shell visibility while keeping electronics 100% opaque. */
export type EnclosureViewMode = "xray" | "electronics" | "solid";

/** Top-down orthographic camera framing mode. */
export type AssemblyCameraMode = "guided" | "locked";

/** Snapshot emitted whenever a deterministic frame is rendered on the 3D stage. */
export interface AssemblyFrameSnapshot {
  timeSec: number;
  stepIndex: number;
  step: AssemblyStepSpec;
  u: number;
  phase: AssemblyPhase;
  activePinOverlays: ActivePinOverlay[];
}

/** Props accepted by `AssemblyVideoCanvas`. */
export interface AssemblyVideoCanvasProps {
  unit: AssemblyUnitPlan;
  timeline: TimedTimeline;
  timeSec: number;
  viewMode?: EnclosureViewMode;
  cameraMode?: AssemblyCameraMode;
  showCompletedWires?: boolean;
  className?: string;
  onReady?: () => void;
  onFrameRendered?: (snapshot: AssemblyFrameSnapshot) => void;
}

/** Imperative handle exposed via `ref` for scrubbing, recording, and keyframe export. */
export interface AssemblyVideoCanvasHandle {
  /** Deterministically updates all 5-phase animations and renders the 3D scene at `timeSec`. */
  renderAtTime: (timeSec: number) => AssemblyFrameSnapshot | null;
  /** Returns the underlying WebGL `<canvas>` element (`preserveDrawingBuffer: true`). */
  getWebGLCanvas: () => HTMLCanvasElement | null;
  /** Projects a 3D world point (mm, Y-up) into normalized `[0, 1]` screen coordinates. */
  projectWorldToScreen: (v3: Vec3) => { x: number; y: number; visible: boolean };
  /** Captures the current WebGL frame as a PNG data URL. */
  captureKeyframeDataUrl: () => string | null;
  /** Returns active projected pin callout overlays from the most recently rendered frame. */
  getActivePinOverlays: () => ActivePinOverlay[];
}

const PLUG_TERMINATIONS = new Set<TerminationKind>(["jst-ph", "jst-xh", "dupont", "molex-kk"]);
const CAMERA_HEIGHT_MM = 260;
const OVERVIEW_STEPS = new Set<AssemblyStepSpec["kind"]>(["prep", "check_power", "close_enclosure"]);

interface WireActor {
  stepIndex: number;
  step: WireSolderStepSpec | WireConnectStepSpec;
  group: THREE.Group;
  tubeMesh: THREE.Mesh;
  tubeMaterial: THREE.MeshStandardMaterial;
  totalIndexCount: number;
  curve: THREE.CatmullRomCurve3;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTip: THREE.Object3D;
  toTip: THREE.Object3D;
  fromMeniscus: THREE.Mesh;
  toMeniscus: THREE.Mesh;
  fromConnector: THREE.Group | null;
  toConnector: THREE.Group | null;
}

interface PartActor {
  part: AssemblyPartSpec;
  group: THREE.Group;
  basePos: THREE.Vector3;
  placedAtStepIndex: number;
  highlightRing: THREE.Mesh;
  highlightMat: THREE.MeshBasicMaterial;
}

interface EnclosureActor {
  root: THREE.Group;
  baseGroup: THREE.Group;
  lidGroup: THREE.Group;
  fasteners: THREE.Mesh[];
  shellMaterials: THREE.MeshPhysicalMaterial[];
  edgeMaterials: THREE.LineBasicMaterial[];
  lidBaseY: number;
}

interface StageResources {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  unitRoot: THREE.Group;
  enclosure: EnclosureActor;
  partsByRef: Map<string, PartActor>;
  wiresByStepIndex: Map<number, WireActor>;
  fromHalo: THREE.Mesh;
  fromHaloMat: THREE.MeshBasicMaterial;
  toHalo: THREE.Mesh;
  toHaloMat: THREE.MeshBasicMaterial;
  solderIron: THREE.Group;
  moltenGlowFrom: THREE.Mesh;
  moltenGlowFromMat: THREE.MeshBasicMaterial;
  moltenGlowTo: THREE.Mesh;
  moltenGlowToMat: THREE.MeshBasicMaterial;
  clickRing: THREE.Mesh;
  clickRingMat: THREE.MeshBasicMaterial;
  continuityPulse: THREE.Mesh;
  continuityPulseMat: THREE.MeshBasicMaterial;
  verifyRingFrom: THREE.Mesh;
  verifyRingTo: THREE.Mesh;
  tempVec: THREE.Vector3;
  tempVec2: THREE.Vector3;
  baseHalfWidth: number;
  baseHalfHeight: number;
  overviewCenter: THREE.Vector3;
  lastOverlays: ActivePinOverlay[];
  disposables: Array<{ dispose: () => void }>;
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

async function fetchArrayBufferWithRetry(url: string, attempts = 3): Promise<ArrayBuffer> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading ${url}`);
      }
      return await res.arrayBuffer();
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }
  throw lastError;
}

function createConcaveMeniscusGeometry(): THREE.LatheGeometry {
  // Concave solder fillet cone profile (mm) rotated around Y.
  const pts = [
    new THREE.Vector2(0.05, 0.0),
    new THREE.Vector2(1.05, 0.0),
    new THREE.Vector2(0.82, 0.22),
    new THREE.Vector2(0.55, 0.55),
    new THREE.Vector2(0.36, 0.92),
    new THREE.Vector2(0.18, 1.15),
    new THREE.Vector2(0.02, 1.2),
  ];
  return new THREE.LatheGeometry(pts, 20);
}

function createPartSilkscreenTexture(
  part: AssemblyPartSpec,
  footprint: HardwareFootprint | null
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const texW = 512;
  const aspect = Math.max(0.35, Math.min(3.2, part.dimsMm[2] / Math.max(1, part.dimsMm[0])));
  const texH = Math.max(256, Math.min(1024, Math.round(texW * aspect)));
  canvas.width = texW;
  canvas.height = texH;

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const baseHex = footprint?.pcbColorHex ?? "#1e293b";
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, texW, texH);

  // Subtle soldermask trace sheen & border silkscreen.
  ctx.strokeStyle = "rgba(248, 250, 252, 0.55)";
  ctx.lineWidth = Math.max(3, Math.round(texW * 0.008));
  ctx.strokeRect(8, 8, texW - 16, texH - 16);

  // FSR 408 interdigitated copper sensing fingers pattern.
  if (part.footprintId === "fsr_408") {
    ctx.fillStyle = "#b45309";
    ctx.fillRect(texW * 0.16, texH * 0.14, texW * 0.78, texH * 0.72);
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 4;
    const rows = 14;
    for (let i = 0; i < rows; i++) {
      const y = texH * 0.18 + (i / (rows - 1)) * (texH * 0.64);
      ctx.beginPath();
      if (i % 2 === 0) {
        ctx.moveTo(texW * 0.18, y);
        ctx.lineTo(texW * 0.88, y);
      } else {
        ctx.moveTo(texW * 0.24, y);
        ctx.lineTo(texW * 0.92, y);
      }
      ctx.stroke();
    }
  }

  // LiPo metallic pouch sheen + warning silkscreen.
  if (part.footprintId === "lipo_1000mah_jst_ph") {
    const grad = ctx.createLinearGradient(0, 0, texW, texH);
    grad.addColorStop(0, "#e2e8f0");
    grad.addColorStop(0.5, "#cbd5e1");
    grad.addColorStop(1, "#94a3b8");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, texW, texH);
    ctx.fillStyle = "#b45309";
    ctx.fillRect(0, 0, texW, texH * 0.12); // Amber Kapton strip along -Z
    ctx.fillStyle = "#0f172a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 32px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("3.7V 1000mAh LiPo", texW / 2, texH * 0.5);
    ctx.font = "700 22px ui-monospace, monospace";
    ctx.fillStyle = "#b91c1c";
    ctx.fillText("JST-PH 2.0  + RED / - BLK", texW / 2, texH * 0.64);
  } else {
    // Center ref & board silkscreen.
    ctx.fillStyle = "rgba(248, 250, 252, 0.92)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.round(texW * 0.085)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(part.ref, texW / 2, texH * 0.44);

    ctx.font = `600 ${Math.round(texW * 0.048)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = "rgba(226, 232, 240, 0.78)";
    const shortLabel = (footprint?.label ?? part.title).replace(/^Seeed Studio\s+/i, "").slice(0, 22);
    ctx.fillText(shortLabel, texW / 2, texH * 0.57);
  }

  // USB-C edge indicator if present.
  if (footprint?.usbEdge === "-z") {
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(texW * 0.32, 4, texW * 0.36, texH * 0.09);
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 ${Math.round(texW * 0.042)}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.fillText("USB-C", texW / 2, texH * 0.055);
  }

  // Render exact 1:1 mm pin pads & crisp silkscreen labels onto top face.
  const wMm = Math.max(1, part.dimsMm[0]);
  const dMm = Math.max(1, part.dimsMm[2]);
  const pins = Object.values(part.pins);
  for (const pin of pins) {
    const u = (pin.localPosMm[0] + wMm / 2) / wMm;
    const v = (pin.localPosMm[2] + dMm / 2) / dMm;
    const px = clamp(u, 0.04, 0.96) * texW;
    const py = clamp(v, 0.04, 0.96) * texH;

    if (pin.side === "bottom") {
      // Dashed underside pad indicator on top silkscreen.
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 3;
      ctx.strokeRect(px - 16, py - 14, 32, 28);
      ctx.restore();
      ctx.fillStyle = "#fde68a";
      ctx.font = `700 ${Math.round(texW * 0.042)}px ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.fillText(pin.silkLabel, px, py + 24);
      continue;
    }

    // Gold ENIG annular pad ring.
    const r = Math.max(8, Math.round(texW * 0.032));
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = "#eab308";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, r * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = "#18181b";
    ctx.fill();

    // Legible silkscreen pin label offset inward toward board center.
    const dirX = u < 0.3 ? 1 : u > 0.7 ? -1 : 0;
    const dirY = v < 0.25 ? 1 : v > 0.75 ? -1 : 0;
    const labelX = px + dirX * (r + 10);
    const labelY = py + (dirX === 0 ? dirY * (r + 14) : 0);

    ctx.fillStyle = "#f8fafc";
    ctx.font = `700 ${Math.round(texW * 0.048)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = dirX > 0 ? "left" : dirX < 0 ? "right" : "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pin.silkLabel.slice(0, 6), labelX, labelY);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function buildHardwarePartGroup(
  part: AssemblyPartSpec,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const group = new THREE.Group();
  group.name = `part-${part.ref}`;
  const footprint = getHardwareFootprint(part.footprintId);
  const [w, h, d] = part.dimsMm;
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  // Dedicated realistic 3D axial resistor (Brown-Black-Orange-Gold bands + tinned copper leads).
  if (part.footprintId === "resistor_10k_axial") {
    const bands = part.resistorBands ?? RESISTOR_10K_BANDS;
    const bodyLen = Math.max(5.2, w * 0.56);
    const bodyRadius = Math.max(1.0, Math.min(1.35, h * 0.5));

    const bodyGeo = track(new THREE.CylinderGeometry(bodyRadius, bodyRadius, bodyLen, 20));
    bodyGeo.rotateZ(Math.PI / 2);
    const bodyMat = track(
      new THREE.MeshStandardMaterial({
        color: bands.fourBand.bodyColorHex,
        roughness: 0.42,
        metalness: 0.05,
      })
    );
    group.add(new THREE.Mesh(bodyGeo, bodyMat));

    // Rounded ceramic end caps.
    const capGeo = track(new THREE.SphereGeometry(bodyRadius * 1.06, 16, 12));
    const capLeft = new THREE.Mesh(capGeo, bodyMat);
    capLeft.position.set(-bodyLen / 2, 0, 0);
    const capRight = new THREE.Mesh(capGeo, bodyMat);
    capRight.position.set(bodyLen / 2, 0, 0);
    group.add(capLeft, capRight);

    // 4-band resistor rings (Brown, Black, Orange, Gold).
    const bandGeo = track(new THREE.CylinderGeometry(bodyRadius * 1.04, bodyRadius * 1.04, 0.55, 20));
    bandGeo.rotateZ(Math.PI / 2);
    const bandOffsets = [-1.7, -0.6, 0.5, 1.75];
    bands.fourBand.bandHexes.forEach((hex, idx) => {
      const bMat = track(
        new THREE.MeshStandardMaterial({
          color: hex,
          roughness: idx === 3 ? 0.25 : 0.4,
          metalness: idx === 3 ? 0.8 : 0.05,
        })
      );
      const bandMesh = new THREE.Mesh(bandGeo, bMat);
      bandMesh.position.set((bandOffsets[idx] ?? 0) * (bodyLen / 5.6), 0, 0);
      group.add(bandMesh);
    });

    // Tinned silver axial leads extending to ±w/2.
    const leadGeo = track(new THREE.CylinderGeometry(0.32, 0.32, w, 12));
    leadGeo.rotateZ(Math.PI / 2);
    const leadMat = track(
      new THREE.MeshStandardMaterial({
        color: "#e2e8f0",
        metalness: 0.92,
        roughness: 0.18,
      })
    );
    group.add(new THREE.Mesh(leadGeo, leadMat));
    return group;
  }

  // Dedicated circular speaker assembly (40mm 4Ω 3W & 20mm 8Ω 0.5W).
  if (part.footprintId === "speaker_40mm" || part.footprintId === "speaker_20mm") {
    const radius = Math.max(w, d) / 2;
    const frameGeo = track(new THREE.CylinderGeometry(radius, radius * 0.96, h, 36));
    const frameMat = track(
      new THREE.MeshStandardMaterial({ color: "#1f2937", roughness: 0.55, metalness: 0.25 })
    );
    group.add(new THREE.Mesh(frameGeo, frameMat));

    // Acoustic cone ring.
    const coneGeo = track(new THREE.CylinderGeometry(radius * 0.84, radius * 0.45, h * 0.25, 32));
    const coneMat = track(
      new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.78, metalness: 0.08 })
    );
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = h * 0.42;
    group.add(cone);

    // Copper/bronze center dust cap.
    const capGeo = track(new THREE.SphereGeometry(radius * 0.32, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5));
    const capMat = track(
      new THREE.MeshStandardMaterial({ color: "#b45309", roughness: 0.32, metalness: 0.75 })
    );
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = h * 0.48;
    group.add(cap);

    // + (red dot) and - gold solder pads.
    const padGeo = track(new THREE.CylinderGeometry(1.15, 1.15, 0.4, 16));
    const padMat = track(new THREE.MeshStandardMaterial({ color: "#eab308", metalness: 0.88, roughness: 0.22 }));
    const redDotGeo = track(new THREE.CylinderGeometry(0.9, 0.9, 0.45, 16));
    const redDotMat = track(new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.4 }));
    for (const pin of Object.values(part.pins)) {
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(pin.localPosMm[0], h / 2 + 0.15, pin.localPosMm[2]);
      group.add(pad);
      if (pin.name === "+") {
        const dot = new THREE.Mesh(redDotGeo, redDotMat);
        dot.position.set(pin.localPosMm[0] - 2.2, h / 2 + 0.12, pin.localPosMm[2]);
        group.add(dot);
      }
    }
    return group;
  }

  // Standard 100% opaque PBR PCB / Module / Battery body with high-DPI top silkscreen.
  const pcbHeight =
    part.footprintId.startsWith("xiao_") ? 1.6 : part.footprintId === "lipo_1000mah_jst_ph" ? h : Math.min(h, 2.2);
  const bodyGeo = track(new THREE.BoxGeometry(w, pcbHeight, d));
  const sideMat = track(
    new THREE.MeshStandardMaterial({
      color: footprint?.pcbColorHex ?? "#1e293b",
      roughness: part.footprintId === "lipo_1000mah_jst_ph" ? 0.28 : 0.48,
      metalness: part.footprintId === "lipo_1000mah_jst_ph" ? 0.65 : 0.12,
    })
  );
  const silkTex = createPartSilkscreenTexture(part, footprint);
  const topMat = silkTex
    ? track(
        new THREE.MeshStandardMaterial({
          map: track(silkTex),
          roughness: part.footprintId === "lipo_1000mah_jst_ph" ? 0.28 : 0.42,
          metalness: part.footprintId === "lipo_1000mah_jst_ph" ? 0.58 : 0.1,
        })
      )
    : sideMat;

  const boardMesh = new THREE.Mesh(bodyGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
  boardMesh.position.y = part.footprintId === "lipo_1000mah_jst_ph" ? 0 : -h / 2 + pcbHeight / 2;
  group.add(boardMesh);

  const boardTopY = boardMesh.position.y + pcbHeight / 2;

  // Footprint-specific 3D hardware sub-components (100% opaque PBR).
  if (part.footprintId.startsWith("xiao_")) {
    // Brushed stainless USB-C receptacle at -Z edge.
    const usbGeo = track(new THREE.BoxGeometry(8.9, 3.2, 6.8));
    const steelMat = track(
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.86, roughness: 0.24 })
    );
    const usb = new THREE.Mesh(usbGeo, steelMat);
    usb.position.set(0, boardTopY + 1.6, -d / 2 + 2.8);
    group.add(usb);

    // RF metal shield can (ESP32S3) or compact MCU/IMU/mic packages (MG24 / nRF52840).
    const shieldW = part.footprintId === "xiao_esp32s3" ? 10.6 : 8.6;
    const shieldD = part.footprintId === "xiao_esp32s3" ? 10.2 : 8.8;
    const shieldH = part.footprintId === "xiao_esp32s3" ? 2.4 : 1.6;
    const shieldGeo = track(new THREE.BoxGeometry(shieldW, shieldH, shieldD));
    const shieldMat = track(
      new THREE.MeshStandardMaterial({ color: "#94a3b8", metalness: 0.82, roughness: 0.3 })
    );
    const shield = new THREE.Mesh(shieldGeo, shieldMat);
    shield.position.set(0, boardTopY + shieldH / 2, 2.8);
    group.add(shield);

    // Dual tiny tactile Reset/Boot buttons beside USB-C.
    const btnGeo = track(new THREE.BoxGeometry(1.4, 0.9, 2.2));
    const btnMat = track(new THREE.MeshStandardMaterial({ color: "#e2e8f0", metalness: 0.6, roughness: 0.3 }));
    const btnL = new THREE.Mesh(btnGeo, btnMat);
    btnL.position.set(-5.2, boardTopY + 0.45, -d / 2 + 4.5);
    const btnR = new THREE.Mesh(btnGeo, btnMat);
    btnR.position.set(5.2, boardTopY + 0.45, -d / 2 + 4.5);
    group.add(btnL, btnR);
  } else if (part.footprintId === "max98357a") {
    // Center QFN Class-D IC.
    const icGeo = track(new THREE.BoxGeometry(4.2, 1.0, 4.2));
    const icMat = track(new THREE.MeshStandardMaterial({ color: "#09090b", roughness: 0.4, metalness: 0.2 }));
    const ic = new THREE.Mesh(icGeo, icMat);
    ic.position.set(0, boardTopY + 0.5, 0);
    group.add(ic);

    // Green 2-pin 5.0mm speaker screw terminal block at +Z.
    const termGeo = track(new THREE.BoxGeometry(10.2, 3.6, 5.4));
    const termMat = track(new THREE.MeshStandardMaterial({ color: "#15803d", roughness: 0.5, metalness: 0.08 }));
    const term = new THREE.Mesh(termGeo, termMat);
    term.position.set(0, boardTopY + 1.8, 6.4);
    group.add(term);

    const screwGeo = track(new THREE.CylinderGeometry(1.1, 1.1, 0.5, 16));
    const screwMat = track(new THREE.MeshStandardMaterial({ color: "#d4d4d8", metalness: 0.9, roughness: 0.2 }));
    [-2.5, 2.5].forEach((sx) => {
      const sc = new THREE.Mesh(screwGeo, screwMat);
      sc.position.set(sx, boardTopY + 3.7, 6.4);
      group.add(sc);
    });
  } else if (part.footprintId === "lsm6ds3_imu" || part.footprintId === "wt588f02b_8s") {
    const icGeo = track(new THREE.BoxGeometry(5.0, 1.1, 5.0));
    const icMat = track(new THREE.MeshStandardMaterial({ color: "#09090b", roughness: 0.35, metalness: 0.2 }));
    const ic = new THREE.Mesh(icGeo, icMat);
    ic.position.set(0, boardTopY + 0.55, 0.5);
    group.add(ic);
  } else if (part.footprintId === "lipo_1000mah_jst_ph") {
    // Amber Kapton tape band across protection board edge (-Z).
    const kaptonGeo = track(new THREE.BoxGeometry(w + 0.3, h + 0.25, 4.6));
    const kaptonMat = track(
      new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.22, metalness: 0.15 })
    );
    const kapton = new THREE.Mesh(kaptonGeo, kaptonMat);
    kapton.position.set(0, 0, -d / 2 + 2.2);
    group.add(kapton);

    // Molded white 2-pin keyed JST-PH 2.0mm plug protruding at -Z.
    const plugGeo = track(new THREE.BoxGeometry(6.0, 4.5, 5.2));
    const plugMat = track(new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.35, metalness: 0.05 }));
    const plug = new THREE.Mesh(plugGeo, plugMat);
    plug.position.set(0, 0.2, -d / 2 - 2.4);
    group.add(plug);

    // Red (+) and Black (-) lead stubs entering JST-PH plug.
    const stubGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 3.0, 10));
    stubGeo.rotateX(Math.PI / 2);
    const redStub = new THREE.Mesh(
      stubGeo,
      track(new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.45 }))
    );
    redStub.position.set(-1.0, 0.2, -d / 2 - 0.5);
    const blkStub = new THREE.Mesh(
      stubGeo,
      track(new THREE.MeshStandardMaterial({ color: "#18181b", roughness: 0.45 }))
    );
    blkStub.position.set(1.0, 0.2, -d / 2 - 0.5);
    group.add(redStub, blkStub);
  } else if (part.footprintId === "cr2032_dual_holder") {
    // Dual stainless CR2032 coin cells + clips + UL 4200A M2 captive screw boss.
    const cellGeo = track(new THREE.CylinderGeometry(9.6, 9.6, 3.2, 28));
    const cellMat = track(new THREE.MeshStandardMaterial({ color: "#e2e8f0", metalness: 0.88, roughness: 0.22 }));
    [-11.2, 11.2].forEach((cx) => {
      const cell = new THREE.Mesh(cellGeo, cellMat);
      cell.position.set(cx, boardTopY + 1.8, 0);
      group.add(cell);
    });

    const screwHeadGeo = track(new THREE.CylinderGeometry(2.1, 2.1, 1.4, 18));
    const brassMat = track(new THREE.MeshStandardMaterial({ color: "#eab308", metalness: 0.9, roughness: 0.2 }));
    const m2Screw = new THREE.Mesh(screwHeadGeo, brassMat);
    m2Screw.position.set(0, boardTopY + 3.4, -d / 2 + 3.2);
    group.add(m2Screw);
  }

  // Physical 3D gold ENIG pads for all top-side pins.
  const padGeo = track(new THREE.CylinderGeometry(0.92, 0.92, 0.35, 16));
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: "#facc15",
      metalness: 0.88,
      roughness: 0.22,
    })
  );
  for (const pin of Object.values(part.pins)) {
    if (pin.side !== "top") continue;
    const pad = new THREE.Mesh(padGeo, goldMat);
    pad.position.set(pin.localPosMm[0], Math.max(boardTopY + 0.16, pin.localPosMm[1]), pin.localPosMm[2]);
    group.add(pad);
  }

  return group;
}

function buildParametricEnclosure(
  unit: AssemblyUnitPlan,
  disposables: Array<{ dispose: () => void }>
): EnclosureActor {
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const dims = unit.enclosureMesh?.dimsMm ?? unit.enclosureBoundsMm.size;
  const center = unit.enclosureMesh?.worldPosMm ?? unit.enclosureBoundsMm.center;
  const w = Math.max(24, dims[0]);
  const h = Math.max(12, dims[1]);
  const d = Math.max(24, dims[2]);
  const wall = 2.0;
  const baseH = Math.max(8, h * 0.78);
  const lidH = Math.max(2.2, h - baseH);

  const root = new THREE.Group();
  root.name = "enclosure-root";
  root.position.set(center[0], center[1] - h / 2, center[2]);

  const shellMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      opacity: 0.18,
      transparent: true,
      depthWrite: false,
      roughness: 0.18,
      metalness: 0.06,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      side: THREE.DoubleSide,
    })
  );

  const edgeMat = track(
    new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );

  const addShellPart = (parent: THREE.Group, geo: THREE.BufferGeometry, pos: Vec3) => {
    track(geo);
    const mesh = new THREE.Mesh(geo, shellMat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.renderOrder = 6;
    parent.add(mesh);

    const edgesGeo = track(new THREE.EdgesGeometry(geo, 24));
    const lines = new THREE.LineSegments(edgesGeo, edgeMat);
    lines.position.copy(mesh.position);
    lines.renderOrder = 10;
    parent.add(lines);
  };

  // Base tray (floor + 4 walls).
  const baseGroup = new THREE.Group();
  baseGroup.name = "enclosure-base";
  addShellPart(baseGroup, new THREE.BoxGeometry(w, wall, d), [0, wall / 2, 0]);
  addShellPart(baseGroup, new THREE.BoxGeometry(w, baseH, wall), [0, baseH / 2, -d / 2 + wall / 2]);
  addShellPart(baseGroup, new THREE.BoxGeometry(w, baseH, wall), [0, baseH / 2, d / 2 - wall / 2]);
  addShellPart(baseGroup, new THREE.BoxGeometry(wall, baseH, d - 2 * wall), [-w / 2 + wall / 2, baseH / 2, 0]);
  addShellPart(baseGroup, new THREE.BoxGeometry(wall, baseH, d - 2 * wall), [w / 2 - wall / 2, baseH / 2, 0]);
  root.add(baseGroup);

  // Split top lid + 4 corner M2 fasteners that spin in on `close_enclosure`.
  const lidGroup = new THREE.Group();
  lidGroup.name = "enclosure-lid";
  const lidBaseY = baseH + lidH / 2;
  lidGroup.position.y = lidBaseY;
  addShellPart(lidGroup, new THREE.BoxGeometry(w, lidH, d), [0, 0, 0]);
  root.add(lidGroup);

  const fasteners: THREE.Mesh[] = [];
  const fastenerGeo = track(new THREE.CylinderGeometry(1.6, 1.6, 3.2, 12));
  const fastenerMat = track(
    new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.88, roughness: 0.22 })
  );
  const insetX = Math.max(4, w / 2 - 4.5);
  const insetZ = Math.max(4, d / 2 - 4.5);
  const corners: Array<[number, number]> = [
    [-insetX, -insetZ],
    [insetX, -insetZ],
    [-insetX, insetZ],
    [insetX, insetZ],
  ];
  for (const [cx, cz] of corners) {
    const bolt = new THREE.Mesh(fastenerGeo, fastenerMat);
    bolt.position.set(cx, lidH / 2 + 1.0, cz);
    lidGroup.add(bolt);
    fasteners.push(bolt);
  }

  return {
    root,
    baseGroup,
    lidGroup,
    fasteners,
    shellMaterials: [shellMat],
    edgeMaterials: [edgeMat],
    lidBaseY,
  };
}

function buildConnectorHousing(
  termination: TerminationKind,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };
  const g = new THREE.Group();
  const isWhiteJst = termination === "jst-ph" || termination === "jst-xh" || termination === "molex-kk";
  const housingGeo = track(new THREE.BoxGeometry(isWhiteJst ? 5.2 : 2.8, 3.8, isWhiteJst ? 4.4 : 2.8));
  const housingMat = track(
    new THREE.MeshStandardMaterial({
      color: isWhiteJst ? "#f8fafc" : "#18181b",
      roughness: 0.35,
      metalness: 0.08,
    })
  );
  const body = new THREE.Mesh(housingGeo, housingMat);
  body.position.y = 1.9;
  g.add(body);

  // Molded keying ridge on top.
  const ridgeGeo = track(new THREE.BoxGeometry(isWhiteJst ? 2.4 : 1.4, 0.7, 1.1));
  const ridgeMat = track(
    new THREE.MeshStandardMaterial({
      color: isWhiteJst ? "#e2e8f0" : "#3f3f46",
      roughness: 0.4,
    })
  );
  const ridge = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridge.position.y = 4.0;
  g.add(ridge);
  return g;
}

function buildSolderingIronActor(disposables: Array<{ dispose: () => void }>): THREE.Group {
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };
  // Local origin (0,0,0) sits right at the very end of the hot soldering iron tip!
  const root = new THREE.Group();
  root.name = "soldering-iron";

  const wand = new THREE.Group();
  // Tilt iron at 45° along +X/+Z so tip touches pad cleanly without obstructing top-down view.
  wand.rotation.set(Math.PI * 0.22, 0, -Math.PI * 0.22);

  // Conical chisel tip (bright tinned silver).
  const tipGeo = track(new THREE.ConeGeometry(1.15, 6.2, 16));
  tipGeo.rotateX(Math.PI);
  const tipMat = track(
    new THREE.MeshStandardMaterial({
      color: "#f1f5f9",
      emissive: "#f97316",
      emissiveIntensity: 0.25,
      metalness: 0.94,
      roughness: 0.16,
    })
  );
  const tip = new THREE.Mesh(tipGeo, tipMat);
  tip.position.y = 3.1;
  wand.add(tip);

  // Stainless steel heater barrel.
  const barrelGeo = track(new THREE.CylinderGeometry(1.65, 1.25, 16, 18));
  const barrelMat = track(
    new THREE.MeshStandardMaterial({ color: "#94a3b8", metalness: 0.88, roughness: 0.25 })
  );
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  barrel.position.y = 14.0;
  wand.add(barrel);

  // Heat-guard collar.
  const collarGeo = track(new THREE.CylinderGeometry(2.7, 2.3, 2.4, 18));
  const collarMat = track(new THREE.MeshStandardMaterial({ color: "#f97316", roughness: 0.35 }));
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.y = 23.0;
  wand.add(collar);

  // Insulated grip handle.
  const handleGeo = track(new THREE.CylinderGeometry(3.1, 2.7, 20, 20));
  const handleMat = track(new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.65, metalness: 0.1 }));
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.position.y = 34.0;
  wand.add(handle);

  root.add(wand);
  root.visible = false;
  return root;
}

function buildWireActors(
  unit: AssemblyUnitPlan,
  disposables: Array<{ dispose: () => void }>
): Map<number, WireActor> {
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };
  const map = new Map<number, WireActor>();
  const meniscusGeo = track(createConcaveMeniscusGeometry());
  const meniscusMat = track(
    new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      metalness: 0.96,
      roughness: 0.14,
    })
  );
  const tinnedTipGeo = track(new THREE.CylinderGeometry(0.36, 0.36, 2.4, 10));
  const tinnedTipMat = track(
    new THREE.MeshStandardMaterial({
      color: "#f8fafc",
      metalness: 0.95,
      roughness: 0.15,
    })
  );

  unit.steps.forEach((step, stepIndex) => {
    if (step.kind !== "wire_solder" && step.kind !== "wire_connect") return;

    const rawPts = step.pathMm.length >= 2 ? step.pathMm : ([[0, 2, 0], [10, 2, 0]] as Vec3[]);
    const vecPts = rawPts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vecPts, false, "catmullrom", 0.25);

    const tubularSegments = 48;
    const radialSegments = 10;
    const wireRadius = step.awg && step.awg <= 22 ? 0.72 : 0.56;
    const tubeGeo = track(new THREE.TubeGeometry(curve, tubularSegments, wireRadius, radialSegments, false));
    const totalIndexCount = tubeGeo.index ? tubeGeo.index.count : tubeGeo.attributes.position.count;
    tubeGeo.setDrawRange(0, 0);

    const tubeMaterial = track(
      new THREE.MeshStandardMaterial({
        color: step.wireColorHex || "#38bdf8",
        roughness: 0.42,
        metalness: 0.08,
        transparent: true,
        opacity: 1,
      })
    );
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMaterial);
    tubeMesh.castShadow = false;

    const fromPos = vecPts[0].clone();
    const toPos = vecPts[vecPts.length - 1].clone();

    const group = new THREE.Group();
    group.name = `wire-step-${stepIndex}`;
    group.add(tubeMesh);

    // Stripped tinned silver tips (for soldered ends).
    const fromTip = new THREE.Mesh(tinnedTipGeo, tinnedTipMat);
    fromTip.position.copy(fromPos).add(new THREE.Vector3(0, 0.5, 0));
    fromTip.visible = false;
    const toTip = new THREE.Mesh(tinnedTipGeo, tinnedTipMat);
    toTip.position.copy(toPos).add(new THREE.Vector3(0, 0.5, 0));
    toTip.visible = false;
    group.add(fromTip, toTip);

    // Concave shiny silver solder meniscus cones.
    const fromMeniscus = new THREE.Mesh(meniscusGeo, meniscusMat);
    fromMeniscus.position.copy(fromPos);
    fromMeniscus.visible = false;
    const toMeniscus = new THREE.Mesh(meniscusGeo, meniscusMat);
    toMeniscus.position.copy(toPos);
    toMeniscus.visible = false;
    group.add(fromMeniscus, toMeniscus);

    // Molded JST-PH / Dupont connector housings for plug terminations.
    let fromConnector: THREE.Group | null = null;
    let toConnector: THREE.Group | null = null;
    if (PLUG_TERMINATIONS.has(step.terminationFrom)) {
      fromConnector = buildConnectorHousing(step.terminationFrom, disposables);
      fromConnector.position.copy(fromPos);
      fromConnector.visible = false;
      group.add(fromConnector);
    }
    if (PLUG_TERMINATIONS.has(step.terminationTo)) {
      toConnector = buildConnectorHousing(step.terminationTo, disposables);
      toConnector.position.copy(toPos);
      toConnector.visible = false;
      group.add(toConnector);
    }

    map.set(stepIndex, {
      stepIndex,
      step,
      group,
      tubeMesh,
      tubeMaterial,
      totalIndexCount,
      curve,
      fromPos,
      toPos,
      fromTip,
      toTip,
      fromMeniscus,
      toMeniscus,
      fromConnector,
      toConnector,
    });
  });

  return map;
}

function findPinWorldPos(unit: AssemblyUnitPlan, ref: string, pinName: string): { pos: Vec3; pad: PinPad3D | null } | null {
  const part = unit.parts.find((p) => p.ref === ref);
  if (!part) return null;
  const exact = part.pins[pinName];
  const pad =
    exact ??
    Object.values(part.pins).find(
      (p) => p.name.toUpperCase() === pinName.toUpperCase() || p.silkLabel.toUpperCase() === pinName.toUpperCase()
    ) ??
    null;

  if (pad?.worldPosMm) {
    return { pos: pad.worldPosMm, pad };
  }
  if (pad) {
    return {
      pos: [
        part.worldPosMm[0] + pad.localPosMm[0],
        part.worldPosMm[1] + pad.localPosMm[1],
        part.worldPosMm[2] + pad.localPosMm[2],
      ],
      pad,
    };
  }
  return { pos: [part.worldPosMm[0], part.worldPosMm[1] + part.dimsMm[1] / 2, part.worldPosMm[2]], pad: null };
}

/**
 * Dedicated Three.js Top-Down Translucent 3D Stage component.
 *
 * Exposes `AssemblyVideoCanvasHandle` via `ref` so parent components and `AssemblyVideoRecorder`
 * can drive deterministic 5-phase animations at any `timeSec`, project world coordinates, and
 * capture clean keyframe PNGs.
 */
export const AssemblyVideoCanvas = forwardRef<AssemblyVideoCanvasHandle, AssemblyVideoCanvasProps>(
  function AssemblyVideoCanvas(
    {
      unit,
      timeline,
      timeSec,
      viewMode = "xray",
      cameraMode = "guided",
      showCompletedWires = true,
      className,
      onReady,
      onFrameRendered,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<StageResources | null>(null);
    const propsRef = useRef({
      unit,
      timeline,
      viewMode,
      cameraMode,
      showCompletedWires,
      onFrameRendered,
    });

    useEffect(() => {
      propsRef.current = {
        unit,
        timeline,
        viewMode,
        cameraMode,
        showCompletedWires,
        onFrameRendered,
      };
    }, [unit, timeline, viewMode, cameraMode, showCompletedWires, onFrameRendered]);

    const applyEnclosureViewMode = (stage: StageResources, mode: EnclosureViewMode) => {
      const { enclosure } = stage;
      if (mode === "electronics") {
        enclosure.root.visible = false;
        return;
      }
      enclosure.root.visible = true;
      const isSolid = mode === "solid";
      for (const mat of enclosure.shellMaterials) {
        mat.opacity = isSolid ? 0.92 : 0.18;
        mat.transparent = true;
        mat.depthWrite = isSolid;
        mat.clearcoat = isSolid ? 0.35 : 0.6;
        mat.needsUpdate = true;
      }
      for (const edge of enclosure.edgeMaterials) {
        edge.opacity = isSolid ? 0.25 : 0.45;
        edge.needsUpdate = true;
      }
    };

    const projectWorldToScreenInternal = (
      stage: StageResources,
      v3: Vec3
    ): { x: number; y: number; visible: boolean } => {
      stage.tempVec.set(v3[0], v3[1], v3[2]).project(stage.camera);
      const x = (stage.tempVec.x + 1) * 0.5;
      const y = (1 - stage.tempVec.y) * 0.5;
      const visible = stage.tempVec.z >= -1 && stage.tempVec.z <= 1 && x >= -0.05 && x <= 1.05 && y >= -0.05 && y <= 1.05;
      return { x: clamp(x, 0, 1), y: clamp(y, 0, 1), visible };
    };

    const renderAtTimeInternal = (targetTimeSec: number): AssemblyFrameSnapshot | null => {
      const stage = stageRef.current;
      const current = propsRef.current;
      if (!stage) return null;

      const active = stepAtTime(current.timeline, targetTimeSec);
      if (!active) return null;
      const stepSpec = current.unit.steps[active.stepIndex];
      if (!stepSpec) return null;

      const { stepIndex, u, phase } = active;
      const phaseName = phase.phase;
      const localP = phase.localProgress;

      // 1. Update enclosure mode & split top lid elevation.
      applyEnclosureViewMode(stage, current.viewMode);
      const { enclosure } = stage;
      if (stepSpec.kind === "close_enclosure") {
        enclosure.lidGroup.visible = true;
        const dropProgress = phaseName === "focus" ? 0 : phaseName === "callout" ? localP * 0.25 : phaseName === "trace" ? 0.25 + localP * 0.45 : phaseName === "join" ? 0.7 + localP * 0.3 : 1;
        const easedDrop = easeInOutCubic(dropProgress);
        enclosure.lidGroup.position.y = enclosure.lidBaseY + (1 - easedDrop) * 34;
        enclosure.fasteners.forEach((bolt) => {
          bolt.visible = true;
          bolt.position.y = 2.0 + (1 - easedDrop) * 14;
          bolt.rotation.y = easedDrop * Math.PI * 6;
        });
      } else if (current.viewMode === "solid") {
        // Solid fit-inspection mode keeps lid semi-visible above unless closed.
        enclosure.lidGroup.visible = stepIndex >= current.unit.steps.length - 1;
        enclosure.lidGroup.position.y = enclosure.lidBaseY;
      } else {
        // Keep split lid hidden/lifted during internal wiring steps so hardware is 100% unobstructed.
        enclosure.lidGroup.visible = false;
      }

      // 2. Update placed parts & drop-in / highlight animation.
      for (const actor of stage.partsByRef.values()) {
        actor.highlightRing.visible = false;
        if (actor.placedAtStepIndex < 0 || stepIndex > actor.placedAtStepIndex) {
          actor.group.visible = true;
          actor.group.position.copy(actor.basePos);
        } else if (stepIndex === actor.placedAtStepIndex) {
          actor.group.visible = true;
          const dropT =
            phaseName === "focus"
              ? 0
              : phaseName === "callout"
                ? easeOutCubic(localP)
                : 1;
          actor.group.position.set(
            actor.basePos.x,
            actor.basePos.y + (1 - dropT) * 24,
            actor.basePos.z
          );
          actor.highlightRing.visible = phaseName === "focus" || phaseName === "callout";
          actor.highlightMat.opacity = 0.55 + 0.35 * Math.sin(u * Math.PI * 8);
        } else {
          // Future parts that have an explicit `place_part` step stay hidden until their step arrives.
          actor.group.visible = false;
        }
      }

      // 3. Reset transient phase actors.
      stage.fromHalo.visible = false;
      stage.toHalo.visible = false;
      stage.solderIron.visible = false;
      stage.moltenGlowFrom.visible = false;
      stage.moltenGlowTo.visible = false;
      stage.clickRing.visible = false;
      stage.continuityPulse.visible = false;
      stage.verifyRingFrom.visible = false;
      stage.verifyRingTo.visible = false;

      // 4. Update all wire actors (completed prior wires stay cleanly rendered, active wire animates across 5 phases).
      for (const [wIdx, wire] of stage.wiresByStepIndex.entries()) {
        const isCompleted = wIdx < stepIndex;
        const isActive = wIdx === stepIndex;

        if (!isCompleted && !isActive) {
          wire.group.visible = false;
          continue;
        }

        if (isCompleted) {
          wire.group.visible = current.showCompletedWires;
          wire.tubeMesh.geometry.setDrawRange(0, wire.totalIndexCount);
          wire.tubeMaterial.opacity = 0.78;
          wire.fromTip.visible = !wire.fromConnector;
          wire.toTip.visible = !wire.toConnector;
          wire.fromMeniscus.visible = wire.step.kind === "wire_solder";
          wire.toMeniscus.visible = wire.step.kind === "wire_solder";
          if (wire.fromConnector) {
            wire.fromConnector.visible = true;
            wire.fromConnector.position.copy(wire.fromPos);
          }
          if (wire.toConnector) {
            wire.toConnector.visible = true;
            wire.toConnector.position.copy(wire.toPos);
          }
          continue;
        }

        // Active wire step: deterministic 5-phase progression.
        wire.group.visible = true;
        wire.tubeMaterial.opacity = 1.0;

        // Phase 1 & 2 (`0.00–0.32`): pulsing cyan (fromPin) & amber (toPin) pad halos.
        const showHalos = u < 0.88;
        if (showHalos) {
          const pulse = 1.0 + 0.28 * Math.sin(u * Math.PI * 14);
          stage.fromHalo.visible = true;
          stage.fromHalo.position.set(wire.fromPos.x, wire.fromPos.y + 0.5, wire.fromPos.z);
          stage.fromHalo.scale.set(pulse, pulse, 1);
          stage.fromHaloMat.opacity = phaseName === "focus" ? 0.95 : 0.65;

          stage.toHalo.visible = true;
          stage.toHalo.position.set(wire.toPos.x, wire.toPos.y + 0.5, wire.toPos.z);
          stage.toHalo.scale.set(pulse, pulse, 1);
          stage.toHaloMat.opacity = phaseName === "focus" ? 0.95 : 0.65;
        }

        // Phase 3 (`0.32–0.68`): zero-allocation `setDrawRange` wire spline sweep.
        const traceProgress = u < 0.32 ? 0 : u < 0.68 ? easeInOutCubic((u - 0.32) / 0.36) : 1;
        const drawCount = Math.floor(wire.totalIndexCount * traceProgress);
        wire.tubeMesh.geometry.setDrawRange(0, drawCount);

        wire.fromTip.visible = !wire.fromConnector && traceProgress > 0.05;
        wire.toTip.visible = !wire.toConnector && traceProgress > 0.9;

        if (wire.fromConnector) {
          wire.fromConnector.visible = traceProgress > 0.05;
          wire.fromConnector.position.copy(wire.fromPos);
        }
        if (wire.toConnector) {
          wire.toConnector.visible = traceProgress > 0.85;
          wire.toConnector.position.copy(wire.toPos);
        }

        // Phase 4 (`0.68–0.88`): Soldering Iron + Molten Glow -> Silver Meniscus OR Click-In Connector Seating.
        if (wire.step.kind === "wire_solder") {
          const fromDone = u >= 0.78;
          const toDone = u >= 0.88;
          wire.fromMeniscus.visible = fromDone;
          wire.toMeniscus.visible = toDone;

          if (u >= 0.68 && u < 0.88) {
            const joinU = (u - 0.68) / 0.2; // 0..0.5 = fromPin, 0.5..1.0 = toPin
            stage.solderIron.visible = true;
            if (joinU < 0.5) {
              const sub = joinU * 2; // 0..1 on fromPin
              const lift = sub < 0.3 ? (1 - easeOutCubic(sub / 0.3)) * 18 : sub > 0.8 ? ((sub - 0.8) / 0.2) * 14 : 0;
              stage.solderIron.position.set(wire.fromPos.x, wire.fromPos.y + 0.8 + lift, wire.fromPos.z);

              // Molten amber pad glow cooling into meniscus.
              const heat = Math.sin(clamp((sub - 0.2) / 0.75, 0, 1) * Math.PI);
              stage.moltenGlowFrom.visible = heat > 0.05;
              stage.moltenGlowFrom.position.set(wire.fromPos.x, wire.fromPos.y + 0.6, wire.fromPos.z);
              stage.moltenGlowFromMat.opacity = heat * 0.9;
              stage.moltenGlowFromMat.color.setHex(heat > 0.65 ? 0xfde047 : 0xf97316);
              if (sub > 0.65) wire.fromMeniscus.visible = true;
            } else {
              const sub = (joinU - 0.5) * 2; // 0..1 on toPin
              const lift = sub < 0.3 ? (1 - easeOutCubic(sub / 0.3)) * 18 : sub > 0.8 ? ((sub - 0.8) / 0.2) * 14 : 0;
              stage.solderIron.position.set(wire.toPos.x, wire.toPos.y + 0.8 + lift, wire.toPos.z);

              const heat = Math.sin(clamp((sub - 0.2) / 0.75, 0, 1) * Math.PI);
              stage.moltenGlowTo.visible = heat > 0.05;
              stage.moltenGlowTo.position.set(wire.toPos.x, wire.toPos.y + 0.6, wire.toPos.z);
              stage.moltenGlowToMat.opacity = heat * 0.9;
              stage.moltenGlowToMat.color.setHex(heat > 0.65 ? 0xfde047 : 0xf97316);
              if (sub > 0.65) wire.toMeniscus.visible = true;
            }
          }
        } else {
          // `wire_connect`: NEVER show soldering iron on plastic connectors! Vertical click-in seating + emerald CLICK ring.
          stage.solderIron.visible = false;
          wire.fromMeniscus.visible = false;
          wire.toMeniscus.visible = false;

          const seatTarget = wire.toConnector ?? wire.fromConnector;
          const seatPos = wire.toConnector ? wire.toPos : wire.fromPos;

          if (u >= 0.68 && u < 0.88) {
            const joinU = (u - 0.68) / 0.2;
            const seatEase = easeOutCubic(clamp(joinU / 0.65, 0, 1));
            if (seatTarget) {
              seatTarget.visible = true;
              seatTarget.position.set(seatPos.x, seatPos.y + (1 - seatEase) * 14, seatPos.z);
            }
            if (joinU >= 0.58) {
              const ringP = clamp((joinU - 0.58) / 0.42, 0, 1);
              stage.clickRing.visible = true;
              stage.clickRing.position.set(seatPos.x, seatPos.y + 1.0, seatPos.z);
              const s = 1 + ringP * 3.2;
              stage.clickRing.scale.set(s, s, 1);
              stage.clickRingMat.opacity = (1 - ringP) * 0.95;
            }
          }
        }

        // Phase 5 (`0.88–1.00`): Emerald continuity pulse sweeping fromPin -> toPin + verified lock rings.
        if (u >= 0.88) {
          const verifyU = clamp((u - 0.88) / 0.12, 0, 1);
          wire.curve.getPointAt(verifyU, stage.tempVec2);
          stage.continuityPulse.visible = true;
          stage.continuityPulse.position.copy(stage.tempVec2);
          stage.continuityPulseMat.opacity = 1 - verifyU * 0.25;

          stage.verifyRingFrom.visible = true;
          stage.verifyRingFrom.position.set(wire.fromPos.x, wire.fromPos.y + 0.6, wire.fromPos.z);
          stage.verifyRingTo.visible = verifyU > 0.6;
          stage.verifyRingTo.position.set(wire.toPos.x, wire.toPos.y + 0.6, wire.toPos.z);
        }
      }

      // 5. Update True Top-Down Orthographic Camera (`guided` vs `locked`).
      const { camera, overviewCenter, baseHalfWidth, baseHalfHeight } = stage;
      let targetZoom = 1.0;
      let lookX = overviewCenter.x;
      let lookZ = overviewCenter.z;
      let tiltRad = 0;

      if (current.cameraMode === "guided" && !OVERVIEW_STEPS.has(stepSpec.kind)) {
        const fx = stepSpec.focusBoxMm.center[0];
        const fz = stepSpec.focusBoxMm.center[2];
        const focusW = Math.max(16, stepSpec.focusBoxMm.size[0] * 1.45);
        const focusD = Math.max(16, stepSpec.focusBoxMm.size[2] * 1.45);
        const rawZoom = Math.min((baseHalfWidth * 2) / focusW, (baseHalfHeight * 2) / focusD);
        const desiredZoom = clamp(rawZoom, 1.8, 2.4);

        const zoomInWeight =
          u < 0.18
            ? easeInOutCubic(u / 0.18)
            : u > 0.94
              ? 1 - easeInOutCubic((u - 0.94) / 0.06) * 0.25
              : 1;

        targetZoom = 1 + (desiredZoom - 1) * zoomInWeight;
        lookX = overviewCenter.x + (fx - overviewCenter.x) * zoomInWeight;
        lookZ = overviewCenter.z + (fz - overviewCenter.z) * zoomInWeight;

        // Subtle 10° tilt during solder/connect phase `u ∈ [0.68, 0.88]` for depth legibility.
        if (
          (stepSpec.kind === "wire_solder" || stepSpec.kind === "wire_connect") &&
          u >= 0.68 &&
          u <= 0.88
        ) {
          const bell = Math.sin(((u - 0.68) / 0.2) * Math.PI);
          tiltRad = THREE.MathUtils.degToRad(10) * bell;
        }
      }

      const zTiltOffset = Math.sin(tiltRad) * CAMERA_HEIGHT_MM;
      const yTiltHeight = Math.cos(tiltRad) * CAMERA_HEIGHT_MM;
      camera.zoom = targetZoom;
      camera.position.set(lookX, overviewCenter.y + yTiltHeight, lookZ + zTiltOffset + 0.001);
      camera.up.set(0, 0, -1);
      camera.lookAt(lookX, overviewCenter.y, lookZ);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      // 6. Render WebGL frame synchronously.
      stage.renderer.render(stage.scene, camera);

      // 7. Compute projected 3D->2D pin overlays for the 2D HUD compositor.
      const overlays: ActivePinOverlay[] = [];
      if (stepSpec.kind === "wire_solder" || stepSpec.kind === "wire_connect") {
        const fromFound = findPinWorldPos(current.unit, stepSpec.fromRef, stepSpec.fromPin);
        const toFound = findPinWorldPos(current.unit, stepSpec.toRef, stepSpec.toPin);
        if (fromFound) {
          const p = projectWorldToScreenInternal(stage, fromFound.pos);
          overlays.push({
            id: 1,
            ref: stepSpec.fromRef,
            pin: stepSpec.fromPin,
            label: `${stepSpec.fromRef}.${stepSpec.fromPin}`,
            role: "from",
            side: stepSpec.fromPadSide,
            screenX: p.x,
            screenY: p.y,
            accentHex: "#22d3ee",
            visible: p.visible,
          });
        }
        if (toFound) {
          const p = projectWorldToScreenInternal(stage, toFound.pos);
          overlays.push({
            id: 2,
            ref: stepSpec.toRef,
            pin: stepSpec.toPin,
            label: `${stepSpec.toRef}.${stepSpec.toPin}`,
            role: "to",
            side: stepSpec.toPadSide,
            screenX: p.x,
            screenY: p.y,
            accentHex: "#f59e0b",
            visible: p.visible,
          });
        }
      } else if (stepSpec.kind === "place_part") {
        const p = projectWorldToScreenInternal(stage, stepSpec.targetPosMm);
        overlays.push({
          id: 3,
          ref: stepSpec.partRef,
          pin: "",
          label: `${stepSpec.partRef} · ${stepSpec.partTitle.slice(0, 22)}`,
          role: "part",
          side: stepSpec.involvesBottomPad ? "bottom" : "top",
          screenX: p.x,
          screenY: p.y,
          accentHex: "#38bdf8",
          visible: p.visible,
        });
      }

      stage.lastOverlays = overlays;
      const snapshot: AssemblyFrameSnapshot = {
        timeSec: targetTimeSec,
        stepIndex,
        step: stepSpec,
        u,
        phase: phaseName,
        activePinOverlays: overlays,
      };
      current.onFrameRendered?.(snapshot);
      return snapshot;
    };

    useImperativeHandle(
      ref,
      () => ({
        renderAtTime: (t: number) => renderAtTimeInternal(t),
        getWebGLCanvas: () => stageRef.current?.renderer.domElement ?? null,
        projectWorldToScreen: (v3: Vec3) => {
          const stage = stageRef.current;
          if (!stage) return { x: 0.5, y: 0.5, visible: false };
          return projectWorldToScreenInternal(stage, v3);
        },
        captureKeyframeDataUrl: () => {
          const canvas = stageRef.current?.renderer.domElement;
          if (!canvas) return null;
          try {
            return canvas.toDataURL("image/png");
          } catch (err) {
            console.error("[AssemblyVideoCanvas] Failed to capture keyframe PNG:", err);
            return null;
          }
        },
        getActivePinOverlays: () => stageRef.current?.lastOverlays ?? [],
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      []
    );

    // Initialize imperative Three.js stage whenever `unit` changes.
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let cancelled = false;
      const disposables: Array<{ dispose: () => void }> = [];
      const track = <T extends { dispose: () => void }>(res: T): T => {
        disposables.push(res);
        return res;
      };

      const width = Math.max(320, container.clientWidth || 960);
      const height = Math.max(180, container.clientHeight || 540);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.domElement.className = "h-full w-full block";
      container.innerHTML = "";
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#0f172a");

      // Studio lighting tuned for top-down PCB silkscreens, gold ENIG pads, and clearcoat X-ray rim.
      scene.add(new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.35));
      const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
      keyLight.position.set(45, 190, -55);
      scene.add(keyLight);
      const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
      rimLight.position.set(-75, 120, 80);
      scene.add(rimLight);

      // Subtle anti-static millimeter workbench mat beneath enclosure.
      const bounds = unit.enclosureBoundsMm;
      const span = Math.max(bounds.size[0], bounds.size[2], 80);
      const gridSize = Math.ceil((span * 2.4) / 20) * 20;
      const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / 10), 0x334155, 0x1e293b);
      grid.position.set(bounds.center[0], Math.min(0, bounds.min[1]) - 0.6, bounds.center[2]);
      scene.add(grid);

      const unitRoot = new THREE.Group();
      scene.add(unitRoot);

      // Build parametric translucent enclosure upfront, then upgrade asynchronously if STL/GLB exists.
      const enclosure = buildParametricEnclosure(unit, disposables);
      unitRoot.add(enclosure.root);

      // Build 100% opaque PBR internal electronics.
      const placeStepByRef = new Map<string, number>();
      unit.steps.forEach((s, idx) => {
        if (s.kind === "place_part") {
          placeStepByRef.set(s.partRef, idx);
        }
      });

      const partsByRef = new Map<string, PartActor>();
      for (const part of unit.parts) {
        const partGroup = buildHardwarePartGroup(part, disposables);
        partGroup.position.set(part.worldPosMm[0], part.worldPosMm[1], part.worldPosMm[2]);
        partGroup.rotation.set(
          THREE.MathUtils.degToRad(part.rotationDeg[0]),
          THREE.MathUtils.degToRad(part.rotationDeg[1]),
          THREE.MathUtils.degToRad(part.rotationDeg[2])
        );

        const ringRadius = Math.max(part.dimsMm[0], part.dimsMm[2]) * 0.58;
        const ringGeo = track(new THREE.RingGeometry(ringRadius, ringRadius + 1.2, 36));
        ringGeo.rotateX(-Math.PI / 2);
        const highlightMat = track(
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.75,
            side: THREE.DoubleSide,
          })
        );
        const highlightRing = new THREE.Mesh(ringGeo, highlightMat);
        highlightRing.position.y = -part.dimsMm[1] / 2 + 0.3;
        highlightRing.visible = false;
        partGroup.add(highlightRing);

        unitRoot.add(partGroup);
        partsByRef.set(part.ref, {
          part,
          group: partGroup,
          basePos: new THREE.Vector3(part.worldPosMm[0], part.worldPosMm[1], part.worldPosMm[2]),
          placedAtStepIndex: placeStepByRef.get(part.ref) ?? -1,
          highlightRing,
          highlightMat,
        });
      }

      // Pre-allocate all wire splines & end-termination meshes.
      const wiresByStepIndex = buildWireActors(unit, disposables);
      for (const w of wiresByStepIndex.values()) {
        unitRoot.add(w.group);
      }

      // Pre-allocate transient animation actors (zero per-frame allocations).
      const haloGeo = track(new THREE.RingGeometry(1.5, 2.55, 28));
      haloGeo.rotateX(-Math.PI / 2);
      const fromHaloMat = track(
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
      );
      const fromHalo = new THREE.Mesh(haloGeo, fromHaloMat);
      fromHalo.visible = false;
      fromHalo.renderOrder = 15;
      unitRoot.add(fromHalo);

      const toHaloMat = track(
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
      );
      const toHalo = new THREE.Mesh(haloGeo, toHaloMat);
      toHalo.visible = false;
      toHalo.renderOrder = 15;
      unitRoot.add(toHalo);

      const solderIron = buildSolderingIronActor(disposables);
      unitRoot.add(solderIron);

      const moltenGeo = track(new THREE.CircleGeometry(2.1, 20));
      moltenGeo.rotateX(-Math.PI / 2);
      const moltenGlowFromMat = track(
        new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0, side: THREE.DoubleSide })
      );
      const moltenGlowFrom = new THREE.Mesh(moltenGeo, moltenGlowFromMat);
      moltenGlowFrom.visible = false;
      moltenGlowFrom.renderOrder = 16;
      unitRoot.add(moltenGlowFrom);

      const moltenGlowToMat = track(
        new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0, side: THREE.DoubleSide })
      );
      const moltenGlowTo = new THREE.Mesh(moltenGeo, moltenGlowToMat);
      moltenGlowTo.visible = false;
      moltenGlowTo.renderOrder = 16;
      unitRoot.add(moltenGlowTo);

      const clickRingGeo = track(new THREE.RingGeometry(1.8, 2.7, 32));
      clickRingGeo.rotateX(-Math.PI / 2);
      const clickRingMat = track(
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0, side: THREE.DoubleSide })
      );
      const clickRing = new THREE.Mesh(clickRingGeo, clickRingMat);
      clickRing.visible = false;
      clickRing.renderOrder = 17;
      unitRoot.add(clickRing);

      const pulseGeo = track(new THREE.SphereGeometry(1.45, 16, 12));
      const continuityPulseMat = track(
        new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.95 })
      );
      const continuityPulse = new THREE.Mesh(pulseGeo, continuityPulseMat);
      continuityPulse.visible = false;
      continuityPulse.renderOrder = 18;
      unitRoot.add(continuityPulse);

      const verifyRingGeo = track(new THREE.RingGeometry(1.6, 2.4, 28));
      verifyRingGeo.rotateX(-Math.PI / 2);
      const verifyRingMat = track(
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
      );
      const verifyRingFrom = new THREE.Mesh(verifyRingGeo, verifyRingMat);
      verifyRingFrom.visible = false;
      verifyRingFrom.renderOrder = 17;
      const verifyRingTo = new THREE.Mesh(verifyRingGeo, verifyRingMat);
      verifyRingTo.visible = false;
      verifyRingTo.renderOrder = 17;
      unitRoot.add(verifyRingFrom, verifyRingTo);

      // Compute orthographic frustum fitting enclosure with breathing room for HUD pills.
      const aspect = width / height;
      const fitW = Math.max(bounds.size[0] * 1.42, 68);
      const fitD = Math.max(bounds.size[2] * 1.42, 48);
      const baseHalfHeight = Math.max(fitD / 2, fitW / (2 * aspect));
      const baseHalfWidth = baseHalfHeight * aspect;

      const camera = new THREE.OrthographicCamera(
        -baseHalfWidth,
        baseHalfWidth,
        baseHalfHeight,
        -baseHalfHeight,
        1,
        1000
      );
      camera.up.set(0, 0, -1);

      const stage: StageResources = {
        renderer,
        scene,
        camera,
        unitRoot,
        enclosure,
        partsByRef,
        wiresByStepIndex,
        fromHalo,
        fromHaloMat,
        toHalo,
        toHaloMat,
        solderIron,
        moltenGlowFrom,
        moltenGlowFromMat,
        moltenGlowTo,
        moltenGlowToMat,
        clickRing,
        clickRingMat,
        continuityPulse,
        continuityPulseMat,
        verifyRingFrom,
        verifyRingTo,
        tempVec: new THREE.Vector3(),
        tempVec2: new THREE.Vector3(),
        baseHalfWidth,
        baseHalfHeight,
        overviewCenter: new THREE.Vector3(bounds.center[0], bounds.center[1], bounds.center[2]),
        lastOverlays: [],
        disposables,
      };
      stageRef.current = stage;

      // Optional async upgrade to real STL / GLB enclosure shell if provided on the unit.
      const loadExternalEnclosure = async () => {
        const meshSpec = unit.enclosureMesh;
        if (!meshSpec) return;

        try {
          if (meshSpec.stlFileId) {
            const buf = await fetchArrayBufferWithRetry(`/api/files/${meshSpec.stlFileId}`);
            if (cancelled) return;
            const parsedGeo = track(new STLLoader().parse(buf));
            // Print STLs are Z-up; rotate into Shipwright Y-up scene frame.
            parsedGeo.rotateX(-Math.PI / 2);
            parsedGeo.computeVertexNormals();
            parsedGeo.computeBoundingBox();
            const bb = parsedGeo.boundingBox;
            if (bb) {
              const cx = (bb.min.x + bb.max.x) / 2;
              const cz = (bb.min.z + bb.max.z) / 2;
              parsedGeo.translate(-cx, -bb.min.y, -cz);
            }

            enclosure.baseGroup.clear();
            const shellMat = enclosure.shellMaterials[0];
            const edgeMat = enclosure.edgeMaterials[0];
            const stlMesh = new THREE.Mesh(parsedGeo, shellMat);
            stlMesh.renderOrder = 6;
            enclosure.baseGroup.add(stlMesh);

            const edgeGeo = track(new THREE.EdgesGeometry(parsedGeo, 24));
            const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
            edgeLines.renderOrder = 10;
            enclosure.baseGroup.add(edgeLines);
            renderAtTimeInternal(timeSec);
          } else if (meshSpec.glbUrl) {
            const buf = await fetchArrayBufferWithRetry(meshSpec.glbUrl);
            if (cancelled) return;
            const gltf = await new GLTFLoader().parseAsync(buf, "");
            if (cancelled) return;
            const shellMat = enclosure.shellMaterials[0];
            const edgeMat = enclosure.edgeMaterials[0];
            enclosure.baseGroup.clear();
            gltf.scene.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.material = shellMat;
                obj.renderOrder = 6;
                const edgeGeo = track(new THREE.EdgesGeometry(obj.geometry, 24));
                const lines = new THREE.LineSegments(edgeGeo, edgeMat);
                lines.renderOrder = 10;
                obj.add(lines);
              }
            });
            enclosure.baseGroup.add(gltf.scene);
            renderAtTimeInternal(timeSec);
          }
        } catch (err) {
          console.error("[AssemblyVideoCanvas] Falling back to parametric enclosure shell:", err);
        }
      };

      void loadExternalEnclosure();

      // Responsive ResizeObserver preserving orthographic aspect ratio.
      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || cancelled) return;
        const w = Math.max(320, Math.round(entry.contentRect.width));
        const h = Math.max(180, Math.round(entry.contentRect.height));
        renderer.setSize(w, h, false);
        const nextAspect = w / h;
        const nextHalfH = Math.max(fitD / 2, fitW / (2 * nextAspect));
        const nextHalfW = nextHalfH * nextAspect;
        stage.baseHalfHeight = nextHalfH;
        stage.baseHalfWidth = nextHalfW;
        camera.left = -nextHalfW;
        camera.right = nextHalfW;
        camera.top = nextHalfH;
        camera.bottom = -nextHalfH;
        camera.updateProjectionMatrix();
        renderAtTimeInternal(timeSec);
      });
      ro.observe(container);

      renderAtTimeInternal(timeSec);
      onReady?.();

      return () => {
        cancelled = true;
        ro.disconnect();
        stageRef.current = null;
        for (const d of disposables) {
          try {
            d.dispose();
          } catch {
            // Ignore disposal errors on already-released WebGL handles.
          }
        }
        renderer.dispose();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [unit]);

    // Re-render deterministically whenever playback clock or view/camera toggles change.
    useEffect(() => {
      renderAtTimeInternal(timeSec);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [timeSec, viewMode, cameraMode, showCompletedWires, timeline]);

    return (
      <div
        ref={containerRef}
        data-testid="assembly-video-canvas"
        aria-label={`Top-down 3D assembly view for ${unit.label}`}
        className={
          className ??
          "relative aspect-video w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
        }
      />
    );
  }
);
