import { NextResponse } from "next/server";
import { HttpError, route, sessionOf } from "@/lib/api/route";
import { normalizeAllowedProxyPath, proxyTwinscanRequest } from "@/lib/twinscan/client";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";

type Ctx = { params: Promise<{ path: string[] }> };
type ProxyMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

const PROXY_ROUTE_OPTS = {
  maxBodyBytes: 16 * 1024 * 1024,
  tooLarge: "Upload exceeds the 16 MB Hardware Engine proxy limit.",
};

function extractProjectIdFromPath(path: string): string {
  const match = path.match(/\/projects\/([^/]+)/);
  if (!match?.[1]) return "";
  try {
    return decodeURIComponent(match[1]).slice(0, 128);
  } catch {
    return match[1].slice(0, 128);
  }
}

async function handleProxy(method: ProxyMethod, req: Request, { params }: Ctx): Promise<Response> {
  const session = sessionOf(req);
  const segments = (await params).path ?? [];
  const normalizedPath = normalizeAllowedProxyPath(segments);
  if (!normalizedPath) {
    throw new HttpError(
      403,
      "Blocked by Hardware Engine proxy allowlist. Only /api/microbit/..., /api/integrations/shipwright/..., and /api/policy/... are permitted."
    );
  }

  const reqUrl = new URL(req.url);
  const pathWithQuery = `${normalizedPath}${reqUrl.search}`;
  const workspaceId = await resolveSessionWorkspaceId(session);
  const projectId = extractProjectIdFromPath(normalizedPath);

  let bodyBytes: Uint8Array | undefined;
  if (method !== "GET" && req.body) {
    bodyBytes = new Uint8Array(await req.arrayBuffer());
  }

  const upstream = await proxyTwinscanRequest(
    method,
    pathWithQuery,
    {
      body: bodyBytes,
      contentType: req.headers.get("content-type"),
      accept: req.headers.get("accept"),
    },
    {
      workspaceId,
      projectId,
      actor: session.username,
    }
  );

  const headers: Record<string, string> = {
    "Content-Type": upstream.contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (upstream.contentDisposition) {
    headers["Content-Disposition"] = upstream.contentDisposition;
  }

  return new NextResponse(new Uint8Array(upstream.body), {
    status: upstream.status,
    headers,
  });
}

/** Authenticated GET proxy to allowlisted Hardware Engine routes (JSON and binary artifacts). */
export const GET = route(
  (req: Request, ctx: Ctx) => handleProxy("GET", req, ctx),
  PROXY_ROUTE_OPTS
);

/** Authenticated POST proxy to allowlisted Hardware Engine routes (JSON, multipart, and binary exports). */
export const POST = route(
  (req: Request, ctx: Ctx) => handleProxy("POST", req, ctx),
  PROXY_ROUTE_OPTS
);

/** Authenticated PUT proxy to allowlisted Hardware Engine routes. */
export const PUT = route(
  (req: Request, ctx: Ctx) => handleProxy("PUT", req, ctx),
  PROXY_ROUTE_OPTS
);

/** Authenticated PATCH proxy to allowlisted Hardware Engine routes. */
export const PATCH = route(
  (req: Request, ctx: Ctx) => handleProxy("PATCH", req, ctx),
  PROXY_ROUTE_OPTS
);

/** Authenticated DELETE proxy to allowlisted Hardware Engine routes. */
export const DELETE = route(
  (req: Request, ctx: Ctx) => handleProxy("DELETE", req, ctx),
  PROXY_ROUTE_OPTS
);
