import { NextResponse } from "next/server";
import { route, sessionOf } from "@/lib/api/route";
import { getTwinscanHealth } from "@/lib/twinscan/client";

/**
 * Reports TwinScan Studio bridge connectivity and capabilities.
 *
 * Always returns HTTP 200 with `{ configured: false, ok: false }` when `TWINSCAN_API_URL`
 * is unset so Shipwright views degrade cleanly without browser errors.
 */
export const GET = route(async (req: Request) => {
  const session = sessionOf(req);
  const result = await getTwinscanHealth({ actor: session.username });
  return NextResponse.json(result, { status: 200 });
});
