import { NextResponse } from "next/server";
import { z } from "zod";
import { body, notFound, recordId, route } from "@/lib/api/route";
import { updateAgentRunStatus } from "@/lib/agents/runner";

type Ctx = { params: Promise<{ id: string }> };

const PatchRunSchema = z
  .object({
    status: z.enum(["approved", "rejected", "executed"]),
    recipientEmail: z.string().trim().email().optional(),
  })
  .strict();

/**
 * Transitions an agent run (`approved`, `rejected`, or `executed`) with HITL enforcement.
 */
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const id = recordId((await params).id, "That agent run");
  const input = await body(req, PatchRunSchema);
  const updated = await updateAgentRunStatus(id, input.status, input.recipientEmail);
  if (!updated) throw notFound("That agent run");
  return NextResponse.json({ ok: true, run: updated.run, mailResult: updated.mailResult });
});
