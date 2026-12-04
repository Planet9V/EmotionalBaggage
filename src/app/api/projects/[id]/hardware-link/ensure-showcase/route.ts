import { NextResponse } from "next/server";
import { requireProject, route, sessionOf } from "@/lib/api/route";
import { proxyTwinscanRequest } from "@/lib/twinscan/client";
import { materializeTwinscanToShipwright } from "@/lib/twinscan/materialize";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

type Ctx = { params: Promise<{ id: string }> };

interface EnsureShowcaseResponse {
  ok: boolean;
  created: boolean;
  workspace_id: string;
  family_id: string;
  unit_a_project_id: string;
  unit_b_project_id: string;
}

/**
 * Provisions (or resolves existing) workspace-scoped Unit A + Unit B Pro Duo showcase projects
 * in TwinScan Hardware Studio and materializes both units cleanly into Shipwright Postgres.
 */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const session = sessionOf(req);
  const { id } = await params;
  await requireProject(id);
  const workspaceId = await resolveSessionWorkspaceId(session);

  const res = await proxyTwinscanRequest("POST", "/api/integrations/shipwright/showcase/ensure", {}, {
    workspaceId,
    projectId: id,
    actor: session.username,
  });
  if (res.status < 200 || res.status >= 300) {
    const detail = Buffer.from(res.body).toString("utf8").slice(0, 300);
    return NextResponse.json(
      { error: `Hardware Studio showcase provisioning failed (HTTP ${res.status}): ${detail}` },
      { status: res.status >= 400 ? res.status : 502 }
    );
  }

  const ensured = JSON.parse(Buffer.from(res.body).toString("utf8")) as EnsureShowcaseResponse;
  const materialized = await materializeTwinscanToShipwright({
    shipwrightProjectId: id,
    twinscanProjectId: ensured.unit_a_project_id,
    actor: session.username,
    workspaceId,
    replaceExisting: true,
  });

  return NextResponse.json({
    ok: true,
    created: ensured.created,
    workspaceId: ensured.workspace_id,
    familyId: ensured.family_id,
    unitAProjectId: ensured.unit_a_project_id,
    unitBProjectId: ensured.unit_b_project_id,
    materialized,
  });
});
