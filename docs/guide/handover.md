# Project Handover & Operations

Zero-context engineering and operations handover for **Shipwright** (`Planet9V/EmotionalBaggage`), covering workspace boundaries, live Railway infrastructure, verified Stripe Test/Sandbox billing, operational runbooks, test guardrails, and the Go-Live checklist.

## Workspace & Isolation Rules

- **Repository root**: `/Users/jim/Desktop/EmotionalBaggage`
- **Strict isolation**: Work only inside `/Users/jim/Desktop/EmotionalBaggage`. Never modify `/Users/jim/Desktop/robot_lidar`, and never add or edit `main.py`.
- **Top-level mirror**: Kept in sync with `HANDOVER.md` at the repository root.

## Deployment & Operations Flow

```mermaid
flowchart LR
  DEV["Local Repo (EmotionalBaggage)"] -->|"Typecheck, Vitest, Build"| VER["Local & Docker Web Check"]
  VER -->|"git push origin main"| GH["GitHub (Planet9V/EmotionalBaggage)"]
  GH -->|"Railway GraphQL serviceInstanceDeployV2"| RW["Railway Web Service"]
  RW -->|"Private internal network"| PL["Planner Service (NetworkX)"]
  RW -->|"Private internal network"| PG["PostgreSQL + pgvector"]
  RW -->|"Checkout, Portal, Sync, Webhooks"| ST["Stripe API (Test -> Live)"]
  RW -->|"Lifecycle & Auth2 Mail"| SM["SMTP (eigenia.nl)"]
```

## Live Railway Deployment

| Component | Identifier / Value |
| :--- | :--- |
| **Public URL** | `https://emotionalbaggage-production.up.railway.app` |
| **Service ID (`web`)** | `65df9649-146c-4d60-9713-ab9875346a35` |
| **Environment ID (`production`)** | `a41449fa-ba8a-436d-9621-bb89fcffa97d` |
| **Feature Commit (pre-docs)** | `dc99dfc1e90cbaab40900896d1b7b0a583904b4a` |
| **Deployment ID** | `74836e66-4f19-4ccf-82c2-6a1cda6448cc` (`SUCCESS`) |
| **Health Check** | `GET /api/health` returning `{"ok":true}` |

The live stack runs `web`, `planner`, and `pgvector`. The optional `slicer` service remains undeployed on Railway as documented in the Railway deployment guide.

## Live Integrations Snapshot

### SMTP Email
- **Provider**: `eigenia.nl` (`jim@eigenia.nl`) — active and verified.
- **Consumers**: Billing lifecycle mailers (`src/lib/billing/lifecycleEmail.ts`) and Auth2 transactional mail (`src/lib/auth2/mail.ts`).

### Stripe Billing (Test / Sandbox Verified)
- **SDK**: Official `stripe@^23.2.0` (`src/lib/billing/stripeClient.ts`) with bounded 3-attempt retries and `Stripe.webhooks.signature.verifyHeader` verification.
- **Status**: `GET /api/billing/status` returns `stripeConfigured: true, mode: "test"`.
- **Synced Checkout Flows**: All 4 Maker/Studio × Monthly/Annual checkout requests (`POST /api/billing/checkout`) return valid `cs_test_...` sessions, and `POST /api/billing/topup` creates `$10 (+500 AI Credits)` sessions.
- **Verified Sandbox Records**: Customer `cus_VksRicEOOPQoM2`, Maker Monthly `sub_1UjHp3B1cKsATY1fDdYJjDDD` (`active`), Studio Annual `sub_1UjMglB1cKsATY1fgFCbYZKH` (`active`).

## Operational Runbooks

### Local Docker Web Rebuild
When BuildKit remote pulls stall locally, rebuild `web` with BuildKit disabled:

```bash
cd /Users/jim/Desktop/EmotionalBaggage
DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build --no-deps --wait web
```

### Vitest Unit vs. Full PostgreSQL Suites
- **Fast pure-unit run** (skips DB and Python planner setup):
  ```bash
  AUTH2=0 VITEST_UNIT_ONLY=1 npx vitest run tests/docs.test.ts tests/ux/railway-images.test.ts tests/ux/next-step.test.ts tests/welcome tests/legal tests/auth/proxy.test.ts src/lib/billing src/lib/events
  ```
- **Full database suite**:
  ```bash
  DATABASE_URL=postgresql://localhost/c2r_test npm test
  ```
- **Playwright E2E suite**: `npm run test:e2e` (`tests/e2e/`).

### Triggering a Railway Deploy via GraphQL
Reads the token from `~/.railway/config.json` and calls `serviceInstanceDeployV2` against `https://backboard.railway.com/graphql/v2` with the target `commitSha`, then polls `deployment(id)` and `deploymentLogs(deploymentId, limit: 60)` until `status === "SUCCESS"`.

### Stripe Test to Live Cutover
1. Create a Live webhook endpoint in Stripe Dashboard pointing to `https://<live-domain>/api/billing/stripe/webhook` for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed`.
2. Enter Live `pk_live_...`, `sk_live_...`, and `whsec_...` in **Admin -> Payments**.
3. Confirm `GET /api/billing/status` reports `mode: "live"`.
4. Click **Sync Plans to Stripe** in **Admin -> Pricing and tiers** (`POST /api/admin/plans/sync-stripe`) once in Live mode to populate Live `price_...` IDs.
5. Run one controlled checkout verification and confirm `billing_subscriptions` and welcome emails fire cleanly.

## Critical Test Guardrails

Never break these automated invariants when updating copy, docs, API routes, or Dockerfiles:

- `tests/welcome/early-access-page.test.ts`: Forbidden words (`free`, `faster`, `demo`, `github`, `open source`, `open-source`, `self-host`, `docker`, `apache`, `being built`, `run it yourself`, `request access`), no `own*` phrasing in FAQ, exact `ACTION.label`, `PRICING.first`, and `FOOTER.privacy`.
- `tests/api/events.test.ts`: Unlisted events such as `"purchase"` must return HTTP `400`; `FunnelCounts` fields must remain unchanged; `DNT`, `Sec-GPC`, and crawlers return `204` without writing rows.
- `tests/docs.test.ts`: Every `DOC_PAGES` entry starts with `# ` and exceeds 1,500 chars; `user.md` includes every `STAGES` and section label; `admin.md` documents every `.env.example` variable before `# Not built yet`.
- `tests/ux/railway-images.test.ts`: `railway.md` keeps `"slicer has not been deployed"`, `"Deploy latest commit"`, and all 8 required deployment/environment tokens; Dockerfiles keep `$HOST`/`$PORT` and `client-address.cjs` bindings.
- `tests/ux/next-step.test.ts`: Workbench pages (including `src/app/docs/page.tsx`) keep `eyebrow="Workbench"` and `nextStep={false}` on `<PageHeader>`.

## Prioritized Next Steps for Go-Live

1. **Custom domain**: Bind the production custom domain in Railway and verify TLS, `/api/health`, and `TRUST_PROXY=1`.
2. **Stripe Live cutover**: Swap to Live Stripe keys and re-run **Sync Plans to Stripe** once in Live mode.
3. **Lock down `demo/demo`**: Rotate or restrict the default `demo` credentials via `/account` before opening public traffic.
4. **Address 5 GitHub Dependabot alerts**: Resolve the `1 high`, `3 moderate`, and `1 low` dependency alerts and re-run the full test suite.
