import { NextResponse } from "next/server";
import { z } from "zod";
import { body as readBody, route, sessionOf } from "@/lib/api/route";
import { verifyTwinscanClaims } from "@/lib/twinscan/client";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

const claimSchema = z.object({
  id: z.string().trim().min(1).max(64),
  query: z.string().trim().min(2).max(400),
  claim_text: z.string().max(600).optional(),
  topic: z.string().max(64).optional(),
  board_id: z.string().max(32).optional(),
});

const verifyClaimsBody = z.object({
  projectId: z.string().trim().max(128).optional(),
  claims: z.array(claimSchema).min(1).max(12),
  research_model: z.string().trim().max(128).optional(),
});

/**
 * Proxies engineering claims to TwinScan Studio for live Perplexity/OpenRouter verification.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const b = await readBody(req, verifyClaimsBody);

  const workspaceId = await resolveSessionWorkspaceId(session);
  const result = await verifyTwinscanClaims(b.claims, {
    researchModel: b.research_model,
    projectId: b.projectId ?? "",
    actor: session.username,
    workspaceId,
  });

  if (!result.configured) {
    return NextResponse.json(result, { status: 503 });
  }
  if (!result.ok) {
    return NextResponse.json(result, { status: result.status && result.status >= 400 && result.status < 500 ? result.status : 502 });
  }
  return NextResponse.json(result, { status: 200 });
});
