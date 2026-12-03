import { NextResponse } from "next/server";
import { HttpError, notFound, requireProject, route } from "@/lib/api/route";
import { deleteAssemblyVideoRecords } from "@/lib/assembly/server";
import { logEventIn, tx } from "@/lib/db";

type Ctx = { params: Promise<{ id: string; fileId: string }> };

type ExistingVideoRow = {
  id: string | number;
  name: string;
  meta: Record<string, unknown> | null;
};

function parsePositiveInt(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Atomically deletes a saved Guided Assembly video (`kind = 'assembly-video'`),
 * its unshared `assembly-manifest` file (if any), and any linked `concept/files` rows
 * for the owning Shipwright concept, recording `assembly.video.deleted` in `events`
 * and `audit_log`.
 *
 * @param _req Incoming HTTP DELETE request.
 * @param ctx Route context containing concept `id` and numeric `fileId`.
 * @returns JSON `{ ok: true, deletedFileId, deletedManifestFileId }`.
 */
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id, fileId: rawFileId } = await params;
  await requireProject(id);

  if (!/^[1-9]\d{0,14}$/.test(rawFileId)) {
    throw new HttpError(400, "Assembly video fileId must be a positive integer.");
  }
  const fileId = Number(rawFileId);

  const result = await tx(async (c) => {
    const existingRes = await c.query<ExistingVideoRow>(
      `SELECT id, name, meta
         FROM files
        WHERE id = $1
          AND project_id = $2
          AND kind = 'assembly-video'`,
      [fileId, id]
    );
    if (!existingRes.rows.length) {
      throw notFound("That assembly video");
    }

    const row = existingRes.rows[0];
    const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
    const manifestFileId = parsePositiveInt(meta.manifestFileId);
    const unitId = typeof meta.unitId === "string" && meta.unitId.trim() ? meta.unitId.trim() : null;

    const deleted = await deleteAssemblyVideoRecords(c, id, [{ fileId, manifestFileId }]);
    const deletedManifestFileId = deleted.deletedManifestFileIds[0] ?? null;

    await logEventIn(
      c,
      id,
      "assembly.video.deleted",
      `Deleted assembly video ${row.name}${unitId ? ` (unit ${unitId})` : ""}`,
      {
        fileId,
        deletedFileId: fileId,
        deletedManifestFileId,
        fileName: row.name,
        ...(unitId ? { unitId } : {}),
      }
    );

    return {
      deletedFileId: fileId,
      deletedManifestFileId,
    };
  });

  return NextResponse.json({
    ok: true,
    ...result,
  });
});
