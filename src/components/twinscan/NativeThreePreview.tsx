"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Rendering styles supported by the native 3D hardware preview. */
export type PreviewRenderMode = "finished" | "seethrough" | "wireframe";

/** Single component rendered inside the enclosure shell. */
export interface PreviewPartBox {
  id: string;
  name: string;
  role: string;
  dimsMm: [number, number, number];
}

interface NativeThreePreviewProps {
  /** Outer enclosure dimensions `[width, depth, height]` in millimeters. */
  outerDimsMm: [number, number, number];
  /** Board and accessory boxes placed inside the enclosure. */
  parts: PreviewPartBox[];
  /** Current visual rendering mode. */
  mode: PreviewRenderMode;
  /** Optional 4-toolhead mapping label set (e.g. T0..T3). */
  toolheadMap?: Record<string, string>;
}

const ROLE_COLOR: Record<string, number> = {
  mcu: 0x166534,
  board: 0x166534,
  audio: 0x0f766e,
  speaker: 0x0f766e,
  sensor: 0x2563eb,
  imu: 0x2563eb,
  power: 0xd97706,
  battery: 0xd97706,
  actuator: 0x9333ea,
};

function colorForRole(role: string, idx: number): number {
  const low = role.toLowerCase();
  for (const [key, hex] of Object.entries(ROLE_COLOR)) {
    if (low.includes(key)) return hex;
  }
  const palette = [0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x6366f1];
  return palette[idx % palette.length] ?? 0x3b82f6;
}

/**
 * Interactive Three.js 3D hardware and multi-body enclosure preview.
 *
 * Renders the outer enclosure shell (T0 main chassis, T1 top accent inlay, T2 perimeter
 * bumper gasket), MCU board, and attached components to scale in millimeters with
 * `Finished`, `See-through`, and `Wireframe` modes plus pointer orbit and wheel zoom.
 */
export function NativeThreePreview({ outerDimsMm, parts, mode, toolheadMap }: NativeThreePreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [resetTick, setResetTick] = useState(0);

  const [wMm, dMm, hMm] = [
    Math.max(24, Number.isFinite(outerDimsMm[0]) ? outerDimsMm[0] : 80),
    Math.max(20, Number.isFinite(outerDimsMm[1]) ? outerDimsMm[1] : 56),
    Math.max(12, Number.isFinite(outerDimsMm[2]) ? outerDimsMm[2] : 20),
  ];

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      host.innerHTML = "";
      const fallback = document.createElement("p");
      fallback.className = "flex h-72 items-center justify-center p-6 text-center text-xs text-secondary";
      fallback.textContent = "WebGL is unavailable in this browser context.";
      host.appendChild(fallback);
      return;
    }

    const width = Math.max(280, host.clientWidth || 640);
    const height = Math.max(240, host.clientHeight || 340);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 1, 2000);

    const maxSpan = Math.max(wMm, dMm, hMm * 1.8, 60);
    let theta = Math.PI * 0.24;
    let phi = Math.PI * 0.32;
    let radius = maxSpan * 1.95;

    const updateCamera = () => {
      const clampedPhi = Math.max(0.15, Math.min(Math.PI * 0.48, phi));
      camera.position.set(
        radius * Math.sin(clampedPhi) * Math.cos(theta),
        radius * Math.cos(clampedPhi) + hMm * 0.35,
        radius * Math.sin(clampedPhi) * Math.sin(theta)
      );
      camera.lookAt(0, hMm * 0.42, 0);
    };
    updateCamera();

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
    keyLight.position.set(120, 180, 110);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.45);
    fillLight.position.set(-100, 60, -90);
    scene.add(fillLight);

    // Millimeter build-plate grid
    const gridSize = Math.max(140, Math.ceil(maxSpan / 20) * 40);
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / 10), 0x94a3b8, 0xe2e8f0);
    grid.position.y = 0;
    scene.add(grid);

    const root = new THREE.Group();
    scene.add(root);

    const disposables: Array<{ dispose: () => void }> = [];
    const wire = mode === "wireframe";
    const seeThrough = mode === "seethrough";

    // T0: Main chassis shell
    const chassisGeo = new THREE.BoxGeometry(wMm, hMm, dMm);
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.12,
      wireframe: wire,
      transparent: seeThrough,
      opacity: seeThrough ? 0.24 : 0.96,
      depthWrite: !seeThrough,
    });
    const chassisMesh = new THREE.Mesh(chassisGeo, chassisMat);
    chassisMesh.position.y = hMm / 2;
    root.add(chassisMesh);
    disposables.push(chassisGeo, chassisMat);

    // Crisp edges on chassis for CAD readability
    const edgeGeo = new THREE.EdgesGeometry(chassisGeo);
    const edgeMat = new THREE.LineBasicMaterial({ color: wire ? 0xe05a10 : 0x64748b });
    const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
    edgeLines.position.copy(chassisMesh.position);
    root.add(edgeLines);
    disposables.push(edgeGeo, edgeMat);

    // T1: Top accent / inlay trim plate (0.8 mm visual thickness on top face)
    const accentGeo = new THREE.BoxGeometry(wMm * 0.72, 0.8, dMm * 0.56);
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xe05a10,
      roughness: 0.4,
      metalness: 0.08,
      wireframe: wire,
      transparent: seeThrough,
      opacity: seeThrough ? 0.35 : 0.95,
    });
    const accentMesh = new THREE.Mesh(accentGeo, accentMat);
    accentMesh.position.y = hMm + 0.45;
    root.add(accentMesh);
    disposables.push(accentGeo, accentMat);

    // T2: TPU perimeter bumper / gasket band
    const bumperGeo = new THREE.BoxGeometry(wMm + 1.6, Math.min(4.2, hMm * 0.24), dMm + 1.6);
    const bumperMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.8,
      wireframe: wire,
      transparent: seeThrough,
      opacity: seeThrough ? 0.3 : 0.92,
    });
    const bumperMesh = new THREE.Mesh(bumperGeo, bumperMat);
    bumperMesh.position.y = hMm * 0.5;
    root.add(bumperMesh);
    disposables.push(bumperGeo, bumperMat);

    // Internal hardware stack (boards + accessories arranged inside chassis cavity)
    const activeParts =
      parts.length > 0
        ? parts
        : [{ id: "mcu", name: "Controller PCB", role: "mcu", dimsMm: [21, 18, 5] as [number, number, number] }];
    const cols = Math.max(1, Math.ceil(Math.sqrt(activeParts.length)));
    const innerW = Math.max(12, wMm - 10);
    const innerD = Math.max(12, dMm - 10);
    const cellW = innerW / cols;
    const rows = Math.max(1, Math.ceil(activeParts.length / cols));
    const cellD = innerD / rows;

    activeParts.slice(0, 12).forEach((part, idx) => {
      const pw = Math.min(cellW * 0.84, Math.max(6, part.dimsMm[0] || 18));
      const pd = Math.min(cellD * 0.84, Math.max(6, part.dimsMm[1] || 14));
      const ph = Math.min(Math.max(3, hMm - 5), Math.max(2.5, part.dimsMm[2] || 4));
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = -innerW / 2 + cellW * (col + 0.5);
      const z = -innerD / 2 + cellD * (row + 0.5);

      const pGeo = new THREE.BoxGeometry(pw, ph, pd);
      const pMat = new THREE.MeshStandardMaterial({
        color: colorForRole(part.role, idx),
        roughness: 0.45,
        metalness: 0.2,
        wireframe: wire,
      });
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.set(x, 2.5 + ph / 2, z);
      root.add(pMesh);
      disposables.push(pGeo, pMat);
    });

    // Pointer orbit & wheel zoom
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      theta -= dx * 0.01;
      phi = Math.max(0.15, Math.min(Math.PI * 0.48, phi - dy * 0.01));
      updateCamera();
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      radius = Math.max(maxSpan * 0.9, Math.min(maxSpan * 5, radius + e.deltaY * 0.15));
      updateCamera();
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const nextW = Math.max(280, host.clientWidth || 640);
            const nextH = Math.max(240, host.clientHeight || 340);
            camera.aspect = nextW / nextH;
            camera.updateProjectionMatrix();
            renderer.setSize(nextW, nextH);
          })
        : null;
    resizeObserver?.observe(host);

    let rafId = 0;
    const renderLoop = () => {
      rafId = window.requestAnimationFrame(renderLoop);
      renderer.render(scene, camera);
    };
    renderLoop();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      for (const item of disposables) item.dispose();
      renderer.dispose();
    };
  }, [wMm, dMm, hMm, parts, mode, resetTick]);

  const toolheadEntries = Object.entries(toolheadMap ?? {});

  return (
    <div className="relative overflow-hidden rounded-xl border border-hairline bg-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-secondary">
          <span>
            Envelope: {wMm.toFixed(1)} × {dMm.toFixed(1)} × {hMm.toFixed(1)} mm
          </span>
          <span>·</span>
          <span>{parts.length} hardware item{parts.length === 1 ? "" : "s"}</span>
        </div>
        <Button
          size="chip"
          variant="outline"
          onClick={() => setResetTick((n) => n + 1)}
          aria-label="Reset 3D preview camera"
        >
          <RotateCcw className="h-3 w-3" aria-hidden />
          Reset view
        </Button>
      </div>

      <div
        ref={hostRef}
        className="h-72 w-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive Three.js 3D hardware and enclosure preview"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-surface px-3 py-2">
        <p className="font-mono text-[10px] text-muted">
          Drag to orbit · scroll to zoom · 10 mm grid
        </p>
        {toolheadEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {toolheadEntries.map(([head, label]) => (
              <span
                key={head}
                className="rounded border border-hairline bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-secondary"
              >
                <strong className="text-primary">{head}</strong> {label}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
