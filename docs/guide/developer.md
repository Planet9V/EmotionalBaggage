# Developer guide

How the Shipwright codebase is organized, tested, and extended. The high-level actor and service boundaries are in **System context**.

## Stack

| Layer | Technology |
|---|---|
| Web framework | Next.js 16 (`next: 16.4.6`, App Router), React 19 (`19.3.0`), TypeScript 5 |
| Styling & UI | Tailwind CSS 4 (`tailwindcss: ^4.3.5`, `@theme` tokens in `src/app/globals.css`), shadcn/ui (`radix-ui`), Lucide icons |
| 3D & CAD | `three`, `@react-three/fiber`, `@react-three/drei`, `manifold-3d`, `three-3mf-exporter`, `occt-import-js` |
| Diagrams & Calendar | React Flow (`@xyflow/react`), `elkjs`, `@dagrejs/dagre`, `mermaid`, `@fullcalendar/*` |
| Data & Forms | TanStack Query v5, TanStack Table, `react-hook-form` + `zod` 4 |
| Database | PostgreSQL 19 + pgvector 0.8.7 via `pg` |
| Auth | Legacy session auth (`src/lib/auth.ts`) + Better Auth (`better-auth: 1.7.27`, `@better-auth/kysely-adapter`, `src/lib/auth2/`) |
| Billing & Mail | Official `stripe` Node SDK (`stripe: ^23.2.0`), `nodemailer: 10.6.1` |
| Python services | `planner/` (FastAPI, NetworkX, WireViz, OpenSCAD), `slicer/` (FastAPI wrapper around OrcaSlicer) |
| Testing | Vitest 5 (`vitest.config.mts`) + Playwright (`@playwright/test`) + `@axe-core/playwright` |

## Run it locally

```bash
npm ci
createdb c2r
DATABASE_URL=postgresql://localhost/c2r npm run dev
```

To run the Python planner alongside Next.js:

```bash
cd planner && pip install -r requirements-dev.txt && uvicorn main:app --port 8811
PLANNER_URL=http://localhost:8811 DATABASE_URL=postgresql://localhost/c2r npm run dev
```

## Architecture and route map

### App pages

| Route | Purpose | Auth / Shell |
|---|---|---|
| `/` | Authenticated workbench overview; signed-out visitors redirect to `/welcome`. | Protected (`proxy.ts`) |
| `/welcome`, `/welcome/early` | Public showcase, Pro Duo preview, origin film, pricing cards, early-access form. | Public, bare shell (`Shell.tsx`) |
| `/builds/[slug]` | Public hardware teardown (`SUPPORTED_SLUG = "baggage-claims-pro-duo"`). | Public, bare shell |
| `/legal/terms`, `/legal/privacy`, `/legal/refunds` | Typed public legal policy pages (`src/lib/legal/policies.ts`). | Public, bare shell |
| `/s/[stage]/[section]` | Stage section views (`SectionPage.tsx` dispatching to `VIEWS`, including `studio` for Hardware Studio). | Protected |
| `/agents` | Dual-Fleet Agent Studio (`AgentStudioView.tsx`) with credit metering & HITL approval queue. | Protected |
| `/account` | Password management & `BillingCard` (`+500 Credits ($10)` top-ups & Stripe Portal). | Protected |
| `/admin` | Platform administration (`AdminView.tsx`: Payments, Pricing, Email, Funnel, Users, Workspaces, etc.). | Protected (`adminRoute` / `platformAdmin`) |
| `/status`, `/story`, `/chat`, `/files`, `/process`, `/plan`, `/drafts`, `/optimise`, `/traceability`, `/activity`, `/report`, `/integrations`, `/printers`, `/docs` | Whole-concept and workbench tools. | Protected |
| `/l/[code]` | Tracked UTM short link redirect + daily click counter. | Open |

### Key API routes

| Area | Endpoints | Implementation notes |
|---|---|---|
| **Billing & Stripe** | `GET /api/billing/status`, `POST /api/billing/checkout`, `GET /api/billing/checkout-status`, `POST /api/billing/topup`, `POST /api/billing/portal`, `POST /api/billing/stripe/webhook` | `status`, `checkout`, `checkout-status`, and `stripe/webhook` are in `OPEN` (`tests/auth/routes.test.ts`); `topup` and `portal` require a session. |
| **Admin Plans & Payments** | `GET/PUT/DELETE /api/admin/plans`, `POST /api/admin/plans/sync-stripe`, `GET /api/admin/payments`, `GET /api/admin/payments/subscribers` | `sync-stripe`, `plans`, and `subscribers` enforce `platformAdmin: true`. |
| **Admin Funnel & Mail** | `GET/PUT /api/admin/funnel`, `PUT /api/admin/settings` (`mail`), `POST /api/admin/test` (`smtp`, `mail-message`), `GET/POST /api/admin/users`, `GET/POST /api/admin/workspaces` | Guarded by `adminRoute(..., { platformAdmin: true })` and `src/lib/admin/guard.ts`. |
| **First-Party Events** | `POST /api/events` | Open (`route.open`), 4 KB body limit, strict Zod `EventBody` validation (`src/lib/events/shared.ts`). |
| **Dual-Fleet Agents** | `GET/POST /api/agents/runs`, `PATCH /api/agents/runs/[id]` | Debits `ai_credit_ledger` atomically with `pg_advisory_xact_lock`, persists `agent_runs` in `draft` status for HITL review. |
| **Hardware Link & TwinScan** | `GET/PUT /api/projects/[id]/hardware-link`, `POST /api/projects/[id]/hardware-link/ensure-showcase`, `GET /api/integrations/twinscan/health`, `GET /api/integrations/twinscan/envelope`, `POST /api/integrations/twinscan/materialize`, `GET/POST /api/integrations/twinscan/field-tests`, `POST /api/integrations/twinscan/verify-claims`, `POST /api/integrations/twinscan/jobs/[jobType]`, `ALL /api/integrations/twinscan/proxy/[...path]`, `POST /api/integrations/twinscan/webhook` | All proxy/project endpoints require session; `/api/integrations/twinscan/webhook` is in `OPEN` and authenticates via `X-Shipwright-Signature` HMAC-SHA256. |

## Stripe SDK & billing implementation (`src/lib/billing/`)

- **SDK + bounded-retry client (`src/lib/billing/stripeClient.ts`)**:
  - Uses `stripe@^23.2.0`: `createStripeSdkClient(settings)` instantiates `new Stripe(settings.secretKey, { maxNetworkRetries: 2, timeout: 15_000 })` and overrides `host`, `protocol`, and `port` whenever `settings.apiBase !== "https://api.stripe.com"` (for local stand-ins).
  - `verifyStripeWebhookSignature(rawBody, signatureHeader, webhookSecret, toleranceSeconds = 300, nowSeconds?)` delegates to `Stripe.webhooks.signature.verifyHeader(...)` in production and provides a deterministic timing-safe HMAC-SHA256 path when `nowSeconds` is passed in tests.
  - `stripeApiRequest<T>()` executes REST calls to `${settings.apiBase}/v1${path}` with `AbortSignal.timeout(15_000)`, up to `3` attempts on transient `429` / `>= 500` / network errors (`150ms * attempt` backoff), and `stderr` error logging via `console.error`.
  - Checkout & Portal helpers: `createStripeCheckoutSession`, `retrieveStripeCheckoutSession`, `createStripePortalSession`, and `createCreditTopupCheckoutSession` (`mode: "payment"`, `$10` / `1000` cents for `+500` credits).
- **Catalog Sync (`src/lib/billing/stripeSync.ts`)**: `syncCatalogueToStripe(settings, catalogue)` fetches active `/products` and `/prices`, matches `metadata.shipwright_plan_key`, creates missing Stripe Products and Monthly/Annual recurring Prices, and writes `stripePriceMonthly` / `stripePriceYearly` (`price_...`) back onto the cloned `PlanCatalogue`.
- **Subscriptions & Credit Metering (`src/lib/billing/subscriptions.ts`)**:
  - Tables in `migrations/0047_billing_and_agents.sql`: `billing_subscriptions`, `stripe_webhook_events`, `ai_credit_ledger`, `agent_runs`.
  - `claimStripeWebhookEvent(eventId, eventType, payload)` uses `INSERT ... ON CONFLICT (event_id) DO NOTHING` so duplicate Stripe deliveries and optimistic `checkout-status` returns are strictly idempotent.
  - `consumeCredits()` acquires `pg_advisory_xact_lock(hashtext('credits:' || scopeKey || ':' || periodYm))` inside `tx()` before checking `limit = baseLimit + bonus` and inserting a negative ledger entry.
  - `assertConceptQuota()` enforces the active tier's `concepts` cap (HTTP `402` when reached; platform administrators bypass for maintenance/tests).
- **Lifecycle Email (`src/lib/billing/lifecycleEmail.ts`)**: `buildLifecycleEmail` and `sendLifecycleEmail` dispatch `subscription_welcome`, `payment_failed_dunning`, `day1_first_bom`, and `day7_first_slice` via `currentMailSender()`, catching SMTP errors so webhook handlers never fail if mail is unconfigured or offline.

## First-party `/api/events` & Funnel rules

- **Allowed event names (`EVENT_NAMES` in `src/lib/events/shared.ts`)**:
  `page_view`, `section_view`, `cta_click`, `plan_click`, `form_start`, `form_submit`, `form_error`, `example_open`, `film_start`, `film_scene`, `sound_on`, `billing_toggle`, `checkout_start`, `checkout_complete`, `checkout_cancel`, `teardown_view`.
- **Strict validation**: `EventBody` validates against `z.enum(EVENT_NAMES)`. Unlisted event names such as `"purchase"` are **rejected with HTTP `400`** (`The event is not valid: event`).
- **Backwards-compatible `FunnelCounts`**: `FunnelCounts` (`visits`, `reachedPricing`, `startedForm`, `sentForm`, `claimedPlace`) on `total`, `days`, and `bySource` in `FunnelReport` is unchanged. The five conversion events are aggregated separately in `ConversionCounts` (`teardownViews`, `billingToggles`, `checkoutStarts`, `checkoutCompletes`, `checkoutCancels`) under `FunnelReport.conversion`, with rate helpers `conversionRate()`, `checkoutCompletionRate()`, and `formatConversionRate()`.
- **Privacy enforcement**: `POST /api/events` silently drops (`204 No Content`, `cache-control: no-store`) any request with `DNT: 1`, `Sec-GPC: 1`, a crawler `User-Agent`, or over `240` events per 10-minute window per IP. `cleanDetail()` removes email-like values and strips referrer URLs down to their hostname; `cleanPath()` strips query strings and fragments.

## Hardware Link & TwinScan Bridge (`src/lib/twinscan/`)

- `src/lib/twinscan/client.ts` resolves the Hardware Engine URL (`TWINSCAN_API_URL` -> `PLANNER_URL` -> `planner.url` in Postgres `settings`) and shared secret (`ensureTwinscanSecret()` reading `credentials` `twinscan.sharedSecret` or `SHIPWRIGHT_SHARED_SECRET`, auto-generating a 256-bit hex secret in PostgreSQL if unset).
- Outbound calls mint short-lived HS256 JWTs (`mintShipwrightJwt`), retry transient failures up to 3 times with exponential backoff, and degrade gracefully to `{ configured: false }` when unconfigured.
- Incoming callbacks on `/api/integrations/twinscan/webhook` verify `X-Shipwright-Signature` (`sha256=<hex>`) in constant time (`verifyTwinscanWebhookSignature`).
- `src/lib/twinscan/materialize.ts` writes `hardware.envelope/v2` BOM, wiring, enclosure specs, and `.stl`/`.3mf` artifacts into Shipwright `items` and `files` transactionally, with `EmptyOverwriteError` (`409`) protection against wiping populated concepts with an empty project.

## Testing tiers (Vitest & Playwright)

### Vitest suites (`vitest.config.mts`)

1. **Pure unit & component tests (no Postgres or Python planner needed)**:
   `vitest.config.mts` disables `globalSetup` (`tests/plan/planner.setup.ts`) and `setupFiles` (`tests/auth/session.setup.ts`) when `VITEST_UNIT_ONLY=1` is set (or when all CLI target paths are under `src/`):
   ```bash
   VITEST_UNIT_ONLY=1 npx vitest run src/lib/billing src/lib/events src/lib/agents tests/docs.test.ts tests/ux/railway-images.test.ts
   ```
2. **Outside Docker with `AUTH2=0`**:
   When running `tests/auth/proxy.test.ts` or similar unit tests on a host machine whose local PostgreSQL does not have the Docker `c2r` role or `auth2_settings` table populated, set `AUTH2=0` alongside `VITEST_UNIT_ONLY=1`:
   ```bash
   AUTH2=0 VITEST_UNIT_ONLY=1 npx vitest run tests/legal/policies.test.ts tests/auth/proxy.test.ts src/lib/billing src/lib/events
   ```
   (Without `AUTH2=0`, tests that exercise `proxy()`'s database switch lookup hit port 5432 and return `503` if Docker's `db` is not exposed there.)
3. **Full Postgres + Planner integration suite**:
   ```bash
   createdb c2r_test
   DATABASE_URL=postgresql://localhost/c2r_test npm test
   ```
   Runs sequentially (`fileParallelism: false`), executes all route handler tests against real PostgreSQL, starts the Python planner, and runs `tests/auth/routes.test.ts` (which scans every `src/app/api/**/route.ts` on disk to enforce session checks unless listed in `OPEN`).
4. **Typecheck, lint, dead code, notices**:
   ```bash
   npm run typecheck
   npm run lint
   npm run deadcode
   npm run notices:check
   ```

### Playwright E2E (`tests/e2e/`)

Build `.next/standalone` first, then run the Playwright suite:

```bash
npm run build
npx playwright install chromium   # once per machine
E2E_DATABASE_URL=postgresql://c2r:c2r@localhost:5432/c2r_e2e npm run test:e2e
```

`tests/e2e/server.mjs` recreates the `e2e` database, starts the planner, and serves `.next/standalone`. Set `E2E_CHROME=system` to use an installed Chrome binary. `a11y.spec.ts` runs axe-core in light and dark themes, and `helpers.ts` asserts zero uncaught page errors, zero console errors, and zero unexpected 4xx/5xx same-origin responses across sidebar routes, `/docs` pages, and `FIXED_ROUTES`.

## Layout & shared primitives

| Path | Responsibility |
|---|---|
| `src/lib/menu.ts` | Authoritative `STAGES` and sections; every section maps to a `store` key. |
| `src/lib/domain/` | Zod schemas and domain readers (`toPart`, `readWires`, `toDecision`, `stepsFromItems`). |
| `src/lib/api/route.ts` | `route()`, `route.open()`, `body()`, `requireProject()`, `sessionOf()`, CSRF Origin check, 4 MB default cap. |
| `src/lib/billing/` | `stripeClient.ts`, `stripeSync.ts`, `subscriptions.ts`, `lifecycleEmail.ts`. |
| `src/lib/agents/` | `registry.ts` (8 Dual-Fleet definitions) and `runner.ts` (credit-metered execution + HITL transitions). |
| `src/lib/events/` | `shared.ts` (schemas, privacy scrubbers, `ConversionCounts`) and `store.ts` (PostgreSQL funnel queries & retention). |
| `src/lib/legal/policies.ts` | Typed `TERMS`, `PRIVACY`, and `REFUNDS` policy documents rendered by `LegalPageShell.tsx`. |
| `src/lib/twinscan/` | `client.ts`, `materialize.ts`, `link.ts`, `economics.ts`, `fieldTest.ts`, `workspace.ts`. |
| `src/lib/db.ts` | Connection pool, migrations, `q()`, `tx()`, `audit()`, `logEvent()`. |
| `migrations/` | Numbered SQL migrations applied automatically in order on startup. |

## Extension recipes

- **Add a stage section**: add the entry to `STAGES` in `src/lib/menu.ts` (`view: "items"` uses the generic list/board view; custom views register in `VIEWS` inside `src/components/views/SectionPage.tsx`), and add its exact `label` to `docs/guide/user.md` so `tests/docs.test.ts` passes.
- **Add an API route**: wrap handlers in `route(...)` (or `adminRoute(...)` for Admin). If it must be unauthenticated, use `route.open(...)` and deliberately add the path to `OPEN` in `tests/auth/routes.test.ts`. Register mutating project routes in `tests/trace/write-paths.test.ts`.
- **Add a Dual-Fleet agent**: add its `AgentKey` and `AgentDefinition` (`fleet`, `credits`, `requiresApproval: true`, `outputs`) to `AGENT_REGISTRY` in `src/lib/agents/registry.ts` and implement its PostgreSQL-backed draft synthesizer in `generateAgentDraft()` in `src/lib/agents/runner.ts`.
- **Add a funnel event**: add the event name to `EVENT_NAMES` in `src/lib/events/shared.ts`, update `CONVERSION_SQL` / `ConversionCounts` in `src/lib/events/store.ts` (never altering `FunnelCounts`), and emit via `track(...)` in `src/components/welcome/early/track.tsx`.
- **Add a dependency**: update `package.json` (or `planner/requirements.txt` + `planner/requirements.lock`), update `README.md`, and run `npm run notices` so `THIRD_PARTY_NOTICES.md` and `docs/guide/code-use.md` stay current.
