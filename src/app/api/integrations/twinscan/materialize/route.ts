import { NextResponse } from "next/server";
import { z } from "zod";
import { body as readBody, requireProject, route, sessionOf } from "@/lib/api/route";
import { materializeTwinscanToShipwright } from "@/lib/twinscan/materialize";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

const materializeBody = z.object({
  shipwrightProjectId: z.string().trim().min(1).max(128),
  twinscanProjectId: z.string().trim().min(1).max(128),
  replaceExisting: z.boolean().optional().default(true),
});

/**
 * Atomically materializes the linked Hardware Studio project (board, placed parts, pin wiring,
 * evaluated CSG `.stl`/`.3mf` meshes, and Snapmaker U1 filament costs) into Shipwright Postgres
 * so every Stage 3–5 screen displays one consistent Concept design.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const b = await readBody(req, materializeBody);
  await requireProject(b.shipwrightProjectId);
  const workspaceId = await resolveSessionWorkspaceId(session);

  const result = await materializeTwinscanToShipwright({
    shipwrightProjectId: b.shipwrightProjectId,
    twinscanProjectId: b.twinscanProjectId,
    actor: session.username,
    workspaceId,
    replaceExisting: b.replaceExisting,
  });

  return NextResponse.json(result);
});
