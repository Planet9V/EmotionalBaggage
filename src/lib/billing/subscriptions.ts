/**
 * PostgreSQL persistence for Stripe subscriptions, idempotent webhook claims, and AI credit metering.
 */
import { getPlanCatalogue } from "@/lib/admin/plans";
import { HttpError } from "@/lib/api/route";
import { q, tx } from "@/lib/db";

export const DEFAULT_MONTHLY_CREDITS: Record<string, number> = {
  maker: 500,
  studio: 2000,
};

export type SubscriptionRecord = {
  id: number;
  scopeKey: string;
  email: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  planKey: string;
  billingInterval: string;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
};

export type CreditSummary = {
  scopeKey: string;
  planKey: string;
  periodYm: string;
  limit: number;
  used: number;
  remaining: number;
};

type DbSubRow = {
  id: number;
  scope_key: string;
  email: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  plan_key: string;
  billing_interval: string;
  status: string;
  current_period_end: string | Date | null;
  cancel_at_period_end: boolean;
  updated_at: string | Date;
};

function toRecord(row: DbSubRow): SubscriptionRecord {
  return {
    id: row.id,
    scopeKey: row.scope_key,
    email: row.email,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    planKey: row.plan_key,
    billingInterval: row.billing_interval,
    status: row.status,
    currentPeriodEnd: row.current_period_end ? new Date(row.current_period_end).toISOString() : null,
    cancelAtPeriodEnd: row.cancel_at_period_end,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * Computes the UTC year-month ledger bucket (`YYYY-MM`).
 *
 * Args:
 *   now: Optional Date override for tests.
 *
 * Returns:
 *   Current UTC year-month string.
 */
export function currentPeriodYm(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/**
 * Resolves the monthly AI credit allowance for a plan key from `getPlanCatalogue()` or defaults.
 *
 * Args:
 *   planKey: Plan slug (`maker` or `studio`).
 *
 * Returns:
 *   Positive integer monthly AI credit cap.
 */
export async function monthlyCreditLimit(planKey: string): Promise<number> {
  try {
    const { catalogue } = await getPlanCatalogue();
    const tier = catalogue.tiers.find((t) => t.key === planKey);
    if (tier && typeof tier.limits.aiCreditsPerMonth === "number" && tier.limits.aiCreditsPerMonth > 0) {
      return tier.limits.aiCreditsPerMonth;
    }
  } catch (err) {
    console.error("[billing] failed to read plan catalogue credit cap:", err);
  }
  return DEFAULT_MONTHLY_CREDITS[planKey] ?? DEFAULT_MONTHLY_CREDITS.maker;
}

/**
 * Fetches the active or latest subscription row for `scopeKey` (`user:username` or `workspace:id`).
 *
 * Args:
 *   scopeKey: Workspace or user scope key.
 *
 * Returns:
 *   Matching subscription record, or null if none is stored yet.
 */
export async function getSubscription(scopeKey: string): Promise<SubscriptionRecord | null> {
  const rows = await q<DbSubRow>(
    `SELECT id, scope_key, email, stripe_customer_id, stripe_subscription_id,
            plan_key, billing_interval, status, current_period_end, cancel_at_period_end, updated_at
     FROM billing_subscriptions
     WHERE scope_key = $1
     LIMIT 1`,
    [scopeKey]
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

/**
 * Inserts or updates a workspace/user Stripe subscription record.
 *
 * Args:
 *   input: Subscription fields synced from Stripe Checkout or webhooks.
 *
 * Returns:
 *   Persisted subscription record.
 */
export async function upsertSubscription(input: {
  scopeKey: string;
  email?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  planKey?: string;
  billingInterval?: string;
  status: string;
  currentPeriodEnd?: Date | string | null;
  cancelAtPeriodEnd?: boolean;
}): Promise<SubscriptionRecord> {
  const periodIso = input.currentPeriodEnd
    ? typeof input.currentPeriodEnd === "string"
      ? input.currentPeriodEnd
      : input.currentPeriodEnd.toISOString()
    : null;
  const rows = await q<DbSubRow>(
    `INSERT INTO billing_subscriptions (
       scope_key, email, stripe_customer_id, stripe_subscription_id,
       plan_key, billing_interval, status, current_period_end, cancel_at_period_end
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (scope_key) DO UPDATE SET
       email = COALESCE(EXCLUDED.email, billing_subscriptions.email),
       stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, billing_subscriptions.stripe_customer_id),
       stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, billing_subscriptions.stripe_subscription_id),
       plan_key = EXCLUDED.plan_key,
       billing_interval = EXCLUDED.billing_interval,
       status = EXCLUDED.status,
       current_period_end = COALESCE(EXCLUDED.current_period_end, billing_subscriptions.current_period_end),
       cancel_at_period_end = EXCLUDED.cancel_at_period_end,
       updated_at = now()
     RETURNING id, scope_key, email, stripe_customer_id, stripe_subscription_id,
               plan_key, billing_interval, status, current_period_end, cancel_at_period_end, updated_at`,
    [
      input.scopeKey,
      input.email ?? null,
      input.stripeCustomerId ?? null,
      input.stripeSubscriptionId ?? null,
      input.planKey ?? "maker",
      input.billingInterval ?? "month",
      input.status,
      periodIso,
      Boolean(input.cancelAtPeriodEnd),
    ]
  );
  return toRecord(rows[0]!);
}

/**
 * Updates subscription status by Stripe subscription or customer ID when metadata is absent.
 *
 * Args:
 *   stripeSubscriptionId: Stripe subscription ID (`sub_...`).
 *   patch: Partial fields to update (`status`, `cancelAtPeriodEnd`, `currentPeriodEnd`).
 *
 * Returns:
 *   Updated record or null when no matching subscription exists.
 */
export async function updateSubscriptionByStripeId(
  stripeSubscriptionId: string,
  patch: { status: string; cancelAtPeriodEnd?: boolean; currentPeriodEnd?: Date | null }
): Promise<SubscriptionRecord | null> {
  const rows = await q<DbSubRow>(
    `UPDATE billing_subscriptions
     SET status = $2,
         cancel_at_period_end = COALESCE($3, cancel_at_period_end),
         current_period_end = COALESCE($4, current_period_end),
         updated_at = now()
     WHERE stripe_subscription_id = $1
     RETURNING id, scope_key, email, stripe_customer_id, stripe_subscription_id,
               plan_key, billing_interval, status, current_period_end, cancel_at_period_end, updated_at`,
    [
      stripeSubscriptionId,
      patch.status,
      patch.cancelAtPeriodEnd ?? null,
      patch.currentPeriodEnd ? patch.currentPeriodEnd.toISOString() : null,
    ]
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

/**
 * Claims a Stripe webhook event ID idempotently so duplicate deliveries are safely skipped.
 *
 * Args:
 *   eventId: Stripe event ID (`evt_...`).
 *   eventType: Stripe event type string.
 *   payload: Raw event payload object.
 *
 * Returns:
 *   True if this worker claimed the event for processing; false if already processed.
 */
export async function claimStripeWebhookEvent(
  eventId: string,
  eventType: string,
  payload: unknown
): Promise<boolean> {
  const rows = await q<{ event_id: string }>(
    `INSERT INTO stripe_webhook_events (event_id, event_type, payload)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING event_id`,
    [eventId, eventType, JSON.stringify(payload ?? {})]
  );
  return rows.length > 0;
}

/**
 * Computes current month's AI credit usage, allowance, and remaining balance for `scopeKey`.
 *
 * Args:
 *   scopeKey: Workspace or user scope key.
 *   planKey: Active plan slug (`maker` or `studio`).
 *
 * Returns:
 *   CreditSummary for the current UTC month.
 */
export async function getCreditSummary(scopeKey: string, planKey = "maker"): Promise<CreditSummary> {
  const periodYm = currentPeriodYm();
  const [baseLimit, ledger] = await Promise.all([
    monthlyCreditLimit(planKey),
    q<{ used: string | number; bonus?: string | number }>(
      `SELECT COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS used,
              COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS bonus
       FROM ai_credit_ledger
       WHERE scope_key = $1 AND period_ym = $2`,
      [scopeKey, periodYm]
    ),
  ]);
  const used = Math.max(0, Number(ledger[0]?.used ?? 0));
  const bonus = Math.max(0, Number(ledger[0]?.bonus ?? 0));
  const limit = baseLimit + bonus;
  return {
    scopeKey,
    planKey,
    periodYm,
    limit,
    used,
    remaining: Math.max(0, limit - used),
  };
}

/**
 * Atomically checks remaining monthly AI credits and deducts `credits` if sufficient balance exists.
 *
 * Args:
 *   scopeKey: Workspace or user scope key.
 *   planKey: Plan slug (`maker` or `studio`).
 *   credits: Positive credit cost for the agent run.
 *   reason: Human-readable ledger entry description.
 *   agentKey: Optional agent identifier for attribution.
 *
 * Returns:
 *   `{ ok: true, summary }` on debit success, or `{ ok: false, summary }` when balance is insufficient.
 */
export async function consumeCredits(
  scopeKey: string,
  planKey: string,
  credits: number,
  reason: string,
  agentKey?: string
): Promise<{ ok: boolean; summary: CreditSummary }> {
  const periodYm = currentPeriodYm();
  const baseLimit = await monthlyCreditLimit(planKey);

  return tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`credits:${scopeKey}:${periodYm}`]);
    const res = await c.query<{ used: string | number; bonus?: string | number }>(
      `SELECT COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS used,
              COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS bonus
       FROM ai_credit_ledger
       WHERE scope_key = $1 AND period_ym = $2`,
      [scopeKey, periodYm]
    );
    const used = Math.max(0, Number(res.rows[0]?.used ?? 0));
    const bonus = Math.max(0, Number(res.rows[0]?.bonus ?? 0));
    const limit = baseLimit + bonus;
    if (used + credits > limit) {
      return {
        ok: false,
        summary: {
          scopeKey,
          planKey,
          periodYm,
          limit,
          used,
          remaining: Math.max(0, limit - used),
        },
      };
    }
    await c.query(
      `INSERT INTO ai_credit_ledger (scope_key, period_ym, delta, reason, agent_key)
       VALUES ($1, $2, $3, $4, $5)`,
      [scopeKey, periodYm, -Math.abs(credits), reason, agentKey ?? null]
    );
    const nextUsed = used + credits;
    return {
      ok: true,
      summary: {
        scopeKey,
        planKey,
        periodYm,
        limit,
        used: nextUsed,
        remaining: Math.max(0, limit - nextUsed),
      },
    };
  });
}

/**
 * Grants positive bonus credits (such as a one-time +500 AI Credit Top-Up Pack) into the current month.
 *
 * Args:
 *   scopeKey: Workspace or user scope key.
 *   credits: Positive number of bonus credits to add.
 *   reason: Human-readable ledger entry description.
 *
 * Returns:
 *   Inserted credit delta.
 */
export async function grantBonusCredits(scopeKey: string, credits: number, reason: string): Promise<number> {
  const positive = Math.max(1, Math.round(credits));
  await q(
    `INSERT INTO ai_credit_ledger (scope_key, period_ym, delta, reason, agent_key)
     VALUES ($1, $2, $3, $4, $5)`,
    [scopeKey, currentPeriodYm(), positive, reason, "credit_topup"]
  );
  return positive;
}

/**
 * Lists recent subscriber records for the Admin -> Payments Subscribers view.
 *
 * Args:
 *   limit: Maximum rows returned (default 100).
 *
 * Returns:
 *   Subscription records sorted newest update first.
 */
export async function listAllSubscriptions(limit = 100): Promise<SubscriptionRecord[]> {
  const rows = await q<DbSubRow>(
    `SELECT id, scope_key, email, stripe_customer_id, stripe_subscription_id,
            plan_key, billing_interval, status, current_period_end, cancel_at_period_end, updated_at
     FROM billing_subscriptions
     ORDER BY updated_at DESC, id DESC
     LIMIT $1`,
    [limit]
  );
  return rows.map(toRecord);
}

/**
 * Enforces the active subscription's non-archived concepts quota before creating a new concept.
 * Platform administrators bypass this check so administrative maintenance and tests never block.
 *
 * Args:
 *   scopeKey: Workspace or user scope key (`user:...`).
 *   isAdmin: True if caller is platform administrator.
 */
export async function assertConceptQuota(scopeKey: string, isAdmin = false): Promise<void> {
  if (isAdmin) return;
  const sub = await getSubscription(scopeKey);
  const planKey = sub?.status === "active" || sub?.status === "trialing" ? sub.planKey : "maker";
  const { catalogue } = await getPlanCatalogue();
  const tier = catalogue.tiers.find((t) => t.key === planKey) ?? catalogue.tiers.find((t) => t.key === "maker");
  const maxConcepts = tier?.limits.concepts ?? null;
  if (maxConcepts === null || maxConcepts <= 0) return;

  const countRows = await q<{ n: string }>("SELECT count(*)::text AS n FROM projects WHERE archived_at IS NULL");
  const activeCount = Number(countRows[0]?.n ?? 0);
  if (activeCount >= maxConcepts) {
    throw new HttpError(
      402,
      `Your ${tier?.name ?? planKey} plan supports up to ${maxConcepts} active concepts. Upgrade to Studio in /welcome#pricing or archive an older concept.`
    );
  }
}
