import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { audit, logEvent, q } from "@/lib/db";
import { ensureTwinscanSecret, verifyTwinscanWebhookSignature } from "@/lib/twinscan/client";

const SAFE_EVENT_RE = /[^a-zA-Z0-9._-]/g;

function sanitizeEventName(raw: string): string {
  const cleaned = raw.trim().replace(SAFE_EVENT_RE, "_").slice(0, 60);
  return cleaned || "event";
}

/**
 * Receives signed asynchronous job and envelope webhooks from TwinScan Studio.
 *
 * Authenticates via `X-Shipwright-Signature: sha256=<hmac_hex>` using
 * `SHIPWRIGHT_SHARED_SECRET` (constant-time verification over raw request bytes),
 * then records the event in Shipwright's `events` / `audit_log` tables.
 */
export const POST = route.open(async (req: Request) => {
  const secret = await ensureTwinscanSecret();
  if (!secret) {
    console.error("[twinscan.webhook] Rejected webhook: TwinScan shared secret is not configured.");
    return NextResponse.json(
      { configured: false, ok: false, error: "TwinScan shared secret is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-shipwright-signature");
  if (!verifyTwinscanWebhookSignature(rawBody, signature, secret)) {
    console.error("[twinscan.webhook] Rejected webhook with missing or invalid X-Shipwright-Signature.");
    return NextResponse.json({ ok: false, error: "Invalid webhook signature." }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "Webhook body must be a JSON object." }, { status: 400 });
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Webhook body must be valid JSON." }, { status: 400 });
  }

  const headerEvent = req.headers.get("x-shipwright-event") ?? "";
  const bodyEvent = typeof payload.event === "string" ? payload.event : "";
  const eventName = sanitizeEventName(headerEvent || bodyEvent);
  const data =
    payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
      ? (payload.data as Record<string, unknown>)
      : {};

  const projectId =
    typeof data.project_id === "string"
      ? data.project_id.trim().slice(0, 128)
      : typeof payload.project_id === "string"
        ? payload.project_id.trim().slice(0, 128)
        : "";
  const jobType = typeof data.job_type === "string" ? data.job_type : null;
  const artifactFilename = typeof data.artifact_filename === "string" ? data.artifact_filename : null;
  const artifactSha256 = typeof data.artifact_sha256 === "string" ? data.artifact_sha256 : null;

  const action = `twinscan.webhook.${eventName}`.slice(0, 80);
  const summary = `TwinScan webhook ${eventName}${projectId ? ` (${projectId})` : ""}${artifactFilename ? ` · ${artifactFilename}` : ""}`;
  const detail = {
    event: eventName,
    timestamp: typeof payload.timestamp === "number" ? payload.timestamp : null,
    twinscan_project_id: projectId || null,
    job_type: jobType,
    artifact_filename: artifactFilename,
    artifact_sha256: artifactSha256,
    ok: typeof data.ok === "boolean" ? data.ok : null,
  };

  try {
    let linkedShipwrightProject = false;
    if (projectId) {
      const existing = await q<{ id: string }>("SELECT id FROM projects WHERE id = $1", [projectId]);
      linkedShipwrightProject = existing.length > 0;
    }

    if (linkedShipwrightProject) {
      await logEvent(projectId, action, summary, detail);
    } else {
      await audit({
        actor: "twinscan-webhook",
        projectId,
        action,
        summary,
        detail,
      });
    }
  } catch (err) {
    console.error("[twinscan.webhook] Failed to persist webhook audit event:", err);
  }

  return NextResponse.json({ ok: true, received: true, event: eventName, projectId }, { status: 200 });
});
