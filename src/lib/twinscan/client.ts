/**
 * TwinScan Studio Bridge HTTP client, HS256 JWT minter, and HMAC-SHA256 webhook verifier.
 *
 * Uses Node.js built-in `node:crypto` and standard `fetch` (zero external dependencies).
 * All outbound requests are wrapped in `try/catch`, log failures to `stderr` via
 * `console.error`, retry up to 3 times on transient errors, and degrade gracefully
 * with `{ configured: false }` when `TWINSCAN_API_URL` is unset.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Canonical hardware envelope schema version shared with TwinScan Studio. */
export const HARDWARE_ENVELOPE_SCHEMA_VERSION = "hardware.envelope/v2" as const;

/** Supported TwinScan Studio engineering job types. */
export const TWINSCAN_JOB_TYPES = ["erc", "cad", "snapmaker_3mf", "pcb", "firmware"] as const;

/** Union of valid TwinScan Studio job identifiers. */
export type TwinscanJobType = (typeof TWINSCAN_JOB_TYPES)[number];

/** Default local development signing secret matching TwinScan Studio's dev fallback. */
const DEFAULT_DEV_SECRET = "twinscan_shipwright_local_dev_secret";

/** Default maximum number of attempts for outbound TwinScan API requests. */
const DEFAULT_MAX_RETRIES = 3;

/** Resolved TwinScan Studio runtime configuration derived from environment variables. */
export interface TwinscanConfig {
  /** Whether a valid `TWINSCAN_API_URL` is configured. */
  configured: boolean;
  /** Normalized base URL for TwinScan Studio's backend API, or `null` when unset. */
  apiUrl: string | null;
  /** Normalized browser-facing TwinScan Studio UI base URL, or `null` when unset. */
  studioUrl: string | null;
  /** Whether `SHIPWRIGHT_SHARED_SECRET` is configured. */
  hasSecret: boolean;
}

/** Single BOM component row inside a `hardware.envelope/v2` unit. */
interface HardwareEnvelopeBomItem {
  item_id: string;
  name: string;
  role: string;
  qty: number;
  cost_usd: number;
  dims_mm: number[];
  in_stock: boolean;
  claim_ids: string[];
}

/** Single hardware unit inside a `hardware.envelope/v2` family payload. */
export interface HardwareEnvelopeUnit {
  unit_id: string;
  project_id: string;
  name: string;
  board_id: string;
  product_family: Record<string, unknown>;
  bom: HardwareEnvelopeBomItem[];
  wiring: Array<{
    att_id: string;
    accessory_id: string;
    pin: string;
    secondary_pin?: string | null;
    bus: string;
    erc: string;
  }>;
  erc: {
    ok: boolean;
    conflicts: unknown[];
    warnings: unknown[];
  };
  mechanics: {
    printer_id: string;
    outer_dims_mm: number[];
    estimated_filament_g: number;
    filament_cost_usd: number;
    collision_count: number;
    enclosure_config: Record<string, unknown>;
    cad_document: Record<string, unknown>;
    toolhead_map: Record<string, string>;
  };
  behavior: {
    sim_rules: unknown[];
    code_sha256: string;
  };
  unit_cost_rollup: {
    prototype_bom_usd: number;
    filament_cost_usd: number;
    total_prototype_unit_usd: number;
    fba_small_standard_compliant: boolean;
  };
}

/** Commercial SKU pricing tier reported inside `hardware.envelope/v2` economics. */
export interface HardwareEnvelopeSkuTier {
  sku: string;
  retail_usd: number;
  cogs_1k_usd: number;
  dtc_margin_pct: number;
}

/** Canonical `hardware.envelope/v2` payload exchanged with TwinScan Studio. */
export interface HardwareEnvelopeV2 {
  schema_version: typeof HARDWARE_ENVELOPE_SCHEMA_VERSION;
  family_id: string;
  family_name: string;
  revision: {
    seq: number;
    sha256: string;
    source: string;
  };
  decisions: Array<{
    id: string;
    topic: string;
    unit_id: string;
    choice: string;
    status: string;
  }>;
  units: HardwareEnvelopeUnit[];
  economics: {
    total_prototype_cost_usd: number;
    total_filament_g: number;
    recommended_printer: string;
    sku_ladder: HardwareEnvelopeSkuTier[];
  };
  claims: unknown[];
}

/** Claim input sent to TwinScan Studio for Perplexity/OpenRouter web verification. */
export interface TwinscanClaimInput {
  id: string;
  query: string;
  claim_text?: string;
  topic?: string;
  board_id?: string;
}

/** Single claim verification result returned by TwinScan Studio. */
interface TwinscanClaimResult {
  id: string;
  status: "verified" | "unverified";
  provider: string;
  summary: string;
  citations: unknown[];
  component?: unknown;
}

/** Request payload for triggering a TwinScan engineering job. */
export interface TwinscanJobRequest {
  project_id: string;
  callback_url?: string;
  lease_id?: string;
  include_artifact_b64?: boolean;
  fmt?: string;
}

/** Common options supported by TwinScan client calls for auth context and testability. */
export interface TwinscanCallOptions {
  /** Shipwright workspace identifier embedded in the HS256 JWT. */
  workspaceId?: string;
  /** Project identifier embedded in the HS256 JWT. */
  projectId?: string;
  /** Acting Shipwright username or service identity. */
  actor?: string;
  /** Explicit TwinScan API base URL override (defaults to `process.env.TWINSCAN_API_URL`). */
  apiUrl?: string | null;
  /** Explicit shared secret override (defaults to `process.env.SHIPWRIGHT_SHARED_SECRET`). */
  secret?: string;
  /** Maximum request attempts including retries (defaults to 3). */
  maxRetries?: number;
  /** Per-attempt timeout in milliseconds. */
  timeoutMs?: number;
  /** Injectable fetch implementation for unit tests. */
  fetchFn?: typeof fetch;
  /** Injectable sleep implementation for retry backoff in unit tests. */
  sleepFn?: (ms: number) => Promise<void>;
}

/** Result from `GET /api/integrations/shipwright/health`. */
export interface TwinscanHealthResult {
  configured: boolean;
  ok: boolean;
  studioUrl: string | null;
  service?: string;
  schema_version?: string;
  auth_required?: boolean;
  supported_jobs?: string[];
  railway_host_env?: string;
  railway_port_env?: string;
  status?: number;
  error?: string;
}

/** Result from `GET /api/integrations/shipwright/projects/{project_id}/envelope`. */
export interface TwinscanEnvelopeResult {
  configured: boolean;
  ok: boolean;
  linked: boolean;
  envelope: HardwareEnvelopeV2 | null;
  status?: number;
  error?: string;
}

/** Result from `POST /api/integrations/shipwright/envelope/sync`. */
export interface TwinscanSyncResult {
  configured: boolean;
  ok: boolean;
  conflict?: boolean;
  updated_project_ids?: string[];
  envelope?: HardwareEnvelopeV2 | null;
  status?: number;
  error?: string;
}

/** Result from `POST /api/integrations/shipwright/research/verify-claims`. */
export interface TwinscanVerifyClaimsResult {
  configured: boolean;
  ok: boolean;
  verified_count: number;
  results: TwinscanClaimResult[];
  status?: number;
  error?: string;
}

/** Result from `POST /api/integrations/shipwright/jobs/{jobType}`. */
export interface TwinscanJobResult {
  configured: boolean;
  ok: boolean;
  job_type: TwinscanJobType;
  project_id?: string;
  summary?: Record<string, unknown>;
  artifact_filename?: string;
  artifact_bytes_len?: number;
  artifact_sha256?: string;
  artifact_b64?: string;
  webhook?: Record<string, unknown>;
  status?: number;
  error?: string;
}

/** Parameters for minting a Shipwright-to-TwinScan HS256 JWT. */
export interface MintShipwrightJwtOptions {
  /** Shipwright tenant workspace identifier. */
  workspaceId: string;
  /** Hardware project identifier scoped for the request. */
  projectId: string;
  /** Acting user or service label (defaults to `"shipwright_web"`). */
  actor?: string;
  /** Shared HMAC-SHA256 secret (falls back to `SHIPWRIGHT_SHARED_SECRET`). */
  secret?: string;
  /** Token lifetime in seconds (defaults to 300). */
  ttlSeconds?: number;
  /** Optional UNIX epoch seconds override for deterministic tests. */
  nowSec?: number;
}

function normalizeHttpUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return trimmed.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveSecret(explicitSecret?: string): string {
  if (explicitSecret !== undefined) return explicitSecret.trim();
  return (process.env.SHIPWRIGHT_SHARED_SECRET ?? "").trim();
}

/**
 * Reads TwinScan Studio connection settings from environment variables.
 *
 * @returns Normalized configuration indicating whether TwinScan API and Studio UI URLs are set.
 */
export function getTwinscanConfig(): TwinscanConfig {
  const apiUrl = normalizeHttpUrl(process.env.TWINSCAN_API_URL);
  const studioUrl = normalizeHttpUrl(process.env.NEXT_PUBLIC_TWINSCAN_STUDIO_URL);
  return {
    configured: apiUrl !== null,
    apiUrl,
    studioUrl,
    hasSecret: resolveSecret().length > 0,
  };
}

/**
 * Mints a short-lived HS256 JWT compatible with TwinScan Studio's `verify_shipwright_jwt`.
 *
 * @param opts - Workspace, project, actor, secret, and lifetime options.
 * @returns Compact `header.payload.signature` HS256 JWT string.
 */
export function mintShipwrightJwt(opts: MintShipwrightJwtOptions): string {
  const signingKey = resolveSecret(opts.secret) || DEFAULT_DEV_SECRET;
  const issuedAt = opts.nowSec !== undefined ? Math.floor(opts.nowSec) : Math.floor(Date.now() / 1000);
  const ttl = Math.max(1, Math.floor(opts.ttlSeconds ?? 300));

  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    actor: opts.actor?.trim() || "shipwright_web",
    exp: issuedAt + ttl,
    iat: issuedAt,
    iss: "shipwright",
    project_id: String(opts.projectId || ""),
    workspace_id: String(opts.workspaceId || "shipwright"),
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const sig = createHmac("sha256", Buffer.from(signingKey, "utf8")).update(signingInput, "ascii").digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

/**
 * Computes an HMAC-SHA256 webhook signature matching TwinScan Studio's `X-Shipwright-Signature` header.
 *
 * @param rawBody - Exact raw UTF-8 request body string or buffer.
 * @param secret - Shared HMAC signing secret.
 * @returns Signature string formatted as `sha256=<lowercase_hex>`.
 */
export function computeTwinscanWebhookSignature(rawBody: string | Buffer, secret: string): string {
  const buf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  const digest = createHmac("sha256", Buffer.from(secret, "utf8")).update(buf).digest("hex");
  return `sha256=${digest}`;
}

/**
 * Verifies an incoming TwinScan Studio webhook signature using constant-time comparison.
 *
 * Fails closed (`false`) when no secret is configured, the header is missing, or the
 * hex digest does not match.
 *
 * @param rawBody - Exact raw UTF-8 request body bytes received by the webhook route.
 * @param signatureHeader - Value of the `X-Shipwright-Signature` HTTP header.
 * @param explicitSecret - Optional secret override (defaults to `process.env.SHIPWRIGHT_SHARED_SECRET`).
 * @returns `true` only when the HMAC-SHA256 digest matches in constant time.
 */
export function verifyTwinscanWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  explicitSecret?: string
): boolean {
  const secret = resolveSecret(explicitSecret);
  if (!secret) return false;
  const header = (signatureHeader ?? "").trim();
  if (!/^sha256=[0-9a-f]{64}$/i.test(header)) return false;

  const expected = computeTwinscanWebhookSignature(rawBody, secret);
  const providedBuf = Buffer.from(header.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(providedBuf, expectedBuf);
}

interface HttpAttemptResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

/**
 * Executes an HTTP request against TwinScan Studio with `try/catch`, stderr logging,
 * and up to 3 retry attempts on network/timeout/5xx/429 failures.
 */
async function requestTwinscanJson<T>(
  baseUrl: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
  opts: TwinscanCallOptions
): Promise<HttpAttemptResult<T>> {
  const fetchFn = opts.fetchFn ?? fetch;
  const sleepFn = opts.sleepFn ?? defaultSleep;
  const attempts = Math.max(1, Math.min(3, Math.floor(opts.maxRetries ?? DEFAULT_MAX_RETRIES)));
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const url = `${baseUrl}${path}`;

  const token = mintShipwrightJwt({
    workspaceId: opts.workspaceId ?? "shipwright",
    projectId: opts.projectId ?? "",
    actor: opts.actor ?? "shipwright_web",
    secret: opts.secret,
  });

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  let serializedBody: string | undefined;
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(init.body);
  }

  let lastStatus = 0;
  let lastError = "TwinScan Studio request failed.";

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchFn(url, {
        method: init.method,
        headers,
        body: serializedBody,
        signal: AbortSignal.timeout(timeoutMs),
      });
      lastStatus = response.status;

      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }

      if (response.ok) {
        return { ok: true, status: response.status, data: (parsed ?? {}) as T };
      }

      const detail =
        parsed && typeof parsed === "object" && "detail" in parsed && typeof (parsed as { detail?: unknown }).detail === "string"
          ? (parsed as { detail: string }).detail
          : text.slice(0, 200) || `HTTP ${response.status}`;
      lastError = `TwinScan HTTP ${response.status}: ${detail}`;
      console.error(`[twinscan] ${init.method} ${path} attempt ${attempt}/${attempts} failed: ${lastError}`);

      // Do not retry non-transient 4xx client errors (except 429 rate limiting).
      const retryable = response.status >= 500 || response.status === 429;
      if (!retryable) {
        return { ok: false, status: response.status, data: parsed as T | undefined, error: lastError };
      }
    } catch (err) {
      lastStatus = 0;
      lastError = err instanceof Error ? err.message : String(err);
      console.error(`[twinscan] ${init.method} ${path} attempt ${attempt}/${attempts} exception: ${lastError}`);
    }

    if (attempt < attempts) {
      await sleepFn(250 * 2 ** (attempt - 1));
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

function resolveBaseUrl(opts: TwinscanCallOptions): string | null {
  if (opts.apiUrl !== undefined) return normalizeHttpUrl(opts.apiUrl);
  return getTwinscanConfig().apiUrl;
}

/**
 * Checks TwinScan Studio bridge health (`GET /api/integrations/shipwright/health`).
 *
 * Returns `{ configured: false, ok: false }` without making network calls when `TWINSCAN_API_URL` is unset.
 *
 * @param opts - Optional request context, URL override, and retry configuration.
 * @returns Typed health status including Studio UI URL and supported job list.
 */
export async function getTwinscanHealth(opts: TwinscanCallOptions = {}): Promise<TwinscanHealthResult> {
  const cfg = getTwinscanConfig();
  const baseUrl = resolveBaseUrl(opts);
  if (!baseUrl) {
    return {
      configured: false,
      ok: false,
      studioUrl: cfg.studioUrl,
      error: "TwinScan Studio is not configured (set TWINSCAN_API_URL).",
    };
  }

  const res = await requestTwinscanJson<{
    ok?: boolean;
    service?: string;
    schema_version?: string;
    auth_required?: boolean;
    supported_jobs?: string[];
    railway_host_env?: string;
    railway_port_env?: string;
  }>(baseUrl, "/api/integrations/shipwright/health", { method: "GET" }, { ...opts, timeoutMs: opts.timeoutMs ?? 8_000 });

  if (!res.ok || !res.data) {
    return {
      configured: true,
      ok: false,
      studioUrl: cfg.studioUrl,
      status: res.status,
      error: res.error,
    };
  }

  return {
    configured: true,
    ok: Boolean(res.data.ok),
    studioUrl: cfg.studioUrl,
    service: res.data.service,
    schema_version: res.data.schema_version,
    auth_required: res.data.auth_required,
    supported_jobs: res.data.supported_jobs,
    railway_host_env: res.data.railway_host_env,
    railway_port_env: res.data.railway_port_env,
    status: res.status,
  };
}

/**
 * Fetches a project's canonical `hardware.envelope/v2` payload from TwinScan Studio.
 *
 * @param projectId - TwinScan Studio project identifier (e.g. `mb_6aba1e9c`).
 * @param opts - Optional `includeSiblings` flag (defaults to `true`) and auth/retry overrides.
 * @returns Envelope payload with graceful `{ configured: false }` fallback when unconfigured.
 */
export async function getTwinscanEnvelope(
  projectId: string,
  opts: TwinscanCallOptions & { includeSiblings?: boolean } = {}
): Promise<TwinscanEnvelopeResult> {
  const baseUrl = resolveBaseUrl(opts);
  if (!baseUrl) {
    return {
      configured: false,
      ok: false,
      linked: false,
      envelope: null,
      error: "TwinScan Studio is not configured (set TWINSCAN_API_URL).",
    };
  }

  const includeSiblings = opts.includeSiblings ?? true;
  const path = `/api/integrations/shipwright/projects/${encodeURIComponent(projectId)}/envelope?include_siblings=${includeSiblings ? "true" : "false"}`;
  const res = await requestTwinscanJson<{ ok?: boolean; envelope?: HardwareEnvelopeV2 }>(
    baseUrl,
    path,
    { method: "GET" },
    { ...opts, projectId }
  );

  if (!res.ok || !res.data?.envelope) {
    return {
      configured: true,
      ok: false,
      linked: false,
      envelope: null,
      status: res.status,
      error: res.error,
    };
  }

  return {
    configured: true,
    ok: true,
    linked: true,
    envelope: res.data.envelope,
    status: res.status,
  };
}

/**
 * Pushes a `hardware.envelope/v2` state update to TwinScan Studio with optimistic locking.
 *
 * @param envelope - Canonical `hardware.envelope/v2` payload to synchronize.
 * @param opts - Optional `force` conflict override and auth/retry options.
 * @returns Reconciled envelope or conflict/error details.
 */
export async function syncTwinscanEnvelope(
  envelope: HardwareEnvelopeV2 | Record<string, unknown>,
  opts: TwinscanCallOptions & { force?: boolean } = {}
): Promise<TwinscanSyncResult> {
  const baseUrl = resolveBaseUrl(opts);
  if (!baseUrl) {
    return {
      configured: false,
      ok: false,
      envelope: null,
      error: "TwinScan Studio is not configured (set TWINSCAN_API_URL).",
    };
  }

  const res = await requestTwinscanJson<{
    ok?: boolean;
    conflict?: boolean;
    updated_project_ids?: string[];
    envelope?: HardwareEnvelopeV2;
  }>(
    baseUrl,
    "/api/integrations/shipwright/envelope/sync",
    { method: "POST", body: { envelope, force: Boolean(opts.force) } },
    opts
  );

  if (!res.ok) {
    return {
      configured: true,
      ok: false,
      conflict: res.status === 409 || Boolean(res.data?.conflict),
      status: res.status,
      error: res.error,
    };
  }

  return {
    configured: true,
    ok: Boolean(res.data?.ok ?? true),
    conflict: false,
    updated_project_ids: res.data?.updated_project_ids ?? [],
    envelope: res.data?.envelope ?? null,
    status: res.status,
  };
}

/**
 * Sends engineering claims to TwinScan Studio for live Perplexity/OpenRouter web verification.
 *
 * @param claims - Array of 1 to 12 claims to verify.
 * @param opts - Optional `researchModel` override and auth/retry options.
 * @returns Verification verdicts and citations per claim.
 */
export async function verifyTwinscanClaims(
  claims: TwinscanClaimInput[],
  opts: TwinscanCallOptions & { researchModel?: string } = {}
): Promise<TwinscanVerifyClaimsResult> {
  const baseUrl = resolveBaseUrl(opts);
  if (!baseUrl) {
    return {
      configured: false,
      ok: false,
      verified_count: 0,
      results: [],
      error: "TwinScan Studio is not configured (set TWINSCAN_API_URL).",
    };
  }

  const body: { claims: TwinscanClaimInput[]; research_model?: string } = { claims };
  if (opts.researchModel) body.research_model = opts.researchModel;

  const res = await requestTwinscanJson<{
    ok?: boolean;
    verified_count?: number;
    results?: TwinscanClaimResult[];
  }>(
    baseUrl,
    "/api/integrations/shipwright/research/verify-claims",
    { method: "POST", body },
    { ...opts, timeoutMs: opts.timeoutMs ?? 45_000 }
  );

  if (!res.ok || !res.data) {
    return {
      configured: true,
      ok: false,
      verified_count: 0,
      results: [],
      status: res.status,
      error: res.error,
    };
  }

  const results = Array.isArray(res.data.results) ? res.data.results : [];
  return {
    configured: true,
    ok: Boolean(res.data.ok ?? true),
    verified_count: Number(res.data.verified_count ?? results.filter((r) => r.status === "verified").length),
    results,
    status: res.status,
  };
}

/**
 * Triggers an isolated TwinScan engineering job (`erc`, `cad`, `snapmaker_3mf`, `pcb`, or `firmware`).
 *
 * @param jobType - Engineering job pipeline to execute.
 * @param payload - Target TwinScan project ID and artifact/callback flags.
 * @param opts - Auth context and retry/timeout configuration.
 * @returns Job summary, artifact metadata/base64, and optional webhook delivery report.
 */
export async function runTwinscanJob(
  jobType: TwinscanJobType,
  payload: TwinscanJobRequest,
  opts: TwinscanCallOptions = {}
): Promise<TwinscanJobResult> {
  const baseUrl = resolveBaseUrl(opts);
  if (!baseUrl) {
    return {
      configured: false,
      ok: false,
      job_type: jobType,
      error: "TwinScan Studio is not configured (set TWINSCAN_API_URL).",
    };
  }

  const res = await requestTwinscanJson<{
    ok?: boolean;
    job_type?: TwinscanJobType;
    project_id?: string;
    summary?: Record<string, unknown>;
    artifact_filename?: string;
    artifact_bytes_len?: number;
    artifact_sha256?: string;
    artifact_b64?: string;
    webhook?: Record<string, unknown>;
  }>(
    baseUrl,
    `/api/integrations/shipwright/jobs/${encodeURIComponent(jobType)}`,
    { method: "POST", body: payload },
    { ...opts, projectId: payload.project_id, timeoutMs: opts.timeoutMs ?? 45_000 }
  );

  if (!res.ok || !res.data) {
    return {
      configured: true,
      ok: false,
      job_type: jobType,
      project_id: payload.project_id,
      status: res.status,
      error: res.error,
    };
  }

  return {
    configured: true,
    ok: Boolean(res.data.ok ?? true),
    job_type: res.data.job_type ?? jobType,
    project_id: res.data.project_id ?? payload.project_id,
    summary: res.data.summary,
    artifact_filename: res.data.artifact_filename,
    artifact_bytes_len: res.data.artifact_bytes_len,
    artifact_sha256: res.data.artifact_sha256,
    artifact_b64: res.data.artifact_b64,
    webhook: res.data.webhook,
    status: res.status,
  };
}
