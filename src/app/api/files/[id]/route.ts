import { NextResponse } from "next/server";
import { logEventIn, q, tx } from "@/lib/db";
import { notFound, recordId, route } from "@/lib/api/route";
import { byteRange } from "@/lib/voice/range";

type Ctx = { params: Promise<{ id: string }> };

/**
 * MIME types a browser may render inline when `?inline=1` is requested.
 * Never includes script-capable types such as `text/html` or `image/svg+xml`.
 */
const INLINE = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "video/webm",
  "video/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
]);

/**
 * Extracts the normalized base MIME type without parameters (e.g. `;codecs=...`).
 *
 * @param mime Raw MIME type string stored with the file.
 * @returns Lowercased, trimmed base `type/subtype` string.
 */
function baseMimeType(mime: string): string {
  return mime.split(";")[0]?.trim().toLowerCase() ?? "";
}

/**
 * Checks whether an HTTP `If-None-Match` header matches the given entity tag.
 *
 * @param header Value of the `If-None-Match` request header, if present.
 * @param etag Strong quoted ETag for the file (e.g. `"<sha256>"`).
 * @returns True when the client already holds a matching representation.
 */
function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some((tag) => {
    const trimmed = tag.trim();
    return trimmed === "*" || trimmed.replace(/^W\//, "") === etag;
  });
}

/**
 * Streams a stored file by numeric ID with inline media support, ETag caching,
 * and HTTP byte-range (`206 Partial Content` / `416 Range Not Satisfiable`) handling.
 *
 * @param req Incoming HTTP request (supports `?inline=1`, `If-None-Match`, and `Range`).
 * @param ctx Route context containing the file `id` parameter.
 * @returns File response (`200`, `206`, `304`, or `416`).
 */
export const GET = route(async (req: Request, { params }: Ctx) => {
  const id = recordId((await params).id, "That file");
  const rows = await q<{ name: string; mime: string; bytes: Buffer; sha256: string }>(
    "SELECT name, mime, bytes, sha256 FROM files WHERE id=$1",
    [id]
  );
  if (!rows.length) throw notFound("That file");
  const f = rows[0];
  const etag = `"${f.sha256}"`;
  const inline = new URL(req.url).searchParams.get("inline") === "1" && INLINE.has(baseMimeType(f.mime));
  const safeName = f.name.replace(/[^\w.\- ]/g, "_");
  const headers: Record<string, string> = {
    "Content-Type": f.mime,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safeName}"`,
    "Accept-Ranges": "bytes",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  };

  if (matchesIfNoneMatch(req.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }

  const size = f.bytes.length;
  const range = byteRange(req.headers.get("range"), size);
  if (range === "unsatisfiable" || (range !== null && range.end < range.start)) {
    return new NextResponse(null, {
      status: 416,
      headers: {
        ...headers,
        "Content-Range": `bytes */${size}`,
      },
    });
  }

  if (range) {
    const slice = f.bytes.subarray(range.start, range.end + 1);
    return new NextResponse(new Uint8Array(slice), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Content-Length": String(slice.length),
      },
    });
  }

  return new NextResponse(new Uint8Array(f.bytes), {
    status: 200,
    headers: {
      ...headers,
      "Content-Length": String(size),
    },
  });
});

/**
 * Deletes a stored file by numeric ID and records a `file.removed` audit event.
 *
 * @param _req Incoming HTTP request.
 * @param ctx Route context containing the file `id` parameter.
 * @returns JSON `{ ok: true }` response when deleted.
 */
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const id = recordId((await params).id, "That file");
  await tx(async (c) => {
    const res = await c.query<{ project_id: string; name: string; kind: string; size: number; sha256: string }>(
      "DELETE FROM files WHERE id=$1 RETURNING project_id, name, kind, size, sha256",
      [id]
    );
    const f = res.rows[0];
    if (!f) throw notFound("That file");
    await logEventIn(c, f.project_id, "file.removed", `Removed file ${f.name}`, {
      fileId: id,
      before: { name: f.name, kind: f.kind, size: f.size, sha256: f.sha256 },
    });
  });
  return NextResponse.json({ ok: true });
});
