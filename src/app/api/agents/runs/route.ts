import { NextResponse } from "next/server";
import { z } from "zod";
import { body, HttpError, requireProject, route, sessionOf } from "@/lib/api/route";
import { AGENT_REGISTRY } from "@/lib/agents/registry";
import { executeAgentRun, listAgentRuns } from "@/lib/agents/runner";
import { getCreditSummary, getSubscription } from "@/lib/billing/subscriptions";

const RunInputSchema = z
  .object({
    projectId: z.string().trim().min(1).max(80),
    agentKey: z.string().trim().min(1).max(64),
    customPrompt: z.string().trim().max(500).optional(),
  })
  .strict();

/**
 * Lists Dual-Fleet agent definitions, recent agent runs for a project, and current AI credit balance.
 */
export const GET = route(async (req: Request) => {
  const session = sessionOf(req);
  const projectId = new URL(req.url).searchParams.get("projectId")?.trim() ?? "";
  await requireProject(projectId);

  const scopeKey = `user:${session.username}`;
  const sub = await getSubscription(scopeKey);
  const planKey = sub?.status === "active" || sub?.status === "trialing" ? sub.planKey : "maker";
  const [runs, credits] = await Promise.all([listAgentRuns(projectId), getCreditSummary(scopeKey, planKey)]);

  return NextResponse.json({
    agents: AGENT_REGISTRY,
    runs,
    credits,
    subscription: sub,
  });
});

/**
 * Executes a Dual-Fleet agent run for `projectId`, atomically debiting plan AI credits and staging a draft.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const input = await body(req, RunInputSchema);
  await requireProject(input.projectId);

  const scopeKey = `user:${session.username}`;
  const sub = await getSubscription(scopeKey);
  const planKey = sub?.status === "active" || sub?.status === "trialing" ? sub.planKey : "maker";
  const result = await executeAgentRun({
    projectId: input.projectId,
    agentKey: input.agentKey,
    scopeKey,
    planKey,
    customPrompt: input.customPrompt,
  });

  if (!result.ok) {
    throw new HttpError(result.status, result.error, { credits: result.credits });
  }
  return NextResponse.json({ ok: true, run: result.run, credits: result.credits }, { status: 201 });
});
