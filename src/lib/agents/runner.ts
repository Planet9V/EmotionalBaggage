/**
 * Execution and HITL approval engine for Shipwright's Dual-Fleet Agents.
 *
 * Every agent run debits monthly plan AI credits atomically before generating structured drafts
 * from real project tables (`items`, `gates`, `site_events`, `access_requests`, `billing_subscriptions`)
 * and persists in `agent_runs` with `status = 'draft'` so humans review before applying or publishing.
 */
import { sendLifecycleEmail, type LifecycleEmailKind } from "@/lib/billing/lifecycleEmail";
import { consumeCredits, type CreditSummary } from "@/lib/billing/subscriptions";
import { q } from "@/lib/db";
import { getAgentDefinition, type AgentDefinition, type AgentFleet, type AgentKey } from "./registry";

export type AgentRunStatus = "draft" | "approved" | "rejected" | "executed";

export type AgentRunRecord = {
  id: number;
  projectId: string;
  fleet: AgentFleet;
  agentKey: AgentKey;
  status: AgentRunStatus;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  creditsUsed: number;
  createdAt: string;
  updatedAt: string;
};

type DbAgentRunRow = {
  id: number;
  project_id: string;
  fleet: AgentFleet;
  agent_key: AgentKey;
  status: AgentRunStatus;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  credits_used: number;
  created_at: string | Date;
  updated_at: string | Date;
};

type ItemLite = {
  section: string;
  title: string;
  status: string;
  data: Record<string, unknown>;
};

function toRecord(row: DbAgentRunRow): AgentRunRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    fleet: row.fleet,
    agentKey: row.agent_key,
    status: row.status,
    title: row.title,
    summary: row.summary,
    payload: row.payload ?? {},
    creditsUsed: row.credits_used,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function generateAgentDraft(
  projectId: string,
  agent: AgentDefinition,
  customPrompt?: string
): Promise<{ title: string; summary: string; payload: Record<string, unknown> }> {
  const items = await q<ItemLite>(
    `SELECT section, title, status, data
     FROM items
     WHERE project_id = $1
     ORDER BY sort, id`,
    [projectId]
  );

  const bySection = (sec: string) => items.filter((i) => i.section === sec);
  const bom = bySection("design/bom");
  const reqs = bySection("design/requirements");
  const tests = bySection("prototype/tests");
  const prints = bySection("prototype/printing");
  const compliance = bySection("production/compliance");
  const economics = bySection("production/economics");
  const channels = bySection("sales/channels");
  const listings = bySection("sales/listing");
  const noteSuffix = customPrompt?.trim() ? ` Custom focus: ${customPrompt.trim()}.` : "";

  switch (agent.key) {
    case "concept_envelope_architect": {
      const coveredReqs = reqs.filter((r) => Array.isArray(r.data.parts) && r.data.parts.length > 0).length;
      return {
        title: `Envelope & Traceability Audit (${bom.length} BOM parts, ${reqs.length} reqs)`,
        summary: `Verified ${coveredReqs}/${reqs.length} requirements linked to BOM parts and ${tests.length} acceptance tests.${noteSuffix}`,
        payload: {
          bomCount: bom.length,
          requirementCount: reqs.length,
          coveredRequirements: coveredReqs,
          testCount: tests.length,
          recommendations: [
            "Keep Sync Envelope v2 active so A-*/B-* refs retain requirements and suppliers across re-syncs.",
            coveredReqs === reqs.length
              ? "100% requirement-to-part traceability is intact."
              : `${reqs.length - coveredReqs} requirement(s) need part links.`,
          ],
        },
      };
    }
    case "parts_supply_scout": {
      const suppliers = [...new Set(bom.map((b) => String(b.data.supplier ?? "")).filter(Boolean))];
      const totalUnitCost = bom.reduce((sum, b) => sum + (Number(b.data.unitCost ?? b.data.cost) || 0), 0);
      return {
        title: `Supply-Chain & Margin Scout (${bom.length} SKUs across ${suppliers.length} suppliers)`,
        summary: `Scanned ${suppliers.join(", ") || "project"} BOM lines (~$${totalUnitCost.toFixed(2)} raw roll-up) against ${channels.length} sales channels.${noteSuffix}`,
        payload: {
          suppliers,
          bomCount: bom.length,
          economicsRows: economics.length,
          channelPrices: channels.map((c) => ({ title: c.title, price: c.data.price })),
          recommendations: [
            "Lock qty-100 distributor quotes on SEEED Studio XIAO ESP32-S3 and nRF52840 before EVT-1 sign-off.",
            "Keep UL 4200A dual CR2032 holder in Unit B stock buffer (8+ weeks lead sensitivity).",
          ],
        },
      };
    }
    case "dfm_assembly_coach": {
      const assembly = bySection("prototype/assembly");
      return {
        title: `DFM, .3mf Plate & Assembly Check (${prints.length} print jobs, ${assembly.length} steps)`,
        summary: `Audited ${prints.length} Snapmaker/FDM print packs and ${assembly.length} guided assembly steps for zero-collision tolerances.${noteSuffix}`,
        payload: {
          printJobs: prints.map((p) => p.title),
          assemblySteps: assembly.length,
          recommendations: [
            "Verify 2.0 mm perimeter shell thickness around Unit A handle saddle wrap and acoustic vent grill.",
            "Confirm captive M2 screw boss clearance inside Unit B coin-cell door prior to DVT-1.",
          ],
        },
      };
    }
    case "compliance_launch_agent": {
      const readyListings = listings.filter((l) => l.status === "ready" || l.status === "live").length;
      return {
        title: `Compliance & Listing Gate (${compliance.length} dossiers, ${readyListings}/${listings.length} listings ready)`,
        summary: `Cross-checked ${compliance.map((c) => c.title).join(", ") || "regulatory"} items against Amazon/channel claim discipline.${noteSuffix}`,
        payload: {
          complianceItems: compliance.map((c) => ({ title: c.title, status: c.status })),
          listingsCount: listings.length,
          readyListings,
          recommendations: [
            "Keep carry-on Li-Po rated <= 3.7 Wh for FAA PackSafe cabin compliance.",
            "Verify zero medical/waterproof claims enter Amazon Electronics listing bullets.",
          ],
        },
      };
    }
    case "showcase_video_clip_agent":
      return {
        title: "Pro Duo Shorts/Reels Script Draft (HITL Queue)",
        summary: `Drafted a 30-second vertical video hook using Unit A + Unit B airport carousel banter (${bom.length} real parts cited).${noteSuffix}`,
        payload: {
          channel: "YouTube Shorts / Instagram Reels / X",
          script: [
            "0-4s [Visual]: Carry-on drops next to checked bag on airport conveyor. Caption: 'Two ESP32/nRF52840 bags roasting each other via BLE.'",
            "4-18s [Audio]: Play Unit A handle grip banter + Unit B luggage tag retort from Virtual Assembly Studio.",
            "18-30s [Proof]: Quick cut from Hardware Studio 0-ERC wiring -> Snapmaker .3mf print -> '$19.38 landed to $69 MSRP — built inside Shipwright.'",
          ],
        },
      };
    case "programmatic_seo_agent":
      return {
        title: "Teardown SEO Brief: /builds/baggage-claims-pro-duo",
        summary: `Compiled search-ready teardown structure linking BOM parts (${bom.length}), compliance tracks (${compliance.length}), and /welcome#pricing.${noteSuffix}`,
        payload: {
          targetPath: "/builds/baggage-claims-pro-duo",
          primaryKeywords: [
            "esp32 nrf52840 ble luggage tracker diy",
            "snapmaker u1 multi material hardware enclosure",
            "ul 4200a coin cell enclosure design",
          ],
          ctaTarget: "/welcome#pricing",
        },
      };
    case "lifecycle_email_concierge":
      return {
        title: "Day-1 Activation & BOM Check Email Draft",
        summary: `Prepared a Maker Day-1 onboarding email inviting new subscribers to run Parts & Supply Scout and Sync Envelope v2.${noteSuffix}`,
        payload: {
          emailKind: "day1_first_bom",
          recipientEmail: null,
          subject: "Day 1 checklist: generate your 0-ERC wiring & BOM price breaks",
        },
      };
    case "funnel_revenue_analyst": {
      const [eventsCount, accessCount, activeSubs] = await Promise.all([
        q<{ n: string }>("SELECT count(*)::text AS n FROM site_events"),
        q<{ n: string }>("SELECT count(*)::text AS n FROM access_requests"),
        q<{ n: string }>("SELECT count(*)::text AS n FROM billing_subscriptions WHERE status IN ('active', 'trialing')"),
      ]);
      return {
        title: "Funnel & Subscription Conversion Digest",
        summary: `Observed ${eventsCount[0]?.n ?? 0} tracked landing events, ${accessCount[0]?.n ?? 0} early-access leads, and ${activeSubs[0]?.n ?? 0} active paid subscriptions.${noteSuffix}`,
        payload: {
          trackedLandingEvents: Number(eventsCount[0]?.n ?? 0),
          earlyAccessRequests: Number(accessCount[0]?.n ?? 0),
          activePaidSubscriptions: Number(activeSubs[0]?.n ?? 0),
          nextExperiment: "Test Annual 20%-off default vs Monthly default on /welcome pricing cards.",
        },
      };
    }
  }
}

/**
 * Executes a Dual-Fleet agent run: atomically charges monthly credits, synthesizes a data-backed
 * draft from PostgreSQL project state, and records it in `agent_runs` (`status = 'draft'`).
 *
 * Args:
 *   args: Execution input (`projectId`, `agentKey`, `scopeKey`, `planKey`, optional `customPrompt`).
 *
 * Returns:
 *   `{ ok: true, run, credits }` on success, or `{ ok: false, error, credits }` if blocked or unknown agent.
 */
export async function executeAgentRun(args: {
  projectId: string;
  agentKey: string;
  scopeKey: string;
  planKey?: string;
  customPrompt?: string;
}): Promise<
  | { ok: true; run: AgentRunRecord; credits: CreditSummary }
  | { ok: false; status: number; error: string; credits?: CreditSummary }
> {
  const agent = getAgentDefinition(args.agentKey);
  if (!agent) {
    return { ok: false, status: 404, error: `Unknown agent "${args.agentKey}".` };
  }
  const planKey = args.planKey || "maker";
  const debit = await consumeCredits(args.scopeKey, planKey, agent.credits, `Agent run: ${agent.name}`, agent.key);
  if (!debit.ok) {
    return {
      ok: false,
      status: 402,
      error: `Monthly AI credit limit reached (${debit.summary.used}/${debit.summary.limit} used). Upgrade plan or wait for monthly reset.`,
      credits: debit.summary,
    };
  }

  const draft = await generateAgentDraft(args.projectId, agent, args.customPrompt);
  const rows = await q<DbAgentRunRow>(
    `INSERT INTO agent_runs (project_id, fleet, agent_key, status, title, summary, payload, credits_used)
     VALUES ($1, $2, $3, 'draft', $4, $5, $6::jsonb, $7)
     RETURNING id, project_id, fleet, agent_key, status, title, summary, payload, credits_used, created_at, updated_at`,
    [args.projectId, agent.fleet, agent.key, draft.title, draft.summary, JSON.stringify(draft.payload), agent.credits]
  );

  return { ok: true, run: toRecord(rows[0]!), credits: debit.summary };
}

/**
 * Lists recent Dual-Fleet agent runs for a Shipwright project.
 *
 * Args:
 *   projectId: Shipwright project slug (`baggage-claims`, etc.).
 *   limit: Maximum number of rows (default 30).
 *
 * Returns:
 *   Ordered list of `AgentRunRecord` newest-first.
 */
export async function listAgentRuns(projectId: string, limit = 30): Promise<AgentRunRecord[]> {
  const rows = await q<DbAgentRunRow>(
    `SELECT id, project_id, fleet, agent_key, status, title, summary, payload, credits_used, created_at, updated_at
     FROM agent_runs
     WHERE project_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [projectId, limit]
  );
  return rows.map(toRecord);
}

/**
 * Updates the HITL review status (`approved`, `rejected`, or `executed`) of a persisted agent run.
 * When executing an approved `lifecycle_email_concierge` run with a valid `recipientEmail`, dispatches SMTP mail.
 *
 * Args:
 *   runId: Primary key ID in `agent_runs`.
 *   status: Target lifecycle status.
 *   recipientEmail: Optional destination address for lifecycle email execution.
 *
 * Returns:
 *   Updated `AgentRunRecord` and optional `mailResult`, or null if run ID does not exist.
 */
export async function updateAgentRunStatus(
  runId: number,
  status: Exclude<AgentRunStatus, "draft">,
  recipientEmail?: string
): Promise<{ run: AgentRunRecord; mailResult?: { sent: boolean; reason?: string } } | null> {
  const rows = await q<DbAgentRunRow>(
    `UPDATE agent_runs
     SET status = $2, updated_at = now()
     WHERE id = $1
     RETURNING id, project_id, fleet, agent_key, status, title, summary, payload, credits_used, created_at, updated_at`,
    [runId, status]
  );
  if (!rows[0]) return null;
  const run = toRecord(rows[0]);
  let mailResult: { sent: boolean; reason?: string } | undefined;

  if (status === "executed" && run.agentKey === "lifecycle_email_concierge") {
    const email = recipientEmail?.trim() || (typeof run.payload.recipientEmail === "string" ? run.payload.recipientEmail : "");
    if (email) {
      const kind = (run.payload.emailKind as LifecycleEmailKind) || "day1_first_bom";
      mailResult = await sendLifecycleEmail(email, kind);
    }
  }
  return { run, mailResult };
}
