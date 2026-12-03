import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import {
  detectTranscodeCapability,
  detectVoiceCapability,
  loadProjectAssemblyContext,
  type SavedAssemblyVideo,
} from "@/lib/assembly/server";
import { getTwinscanHealth, resolveTwinscanUrl } from "@/lib/twinscan/client";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Returns the concept's Virtual Assembly readiness verdict, full `AssemblyPlan`,
 * deterministic `designFingerprint`, active voice synthesis tier, optional MP4
 * transcode availability, and saved assembly videos with staleness flags.
 *
 * @param _req Incoming HTTP request.
 * @param ctx Route context containing the Shipwright concept `id`.
 * @returns JSON readiness, plan, capabilities, and saved videos payload.
 */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const ctx = await loadProjectAssemblyContext(id);

  // Run at most one lightweight TwinScan health probe to share between voice & transcode detection.
  const twinscanUrl = await resolveTwinscanUrl().catch((err) => {
    console.error("[assembly.readiness] Failed to resolve TwinScan URL:", err);
    return null;
  });
  const twinscanHealth = twinscanUrl
    ? await getTwinscanHealth({ timeoutMs: 2_500, maxRetries: 1 }).catch((err) => {
        console.error("[assembly.readiness] TwinScan health probe failed:", err);
        return null;
      })
    : null;

  const [voice, transcode] = await Promise.all([
    detectVoiceCapability({ twinscanHealth }),
    detectTranscodeCapability({ twinscanHealth }),
  ]);

  const savedVideosByUnit: Record<string, SavedAssemblyVideo[]> = {};
  for (const unit of ctx.plan.units) {
    savedVideosByUnit[unit.unitId] = [];
  }
  for (const video of ctx.savedVideos) {
    if (!savedVideosByUnit[video.unitId]) {
      savedVideosByUnit[video.unitId] = [];
    }
    savedVideosByUnit[video.unitId].push(video);
  }

  return NextResponse.json({
    projectId: ctx.project.id,
    projectName: ctx.project.name,
    stage: ctx.project.stage,
    designFingerprint: ctx.readiness.designFingerprint,
    readiness: ctx.readiness,
    plan: ctx.plan,
    voice,
    transcode,
    savedVideos: ctx.savedVideos,
    savedVideosByUnit,
  });
});
