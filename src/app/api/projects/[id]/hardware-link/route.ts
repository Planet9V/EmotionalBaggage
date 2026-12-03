import { NextResponse } from "next/server";
import { z } from "zod";
import { body as readBody, requireProject, route, sessionOf } from "@/lib/api/route";
import { audit } from "@/lib/db";
import {
  getConceptHardwareLink,
  listConceptHardwareLinks,
  setConceptHardwareLink,
} from "@/lib/twinscan/link";

type Ctx = { params: Promise<{ id: string }> };

const putHardwareLinkBody = z.object({
  twinscanProjectId: z.string().trim().min(1).max(128),
  familyId: z.string().trim().max(128).nullable().optional(),
});

/**
 * Reads the Concept's 1:1 Hardware Studio project binding from Shipwright Postgres.
 */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  await requireProject(id);
  const [link, conceptByTwinscanId] = await Promise.all([
    getConceptHardwareLink(id),
    listConceptHardwareLinks(),
  ]);
  return NextResponse.json({ link, conceptByTwinscanId });
});

/**
 * Persists the Concept's 1:1 Hardware Studio project binding in Shipwright Postgres `settings`.
 */
export const PUT = route(async (req: Request, { params }: Ctx) => {
  const session = sessionOf(req);
  const { id } = await params;
  await requireProject(id);
  const b = await readBody(req, putHardwareLinkBody);
  const existing = await getConceptHardwareLink(id);
  const link = await setConceptHardwareLink(id, {
    twinscanProjectId: b.twinscanProjectId,
    familyId: b.familyId !== undefined ? b.familyId : existing?.familyId ?? null,
    lastSyncedRev: existing?.lastSyncedRev ?? null,
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    lastMaterializedSummary: existing?.lastMaterializedSummary ?? null,
  });

  try {
    await audit({
      actor: session.username,
      projectId: id,
      action: "hardware.link.updated",
      summary: `Linked concept ${id} -> Hardware Studio project ${link.twinscanProjectId}`,
      detail: { twinscanProjectId: link.twinscanProjectId, familyId: link.familyId ?? null },
    });
  } catch (err) {
    console.error("[hardware-link] Failed to write audit log entry:", err);
  }

  return NextResponse.json({ ok: true, link });
});
