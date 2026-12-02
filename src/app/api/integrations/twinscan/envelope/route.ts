import { NextResponse } from "next/server";
import { z } from "zod";
import { body as readBody, HttpError, route, sessionOf } from "@/lib/api/route";
import { audit } from "@/lib/db";
import {
  getTwinscanEnvelope,
  HARDWARE_ENVELOPE_SCHEMA_VERSION,
  syncTwinscanEnvelope,
} from "@/lib/twinscan/client";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

const envelopeSyncBody = z.object({
  envelope: z
    .object({
      schema_version: z.literal(HARDWARE_ENVELOPE_SCHEMA_VERSION),
      family_id: z.string().min(1).max(128).optional(),
      family_name: z.string().max(200).optional(),
      units: z.array(z.record(z.string(), z.unknown())).min(1),
    })
    .passthrough(),
  force: z.boolean().optional().default(false),
  projectId: z.string().trim().max(128).optional(),
});

/**
 * Fetches a linked TwinScan Studio project's canonical `hardware.envelope/v2` payload.
 *
 * Query params:
 * - `projectId` (required): TwinScan Studio project ID (e.g. `mb_6aba1e9c`).
 * - `includeSiblings` (optional, default `"true"`): include linked product-family units.
 */
export const GET = route(async (req: Request) => {
  const session = sessionOf(req);
  const url = new URL(req.url);
  const projectId = (url.searchParams.get("projectId") ?? "").trim();
  if (!projectId || projectId.length > 128) {
    throw new HttpError(400, "Query parameter projectId is required (1-128 chars).");
  }
  const includeSiblingsParam = (url.searchParams.get("includeSiblings") ?? "true").trim().toLowerCase();
  const includeSiblings = includeSiblingsParam !== "false" && includeSiblingsParam !== "0";

  const workspaceId = await resolveSessionWorkspaceId(session);
  const result = await getTwinscanEnvelope(projectId, {
    includeSiblings,
    actor: session.username,
    workspaceId,
    projectId,
  });

  if (!result.configured) {
    return NextResponse.json(result, { status: 200 });
  }
  if (!result.ok && result.status === 404) {
    return NextResponse.json(result, { status: 200 });
  }
  if (!result.ok) {
    return NextResponse.json(result, { status: result.status && result.status >= 400 && result.status < 500 ? result.status : 502 });
  }
  return NextResponse.json(result, { status: 200 });
});

/**
 * Synchronizes a `hardware.envelope/v2` payload from Shipwright into TwinScan Studio.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const b = await readBody(req, envelopeSyncBody);

  const workspaceId = await resolveSessionWorkspaceId(session);
  const result = await syncTwinscanEnvelope(b.envelope, {
    force: b.force,
    projectId: b.projectId ?? b.envelope.family_id ?? "",
    actor: session.username,
    workspaceId,
  });

  if (!result.configured) {
    return NextResponse.json(result, { status: 503 });
  }
  if (result.conflict) {
    return NextResponse.json(result, { status: 409 });
  }
  if (!result.ok) {
    return NextResponse.json(result, { status: result.status && result.status >= 400 && result.status < 500 ? result.status : 502 });
  }

  try {
    await audit({
      actor: session.username,
      projectId: b.projectId ?? "",
      action: "twinscan.envelope.synced",
      summary: `Synced TwinScan envelope (${result.updated_project_ids?.length ?? 0} unit(s))`,
      detail: {
        family_id: b.envelope.family_id ?? null,
        updated_project_ids: result.updated_project_ids ?? [],
        revision_seq: result.envelope?.revision?.seq ?? null,
      },
    });
  } catch (err) {
    console.error("[twinscan.envelope] Failed to write audit log entry:", err);
  }

  return NextResponse.json(result, { status: 200 });
});
