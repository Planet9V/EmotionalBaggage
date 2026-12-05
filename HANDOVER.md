# Shipwright — Engineering & Operations Handover

This document is a zero-context engineering, operations, and release handover for **Shipwright** (`Planet9V/EmotionalBaggage`). Any new human engineer or AI session can use it to orient, test, build, deploy, and execute the Live cutover safely.

---

## 1. Workspace Isolation & Hard Constraints

- **Active Repository Path**: `/Users/jim/Desktop/EmotionalBaggage`
- **Strict Isolation Rule**: Work **ONLY** inside `/Users/jim/Desktop/EmotionalBaggage`. **NEVER** modify `/Users/jim/Desktop/robot_lidar`, and **NEVER** create or edit `main.py`.
- **In-App Documentation Mirror**: [`docs/guide/handover.md`](./docs/guide/handover.md) serves this handover inside the `/docs/handover` Wiki route.

---

## 2. Live Railway Production State

| Property | Value |
| :--- | :--- |
| **Public URL** | `https://emotionalbaggage-production.up.railway.app` |
| **Railway Service ID (`web`)** | `65df9649-146c-4d60-9713-ab9875346a35` |
| **Railway Environment ID (`production`)** | `a41449fa-ba8a-436d-9621-bb89fcffa97d` |
| **Latest Feature Commit (before docs)** | `dc99dfc1e90cbaab40900896d1b7b0a583904b4a` (`feat: add funnel tracking, legal pages, stripe sdk`) |
| **Verified Deployment ID** | `74836e66-4f19-4ccf-82c2-6a1cda6448cc` (`status: "SUCCESS"`, Next.js 16.4.6) |
| **Health Endpoint** | `GET /api/health` -> `{"ok":true}` |
| **Deployed Services** | `web` (public), `planner` (`planner.railway.internal:8000`), `pgvector` (`pgvector.railway.internal:5432`) |
| **Not Deployed on Railway** | `slicer` (optional OrcaSlicer image; kept undeployed per `docs/guide/railway.md`) |

---

## 3. Live Integrations & Verification Snapshot

### SMTP Email (`eigenia.nl`)
- **Sender / Account**: `jim@eigenia.nl` via `eigenia.nl` SMTP — **working** in production.
- **Usage**: Lifecycle emails (`subscription_welcome`, `payment_failed_dunning`, `day1_first_bom`, `day7_first_slice` in `src/lib/billing/lifecycleEmail.ts`) and Auth2 verification/reset emails (`src/lib/auth2/mail.ts`).

### Stripe Billing (**Test / Sandbox Mode** — Synced & Verified)
- **SDK & Client**: `stripe@^23.2.0` in `src/lib/billing/stripeClient.ts`, `src/lib/billing/stripeSync.ts`, and `src/lib/billing/subscriptions.ts`.
- **Status Endpoint**: `GET /api/billing/status` returns `{"stripeConfigured":true,"mode":"test",...}`.
- **Synced Catalog & Checkout Routes**: All 4 plan/interval checkout calls (`maker`/`studio` × `month`/`year` via `POST /api/billing/checkout`) return valid `cs_test_...` Checkout Sessions, and `POST /api/billing/topup` creates `$10 (+500 AI Credits)` sessions.
- **Verified Live Sandbox Objects**:
  - Customer: `cus_VksRicEOOPQoM2`
  - Maker Monthly Subscription: `sub_1UjHp3B1cKsATY1fDdYJjDDD` (`active`)
  - Studio Annual Subscription: `sub_1UjMglB1cKsATY1fgFCbYZKH` (`active`)
- **Webhook Endpoint**: `/api/billing/stripe/webhook` (verifies `Stripe-Signature` via `verifyStripeWebhookSignature`, claims events idempotently via `claimStripeWebhookEvent`).

### Public Showcase, Funnel & Legal Routes (Verified HTTP 200 / 204)
- `/welcome` — Early-access & pricing page with legal footer links and disclosure; `Annual (Save 20%)` toggle dispatches `POST /api/events` (`billing_toggle`) -> HTTP `204`.
- `/builds/baggage-claims-pro-duo` — Public hardware teardown dispatches `page_view` & `teardown_view` -> HTTP `204`.
- `/legal/terms`, `/legal/privacy`, `/legal/refunds` — Public static legal pages returning HTTP `200` when signed out.
- `/agents`, `/account`, `/admin` (Funnel, Pricing and tiers, Payments tabs) — Dual-Fleet Agent Studio, Account Billing card (`src/app/account/BillingCard.tsx`), and Admin conversion reporting (`src/components/admin/FunnelTab.tsx`).

---

## 4. Operational Runbooks

### 4.1 Local Docker Build (No BuildKit Pull)
On machines where BuildKit remote pulls stall or fail, disable BuildKit when rebuilding `web`:

```bash
cd /Users/jim/Desktop/EmotionalBaggage
DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build --no-deps --wait web
```

For full stack startup from scratch:

```bash
cd /Users/jim/Desktop/EmotionalBaggage
DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build --wait
```

### 4.2 Vitest Unit vs. Full PostgreSQL Suites
`vitest.config.mts` skips `tests/plan/planner.setup.ts` and `tests/auth/session.setup.ts` automatically when `VITEST_UNIT_ONLY=1` is set (or when targeting `src/` files directly).

- **Fast Unit & Guardrail Run (no DB needed)**:
  ```bash
  cd /Users/jim/Desktop/EmotionalBaggage
  AUTH2=0 VITEST_UNIT_ONLY=1 npx vitest run tests/docs.test.ts tests/ux/railway-images.test.ts tests/ux/next-step.test.ts tests/welcome tests/legal tests/auth/proxy.test.ts src/lib/billing src/lib/events
  ```
- **Full Integration Suite (requires throwaway PostgreSQL + Python planner)**:
  ```bash
  cd /Users/jim/Desktop/EmotionalBaggage
  DATABASE_URL=postgresql://localhost/c2r_test npm test
  ```
- **Typecheck, Lint, Production Build**:
  ```bash
  cd /Users/jim/Desktop/EmotionalBaggage
  npm run typecheck && npm run lint && npm run build
  ```

### 4.3 Playwright E2E Scripts
- Test config: `playwright.config.ts`; test specs: `tests/e2e/*.spec.ts` (`auth.setup.ts`, `pages.spec.ts`, `a11y.spec.ts`, `keyboard.spec.ts`, `print.spec.ts`, `save.spec.ts`, `sidebar.spec.ts`, `sign-out.spec.ts`, `signed-out.spec.ts`).
- Run browser suite:
  ```bash
  cd /Users/jim/Desktop/EmotionalBaggage
  npm run test:e2e
  ```
- Ad-hoc headless Playwright checks against `http://127.0.0.1:3000` or Railway sign in via `POST /api/auth/sign-in` (or `scripts/sign-in.mjs`) and verify HTTP status codes and zero console/page errors.

### 4.4 Railway GraphQL Deploy (`serviceInstanceDeployV2`)
Auto-deploy on push may require manual triggering via Railway's GraphQL API (`https://backboard.railway.com/graphql/v2`) using the token from `~/.railway/config.json` (`user.token` or `token`):

```bash
TOKEN=$(node -e 'const c=require(require("os").homedir()+"/.railway/config.json"); console.log(c.user?.token || c.token || "")')
COMMIT_SHA=$(git -C /Users/jim/Desktop/EmotionalBaggage rev-parse HEAD)

curl -sS -X POST https://backboard.railway.com/graphql/v2 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"query\":\"mutation { serviceInstanceDeployV2(serviceId: \\\"65df9649-146c-4d60-9713-ab9875346a35\\\", environmentId: \\\"a41449fa-ba8a-436d-9621-bb89fcffa97d\\\", commitSha: \\\"$COMMIT_SHA\\\") }\"}"
```

Poll `deployment(id: "<id>") { status staticUrl }` and `deploymentLogs(deploymentId: "<id>", limit: 60)` until `status === "SUCCESS"` and verify `GET https://emotionalbaggage-production.up.railway.app/api/health` returns `{"ok":true}`.

### 4.5 Stripe Test -> Live Cutover Checklist
1. In the **Stripe Dashboard (Live mode)**, create a webhook endpoint pointing to `https://<live-domain>/api/billing/stripe/webhook` subscribed to:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
2. In Shipwright **Admin -> Payments**, replace the Sandbox credentials with Live keys (`pk_live_...`, `sk_live_...`, and Live `whsec_...`) and save.
3. Verify `GET /api/billing/status` returns `{"stripeConfigured":true,"mode":"live",...}`.
4. In Shipwright **Admin -> Pricing and tiers**, click **Sync Plans to Stripe** (`POST /api/admin/plans/sync-stripe`) once in Live mode so `plans.catalogue` stores the Live `price_...` IDs for Maker (`$20/mo`, `$192/yr`) and Studio (`$40/mo`, `$384/yr`).
5. Run one controlled checkout smoke test (verify `checkout.stripe.com` loads without the `Sandbox` badge and uses `cs_live_...`, or use a 100%-off promo code / immediate refund) and confirm `checkout.session.completed` updates `billing_subscriptions` and sends the welcome email.

---

## 5. Critical Test Guardrails (NEVER Violate)

Do **not** break these test assertions when editing copy, docs, routes, or Dockerfiles:

1. **`tests/welcome/early-access-page.test.ts`**:
   - Welcome copy (`src/components/welcome/content.ts`) must **never** contain: `"free"`, `"faster"`, `"demo"`, `"github"`, `"open source"`, `"open-source"`, `"self-host"`, `"docker"`, `"apache"`, `"being built"`, `"run it yourself"`, or `"request access"`.
   - FAQ Q&A must never match `/\bown(s|ed|er|ership)\b/i`.
   - `ACTION.label` must stay `"Claim an early-access place"`.
   - `PRICING.first` must stay `"Early-access members are asked first when paid plans open."`.
   - `FOOTER.privacy` must stay `"Visits to this page are counted on our own server. Nothing is sent to anyone else."`.
2. **`tests/api/events.test.ts`**:
   - Unlisted event names such as `"purchase"` in `POST /api/events` **must return HTTP 400** (`EVENT_NAMES` whitelist in `src/lib/events/shared.ts`).
   - `FunnelCounts` (`visits`, `reachedPricing`, `startedForm`, `sentForm`, `claimedPlace`) and existing `funnelReport()` / `cleanupEvents()` contracts must remain unchanged.
   - `DNT: 1`, `Sec-GPC: 1`, crawlers, and empty User-Agent requests must return HTTP `204` and store zero rows.
3. **`tests/docs.test.ts`**:
   - Every entry in `DOC_PAGES` (`src/lib/docs.ts`) must resolve to a markdown file starting with `# ` and having length `> 1500` characters.
   - `docs/guide/user.md` must mention **every** stage label and **every** section label from `STAGES` (`src/lib/menu.ts`).
   - `docs/guide/admin.md` must document **every** `VAR=` setting in `.env.example` before `# Not built yet`.
4. **`tests/ux/railway-images.test.ts`**:
   - `docs/guide/railway.md` **must** contain `"slicer has not been deployed"`, `"Deploy latest commit"`, and all 8 tokens: `RAILWAY_DOCKERFILE_PATH`, `RAILWAY_SHM_SIZE_BYTES`, `PLANNER_URL`, `SLICER_URL`, `TRUST_PROXY`, `DATABASE_URL`, `railway.internal`, `/api/health`.
   - `planner/Dockerfile` and `slicer/Dockerfile` must keep `ENV HOST=0.0.0.0 PORT=8000` and `--host "$HOST" --port "$PORT"`; `Dockerfile` must keep `PORT=3000 HOSTNAME=0.0.0.0` and `node -r ./client-address.cjs server.js`.
5. **`tests/ux/next-step.test.ts`**:
   - Workbench pages (`src/app/docs/page.tsx`, `AdminView.tsx`, `IntegrationsView.tsx`, `ChangePassword.tsx`, `ConceptsView.tsx`, `SupportedPrinters.tsx`) must keep `eyebrow="Workbench"` and `nextStep={false}` on `<PageHeader>`.

---

## 6. Prioritized Next Steps for Go-Live

1. **Attach Custom Domain**: Configure the production custom domain in Railway, point DNS, and verify HTTPS + `/api/health` + `TRUST_PROXY=1`.
2. **Switch Stripe to Live & Re-Sync Plans**: Update Admin -> Payments with Live Stripe keys + Live webhook secret, then run **Sync Plans to Stripe** once in Live mode (Section 4.5).
3. **Lock Down `demo/demo` Account**: Change the default `demo` password via `/account` (or disable demo credentials / enable `AUTH2=1` invite-only rules) before opening public marketing traffic.
4. **Resolve 5 GitHub Dependabot Alerts**: Triage and patch the 5 open alerts on `Planet9V/EmotionalBaggage` (`1 high`, `3 moderate`, `1 low`) via `npm audit` / `package.json` updates followed by a full regression run.
