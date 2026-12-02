/**
 * Multi-tenant workspace resolution for Hardware Engine (TwinScan) JWT claims.
 */
import type { AppSession } from "@/lib/api/route";
import { ownerPool } from "@/lib/db";
import { activeWorkspace } from "@/lib/auth2/workspaces/store";

/**
 * Resolves the active tenant workspace identifier for a verified Shipwright session.
 *
 * Under Better Auth (`kind === "auth2"`), resolves the user's active organization ID
 * from PostgreSQL. Under single-tenant legacy sign-in (`kind === "old"`), returns `"default"`.
 *
 * @param session - Authenticated session returned by `sessionOf(req)`.
 * @returns Non-empty workspace ID embedded in the Hardware Engine HS256 JWT.
 */
export async function resolveSessionWorkspaceId(session: AppSession): Promise<string> {
  if (session.kind !== "auth2") {
    return "default";
  }
  try {
    const membership = await activeWorkspace(ownerPool(), {
      id: session.sessionId,
      userId: session.userId,
    });
    return membership.workspaceId;
  } catch (err) {
    console.error("[twinscan.workspace] Failed to resolve active workspace for auth2 session:", err);
    return `ws-user-${session.userId}`;
  }
}
