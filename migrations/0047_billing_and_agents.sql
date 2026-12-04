-- Up Migration
-- Stripe billing subscriptions, webhook idempotency ledger, monthly AI credit metering, and Dual-Fleet agent runs.

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  scope_key TEXT NOT NULL UNIQUE,
  email TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT UNIQUE,
  plan_key TEXT NOT NULL DEFAULT 'maker',
  billing_interval TEXT NOT NULL DEFAULT 'month',
  status TEXT NOT NULL DEFAULT 'inactive',
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_credit_ledger (
  id BIGSERIAL PRIMARY KEY,
  scope_key TEXT NOT NULL,
  period_ym TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  agent_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_credit_ledger_scope_period_idx
  ON ai_credit_ledger (scope_key, period_ym, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_runs (
  id BIGSERIAL PRIMARY KEY,
  project_id TEXT NOT NULL,
  fleet TEXT NOT NULL,
  agent_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  credits_used INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_runs_project_created_idx
  ON agent_runs (project_id, created_at DESC);

-- Down Migration
DROP TABLE IF EXISTS agent_runs;
DROP TABLE IF EXISTS ai_credit_ledger;
DROP TABLE IF EXISTS stripe_webhook_events;
DROP TABLE IF EXISTS billing_subscriptions;
