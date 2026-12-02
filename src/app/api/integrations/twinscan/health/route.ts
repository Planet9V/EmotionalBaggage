import { NextResponse } from "next/server";
import { route, sessionOf } from "@/lib/api/route";
import { getTwinscanHealth } from "@/lib/twinscan/client";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

/**
 * Reports Hardware Engine (TwinScan) bridge connectivity and capabilities.
 *
 * Always returns HTTP 200 with `{ configured: false, ok: false }` when neither
 * `TWINSCAN_API_URL` nor `PLANNER_URL` is configured so views degrade cleanly.
 */
export const GET = route(async (req: Request) => {
  const session = sessionOf(req);
  const workspaceId = await resolveSessionWorkspaceId(session);
  const result = await getTwinscanHealth({ actor: session.username, workspaceId });
  return NextResponse.json(result, { status: 200 });
});
