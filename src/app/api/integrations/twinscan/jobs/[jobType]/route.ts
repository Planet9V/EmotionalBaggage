import { NextResponse } from "next/server";
import { z } from "zod";
import { body as readBody, HttpError, route, sessionOf } from "@/lib/api/route";
import { audit } from "@/lib/db";
import {
  runTwinscanJob,
  TWINSCAN_JOB_TYPES,
  type TwinscanJobType,
} from "@/lib/twinscan/client";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

type Ctx = { params: Promise<{ jobType: string }> };

const VALID_JOBS = new Set<string>(TWINSCAN_JOB_TYPES);

const jobRequestBody = z.object({
  project_id: z.string().trim().min(1).max(64),
  callback_url: z.string().trim().url().max(512).optional(),
  lease_id: z.string().trim().max(64).optional(),
  include_artifact_b64: z.boolean().optional().default(true),
  fmt: z.enum(["stl", "3mf"]).optional(),
  shipwright_project_id: z.string().trim().max(128).optional(),
});

/**
 * Executes an isolated TwinScan Studio engineering job (`erc`, `cad`, `snapmaker_3mf`, `pcb`, or `firmware`).
 */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const session = sessionOf(req);
  const rawType = ((await params).jobType ?? "").trim().toLowerCase();
  if (!VALID_JOBS.has(rawType)) {
    throw new HttpError(
      400,
      `Unsupported TwinScan job type "${rawType}". Choose one of: ${TWINSCAN_JOB_TYPES.join(", ")}.`
    );
  }
  const jobType = rawType as TwinscanJobType;
  const b = await readBody(req, jobRequestBody);

  const workspaceId = await resolveSessionWorkspaceId(session);
  const result = await runTwinscanJob(
    jobType,
    {
      project_id: b.project_id,
      callback_url: b.callback_url,
      lease_id: b.lease_id,
      include_artifact_b64: b.include_artifact_b64,
      fmt: b.fmt,
    },
    { actor: session.username, workspaceId, projectId: b.project_id }
  );

  if (!result.configured) {
    return NextResponse.json(result, { status: 503 });
  }
  if (!result.ok) {
    const status =
      result.status && [400, 401, 404, 409, 423].includes(result.status) ? result.status : 502;
    return NextResponse.json(result, { status });
  }

  try {
    await audit({
      actor: session.username,
      projectId: b.shipwright_project_id ?? "",
      action: `twinscan.job.${jobType}`,
      summary: `Ran TwinScan ${jobType} job for ${b.project_id}${result.artifact_filename ? ` (${result.artifact_filename})` : ""}`,
      detail: {
        twinscan_project_id: b.project_id,
        job_type: jobType,
        artifact_filename: result.artifact_filename ?? null,
        artifact_bytes_len: result.artifact_bytes_len ?? null,
        artifact_sha256: result.artifact_sha256 ?? null,
      },
    });
  } catch (err) {
    console.error(`[twinscan.jobs.${jobType}] Failed to write audit log entry:`, err);
  }

  return NextResponse.json(result, { status: 200 });
});
