import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeTwinscanWebhookSignature,
  ensureTwinscanSecret,
  getTwinscanConfig,
  getTwinscanEnvelope,
  getTwinscanHealth,
  HARDWARE_ENVELOPE_SCHEMA_VERSION,
  mintShipwrightJwt,
  normalizeAllowedProxyPath,
  proxyTwinscanRequest,
  resolveTwinscanUrl,
  runTwinscanJob,
  submitTwinscanFieldTest,
  syncTwinscanEnvelope,
  verifyTwinscanClaims,
  verifyTwinscanWebhookSignature,
  type HardwareEnvelopeV2,
} from "./client";
import { summarizeTwinscanEnvelope } from "./economics";

const dbMocks = vi.hoisted(() => ({
  q: vi.fn(),
  audit: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  q: dbMocks.q,
  audit: dbMocks.audit,
  logEvent: dbMocks.logEvent,
}));

const SAMPLE_ENVELOPE: HardwareEnvelopeV2 = {
  schema_version: HARDWARE_ENVELOPE_SCHEMA_VERSION,
  family_id: "fam_pro_duo",
  family_name: "Emotional Baggage Pro Duo",
  revision: { seq: 3, sha256: "abc123", source: "twinscan" },
  decisions: [{ id: "dec_mcu_1", topic: "mcu", unit_id: "unit_a", choice: "xiao_esp32s3", status: "locked" }],
  units: [
    {
      unit_id: "unit_a",
      project_id: "mb_6aba1e9c",
      name: "Carry-On Pro (Unit A)",
      board_id: "xiao_esp32s3",
      product_family: { family_id: "fam_pro_duo", unit_role: "Unit A" },
      bom: [
        {
          item_id: "xiao_esp32s3",
          name: "Seeed XIAO ESP32-S3",
          role: "mcu",
          qty: 1,
          cost_usd: 7.49,
          dims_mm: [21, 17.8, 7.2],
          in_stock: true,
          claim_ids: [],
        },
      ],
      wiring: [],
      erc: { ok: true, conflicts: [], warnings: [] },
      mechanics: {
        printer_id: "snapmaker_u1",
        outer_dims_mm: [82.0, 56.0, 18.4],
        estimated_filament_g: 36.4,
        filament_cost_usd: 0.91,
        collision_count: 0,
        enclosure_config: {},
        cad_document: {},
        toolhead_map: {
          T0: "PETG Peanut Brown (Chassis · 240C)",
          T1: "PETG Cream (Embossed Mark & Stitch Trim)",
          T2: "TPU 95A Black (40mm Speaker Gasket & Corner Bumpers)",
          T3: "PVA (Sealed Baffle & USB-C Bridge Supports)",
        },
      },
      behavior: { sim_rules: [], code_sha256: "deadbeef" },
      unit_cost_rollup: {
        prototype_bom_usd: 26.85,
        filament_cost_usd: 0.91,
        total_prototype_unit_usd: 27.76,
        fba_small_standard_compliant: true,
      },
    },
  ],
  economics: {
    total_prototype_cost_usd: 27.76,
    total_filament_g: 36.4,
    recommended_printer: "snapmaker_u1",
    sku_ladder: [
      { sku: "Baggage Tag (Robotic Solo)", retail_usd: 24.99, cogs_1k_usd: 6.5, dtc_margin_pct: 74.0 },
      { sku: "Carry-On Pro (Studio Voice)", retail_usd: 49.99, cogs_1k_usd: 14.5, dtc_margin_pct: 71.0 },
    ],
  },
  claims: [],
};

const ORIG_ENV = {
  TWINSCAN_API_URL: process.env.TWINSCAN_API_URL,
  PLANNER_URL: process.env.PLANNER_URL,
  DATABASE_URL: process.env.DATABASE_URL,
  SHIPWRIGHT_SHARED_SECRET: process.env.SHIPWRIGHT_SHARED_SECRET,
  NEXT_PUBLIC_TWINSCAN_STUDIO_URL: process.env.NEXT_PUBLIC_TWINSCAN_STUDIO_URL,
};

function decodeB64UrlJson<T>(segment: string): T {
  const pad = "=".repeat((4 - (segment.length % 4)) % 4);
  const b64 = segment.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return JSON.parse(Buffer.from(b64, "base64").toString("utf8")) as T;
}

beforeEach(() => {
  delete process.env.TWINSCAN_API_URL;
  delete process.env.PLANNER_URL;
  delete process.env.DATABASE_URL;
  delete process.env.SHIPWRIGHT_SHARED_SECRET;
  delete process.env.NEXT_PUBLIC_TWINSCAN_STUDIO_URL;
  dbMocks.q.mockReset();
  dbMocks.audit.mockReset();
  dbMocks.logEvent.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(ORIG_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("TwinScan HS256 JWT minting & HMAC webhook verification", () => {
  it("mints a valid HS256 JWT matching TwinScan Studio's contract", () => {
    const secret = "super_secret_bridge_key_2026";
    const token = mintShipwrightJwt({
      workspaceId: "ws_alpha",
      projectId: "mb_6aba1e9c",
      actor: "jim",
      secret,
      ttlSeconds: 300,
      nowSec: 1_700_000_000,
    });

    const parts = token.split(".");
    expect(parts).toHaveLength(3);
    const [headerB64, payloadB64, sigB64] = parts;

    expect(decodeB64UrlJson(headerB64)).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decodeB64UrlJson(payloadB64)).toEqual({
      iss: "shipwright",
      workspace_id: "ws_alpha",
      project_id: "mb_6aba1e9c",
      actor: "jim",
      iat: 1_700_000_000,
      exp: 1_700_000_300,
    });

    const expectedSig = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`${headerB64}.${payloadB64}`, "ascii")
      .digest("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    expect(sigB64).toBe(expectedSig);
  });

  it("verifies valid HMAC-SHA256 webhook signatures and rejects forged or missing ones", () => {
    const secret = "webhook_hmac_secret_123";
    const body = JSON.stringify({ event: "shipwright.job.snapmaker_3mf.completed", timestamp: 1700000000, data: { ok: true } });
    const sig = computeTwinscanWebhookSignature(body, secret);

    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifyTwinscanWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyTwinscanWebhookSignature(body + " ", sig, secret)).toBe(false);
    expect(verifyTwinscanWebhookSignature(body, sig, "wrong_secret")).toBe(false);
    expect(verifyTwinscanWebhookSignature(body, "sha256=deadbeef", secret)).toBe(false);
    expect(verifyTwinscanWebhookSignature(body, null, secret)).toBe(false);
    // Fails closed when no secret is configured or provided
    expect(verifyTwinscanWebhookSignature(body, sig)).toBe(false);
  });
});

describe("TwinScan client graceful unconfigured fallback", () => {
  it("returns { configured: false } without issuing HTTP calls when TWINSCAN_API_URL is unset", async () => {
    const fetchSpy = vi.fn();
    expect(getTwinscanConfig()).toEqual({
      configured: false,
      apiUrl: null,
      studioUrl: null,
      hasSecret: false,
    });

    const health = await getTwinscanHealth({ fetchFn: fetchSpy });
    const env = await getTwinscanEnvelope("mb_6aba1e9c", { fetchFn: fetchSpy });
    const sync = await syncTwinscanEnvelope(SAMPLE_ENVELOPE, { fetchFn: fetchSpy });
    const claims = await verifyTwinscanClaims([{ id: "c1", query: "ESP32-S3 deep sleep current" }], { fetchFn: fetchSpy });
    const job = await runTwinscanJob("snapmaker_3mf", { project_id: "mb_6aba1e9c" }, { fetchFn: fetchSpy });

    expect(health.configured).toBe(false);
    expect(health.ok).toBe(false);
    expect(env).toMatchObject({ configured: false, ok: false, linked: false, envelope: null });
    expect(sync).toMatchObject({ configured: false, ok: false });
    expect(claims).toMatchObject({ configured: false, ok: false, verified_count: 0, results: [] });
    expect(job).toMatchObject({ configured: false, ok: false, job_type: "snapmaker_3mf" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("TwinScan client retries, stderr logging, and endpoint contracts", () => {
  it("retries up to 3 times on transient errors, logs to stderr, and succeeds on the 3rd attempt", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sleepSpy = vi.fn(async () => undefined);
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Upstream busy" }), { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            service: "twinscan-shipwright-bridge",
            schema_version: HARDWARE_ENVELOPE_SCHEMA_VERSION,
            supported_jobs: ["cad", "erc", "firmware", "pcb", "snapmaker_3mf"],
          }),
          { status: 200 }
        )
      );

    const res = await getTwinscanHealth({
      apiUrl: "http://127.0.0.1:8000/",
      secret: "bridge-secret",
      actor: "tester",
      fetchFn: fetchSpy,
      sleepFn: sleepSpy,
    });

    expect(res.configured).toBe(true);
    expect(res.ok).toBe(true);
    expect(res.service).toBe("twinscan-shipwright-bridge");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(sleepSpy).toHaveBeenCalledTimes(2);
    expect(errSpy).toHaveBeenCalledTimes(2);

    const firstCallInit = fetchSpy.mock.calls[0]?.[1];
    const authHeader = (firstCallInit?.headers as Record<string, string>)?.Authorization;
    expect(authHeader).toMatch(/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("does not retry non-transient 409 conflicts on envelope sync", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Stale revision seq 1 < stored 3" }), { status: 409 }));

    const res = await syncTwinscanEnvelope(SAMPLE_ENVELOPE, {
      apiUrl: "http://127.0.0.1:8000",
      secret: "bridge-secret",
      fetchFn: fetchSpy,
      sleepFn: async () => undefined,
    });

    expect(res.configured).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.conflict).toBe(true);
    expect(res.status).toBe(409);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("fetches envelope, verifies claims, runs snapmaker_3mf job, and summarizes economics", async () => {
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, envelope: SAMPLE_ENVELOPE }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            verified_count: 1,
            results: [{ id: "c1", status: "verified", provider: "perplexity", summary: "Confirmed 14uA deep sleep.", citations: ["https://example.com"] }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            job_type: "snapmaker_3mf",
            project_id: "mb_6aba1e9c",
            artifact_filename: "mb_6aba1e9c.3mf",
            artifact_bytes_len: 1024,
            artifact_sha256: "a".repeat(64),
            artifact_b64: Buffer.from("3mf-bytes").toString("base64"),
            summary: { printer_id: "snapmaker_u1" },
          }),
          { status: 200 }
        )
      );

    const env = await getTwinscanEnvelope("mb_6aba1e9c", { apiUrl: "http://127.0.0.1:8000", fetchFn: fetchSpy });
    expect(env.ok).toBe(true);
    expect(env.envelope?.units).toHaveLength(1);

    const summary = summarizeTwinscanEnvelope(env.envelope!);
    expect(summary.totalPrototypeBomUsd).toBe(26.85);
    expect(summary.totalFilamentGrams).toBe(36.4);
    expect(summary.totalFilamentCostUsd).toBe(0.91);
    expect(summary.totalPrototypeCostUsd).toBe(27.76);
    expect(summary.allErcOk).toBe(true);
    expect(summary.units[0]?.fbaSmallStandardCompliant).toBe(true);

    const verify = await verifyTwinscanClaims(
      [{ id: "c1", query: "XIAO ESP32-S3 deep sleep current", board_id: "xiao_esp32s3" }],
      { apiUrl: "http://127.0.0.1:8000", fetchFn: fetchSpy }
    );
    expect(verify.ok).toBe(true);
    expect(verify.verified_count).toBe(1);

    const job = await runTwinscanJob(
      "snapmaker_3mf",
      { project_id: "mb_6aba1e9c", include_artifact_b64: true },
      { apiUrl: "http://127.0.0.1:8000", fetchFn: fetchSpy }
    );
    expect(job.ok).toBe(true);
    expect(job.artifact_filename).toBe("mb_6aba1e9c.3mf");
    expect(job.artifact_bytes_len).toBe(1024);
  });
});

describe("POST /api/integrations/twinscan/webhook", () => {
  it("returns 503 when SHIPWRIGHT_SHARED_SECRET is unset", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { POST } = await import("@/app/api/integrations/twinscan/webhook/route");
    const req = new Request("http://test.local/api/integrations/twinscan/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ event: "shipwright.job.erc.completed", data: {} }),
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ configured: false, ok: false });
  });

  it("returns 401 when X-Shipwright-Signature is missing or forged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.env.SHIPWRIGHT_SHARED_SECRET = "prod_webhook_secret_xyz";
    const { POST } = await import("@/app/api/integrations/twinscan/webhook/route");
    const body = JSON.stringify({ event: "shipwright.job.cad.completed", data: { project_id: "mb_6aba1e9c" } });
    const req = new Request("http://test.local/api/integrations/twinscan/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shipwright-event": "shipwright.job.cad.completed",
        "x-shipwright-signature": "sha256=" + "0".repeat(64),
      },
      body,
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(dbMocks.audit).not.toHaveBeenCalled();
    expect(dbMocks.logEvent).not.toHaveBeenCalled();
  });

  it("verifies valid signature and records audit entry for unlinked TwinScan project", async () => {
    const secret = "prod_webhook_secret_xyz";
    process.env.SHIPWRIGHT_SHARED_SECRET = secret;
    dbMocks.q.mockResolvedValueOnce([]);
    dbMocks.audit.mockResolvedValueOnce([]);

    const { POST } = await import("@/app/api/integrations/twinscan/webhook/route");
    const body = JSON.stringify({
      event: "shipwright.job.snapmaker_3mf.completed",
      timestamp: 1700000123,
      data: {
        ok: true,
        job_type: "snapmaker_3mf",
        project_id: "mb_6aba1e9c",
        artifact_filename: "mb_6aba1e9c.3mf",
        artifact_sha256: "b".repeat(64),
      },
    });
    const sig = computeTwinscanWebhookSignature(body, secret);
    const req = new Request("http://test.local/api/integrations/twinscan/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shipwright-event": "shipwright.job.snapmaker_3mf.completed",
        "x-shipwright-signature": sig,
      },
      body,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      received: true,
      event: "shipwright.job.snapmaker_3mf.completed",
      projectId: "mb_6aba1e9c",
    });
    expect(dbMocks.audit).toHaveBeenCalledTimes(1);
    expect(dbMocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: "twinscan-webhook",
        projectId: "mb_6aba1e9c",
        action: "twinscan.webhook.shipwright.job.snapmaker_3mf.completed",
      })
    );
  });

  it("writes via logEvent when webhook project_id matches an existing Shipwright concept", async () => {
    const secret = "prod_webhook_secret_xyz";
    process.env.SHIPWRIGHT_SHARED_SECRET = secret;
    dbMocks.q.mockResolvedValueOnce([{ id: "baggage-claims" }]);
    dbMocks.logEvent.mockResolvedValueOnce(undefined);

    const { POST } = await import("@/app/api/integrations/twinscan/webhook/route");
    const body = JSON.stringify({
      event: "shipwright.job.erc.completed",
      timestamp: 1700000456,
      data: { ok: true, job_type: "erc", project_id: "baggage-claims" },
    });
    const sig = computeTwinscanWebhookSignature(body, secret);
    const req = new Request("http://test.local/api/integrations/twinscan/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shipwright-event": "shipwright.job.erc.completed",
        "x-shipwright-signature": sig,
      },
      body,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(dbMocks.logEvent).toHaveBeenCalledTimes(1);
    expect(dbMocks.logEvent).toHaveBeenCalledWith(
      "baggage-claims",
      "twinscan.webhook.shipwright.job.erc.completed",
      expect.stringContaining("baggage-claims"),
      expect.objectContaining({ job_type: "erc", ok: true })
    );
    expect(dbMocks.audit).not.toHaveBeenCalled();
  });

  it("authenticates webhook using Postgres credentials when SHIPWRIGHT_SHARED_SECRET env is unset", async () => {
    const pgSecret = "a".repeat(64);
    process.env.DATABASE_URL = "postgresql://c2r:c2r@db:5432/c2r";
    // First q(): getCredential('twinscan', 'sharedSecret')
    dbMocks.q.mockResolvedValueOnce([{ value: pgSecret }]);
    // Second q(): SELECT id FROM projects WHERE id = $1
    dbMocks.q.mockResolvedValueOnce([]);
    dbMocks.audit.mockResolvedValueOnce([]);

    const { POST } = await import("@/app/api/integrations/twinscan/webhook/route");
    const body = JSON.stringify({
      event: "shipwright.job.cad.completed",
      data: { ok: true, job_type: "cad", project_id: "mb_pg_test" },
    });
    const sig = computeTwinscanWebhookSignature(body, pgSecret);
    const req = new Request("http://test.local/api/integrations/twinscan/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shipwright-event": "shipwright.job.cad.completed",
        "x-shipwright-signature": sig,
      },
      body,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(dbMocks.audit).toHaveBeenCalledTimes(1);
  });
});

describe("Postgres-only secrets, PLANNER_URL fallback, and multi-tenant proxy", () => {
  it("falls back cleanly from TWINSCAN_API_URL to PLANNER_URL and Postgres planner.url", async () => {
    process.env.PLANNER_URL = "http://planner:8000/";
    expect(getTwinscanConfig()).toMatchObject({
      configured: true,
      apiUrl: "http://planner:8000",
    });
    expect(await resolveTwinscanUrl()).toBe("http://planner:8000");

    delete process.env.PLANNER_URL;
    process.env.DATABASE_URL = "postgresql://c2r:c2r@db:5432/c2r";
    dbMocks.q.mockResolvedValueOnce([{ value: "http://hardware-engine:8000/" }]);
    expect(await resolveTwinscanUrl()).toBe("http://hardware-engine:8000");
  });

  it("reads twinscan.sharedSecret from Postgres and auto-generates a 256-bit hex secret when unset", async () => {
    process.env.DATABASE_URL = "postgresql://c2r:c2r@db:5432/c2r";
    dbMocks.q.mockResolvedValueOnce([{ value: "pg_existing_secret_value" }]);
    expect(await ensureTwinscanSecret()).toBe("pg_existing_secret_value");

    // Unset in Postgres -> auto-generates 64-char hex, inserts with ON CONFLICT DO NOTHING, re-reads
    dbMocks.q
      .mockResolvedValueOnce([]) // getCredential -> empty
      .mockResolvedValueOnce([]) // resolveTwinscanUrl -> planner.url setting empty
      .mockResolvedValueOnce([]) // INSERT ... ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([]); // re-select empty in mock -> falls back to generated

    const generated = await ensureTwinscanSecret();
    expect(generated).toMatch(/^[0-9a-f]{64}$/);
    expect(dbMocks.q).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO credentials"),
      ["twinscan", "sharedSecret", generated, null]
    );
  });

  it("enforces strict path allowlist on proxy segments", () => {
    expect(normalizeAllowedProxyPath(["api", "microbit", "projects"])).toBe("/api/microbit/projects");
    expect(normalizeAllowedProxyPath(["api", "microbit", "projects", "mb_1", "cad", "export", "3mf"])).toBe(
      "/api/microbit/projects/mb_1/cad/export/3mf"
    );
    expect(normalizeAllowedProxyPath(["api", "integrations", "shipwright", "health"])).toBe(
      "/api/integrations/shipwright/health"
    );
    expect(normalizeAllowedProxyPath(["api", "policy", "leases"])).toBe("/api/policy/leases");

    expect(normalizeAllowedProxyPath([])).toBeNull();
    expect(normalizeAllowedProxyPath(["api", "admin", "credentials"])).toBeNull();
    expect(normalizeAllowedProxyPath(["api", "lidar", "scan"])).toBeNull();
    expect(normalizeAllowedProxyPath(["api", "robots", "status"])).toBeNull();
    expect(normalizeAllowedProxyPath(["api", "microbit", "..", "admin"])).toBeNull();
    expect(normalizeAllowedProxyPath(["api", "microbit", "a\\b"])).toBeNull();
    expect(normalizeAllowedProxyPath(["health"])).toBeNull();
  });

  it("proxies binary .3MF responses with tenant workspace_id JWT and retries transient 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const binary3mf = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(binary3mf, {
          status: 200,
          headers: {
            "content-type": "model/3mf",
            "content-disposition": 'attachment; filename="mb_1-snapmaker-u1.3mf"',
          },
        })
      );

    const res = await proxyTwinscanRequest(
      "POST",
      "/api/microbit/projects/mb_1/cad/export/3mf",
      { body: new TextEncoder().encode('{"printer_id":"snapmaker_u1"}'), contentType: "application/json" },
      {
        apiUrl: "http://planner:8000",
        secret: "tenant_secret_abc",
        workspaceId: "org_tenant_42",
        projectId: "mb_1",
        actor: "alice@example.com",
        fetchFn: fetchSpy,
        sleepFn: async () => undefined,
      }
    );

    expect(res.status).toBe(200);
    expect(res.contentType).toBe("model/3mf");
    expect(res.contentDisposition).toContain("mb_1-snapmaker-u1.3mf");
    expect(Array.from(res.body)).toEqual([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const authHeader = ((fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>)?.Authorization ?? "").replace(
      /^Bearer /,
      ""
    );
    const payload = decodeB64UrlJson<{ workspace_id: string; project_id: string; actor: string }>(
      authHeader.split(".")[1]!
    );
    expect(payload.workspace_id).toBe("org_tenant_42");
    expect(payload.project_id).toBe("mb_1");
    expect(payload.actor).toBe("alice@example.com");
  });

  it("submits field-test telemetry and normalizes pass/fail evidence", async () => {
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          passed: true,
          summary: "PASS: 3 event(s), 1 RSSI crossing(s)",
          metrics: { event_count: 3, rssi_trigger_crossings: 1, battery_min_v: 3.82 },
          checks: [
            { id: "telemetry_events", name: "Telemetry Event Capture", passed: true, actual: 3, expected: ">= 1" },
          ],
          evidence_items: [
            {
              check_id: "telemetry_events",
              title: "Telemetry Event Capture",
              status: "pass",
              metric: 3,
              detail: "Captured 3 events",
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await submitTwinscanFieldTest(
      {
        project_id: "mb_iot_1",
        raw_text: '{"ts_ms":1000,"rssi_dbm":-64,"vbat_v":3.82}',
        fmt: "jsonl",
      },
      {
        apiUrl: "http://planner:8000",
        secret: "field_secret",
        workspaceId: "org_tenant_99",
        actor: "bob@example.com",
        fetchFn: fetchSpy,
      }
    );

    expect(res.ok).toBe(true);
    expect(res.passed).toBe(true);
    expect(res.event_count).toBe(3);
    expect(res.evidence_items).toHaveLength(1);
  });
});
