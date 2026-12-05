# Shipwright

> **Handover & Ops:** [HANDOVER.md](./HANDOVER.md) · **Live App:** [emotionalbaggage-production.up.railway.app](https://emotionalbaggage-production.up.railway.app) · **In-App Wiki:** [/docs](https://emotionalbaggage-production.up.railway.app/docs) (`docs/guide/`)

**Shipwright** (`Planet9V/EmotionalBaggage`) is a full-stack Concept-to-Realization hardware workbench and SaaS platform that takes any physical product concept from initial brief through CAD, wiring, prototyping, unit economics, marketing, and live sales channels inside one connected data model.

---

## 1. Seven-Stage Hardware Workbench

Every concept runs through the same seven ordered stages defined in [`src/lib/menu.ts`](./src/lib/menu.ts), stored uniformly in PostgreSQL (`items` with `section = "<stage>/<section>"` and `jsonb` `data`):

1. **Concept**: brief, AI challenge, concept story, decision tree (`concept/decisions`), names and taglines, open questions.
2. **Research**: Perplexity-backed research with citations, claims to verify, evidence tracking.
3. **Design**: requirements, Paired Duo 3D Hardware Studio (three.js / `@react-three/fiber` + `manifold-3d` CSG + STL/3MF export), schematic & electrical rule checks (`src/lib/design.ts`), physical layout, bill of materials (`design/bom`).
4. **Prototype**: distributor sourcing, 3D printing (OrcaSlicer + OctoPrint/Moonraker status), wiring & soldering build sheet, Virtual Assembly Studio, acceptance tests.
5. **Production**: landed unit economics across quantity breaks, batch planning, part price breaks, compliance dossiers.
6. **Marketing**: personas, competitors, positioning, pricing, brand & imagery, landing pages, ads, launch announcements, campaigns, and trackable short links (`/l/[code]`).
7. **Sales**: Amazon listing & sync, sales monitor, X & Instagram channels, customer inbox/replies, and review mining.

Cross-cutting workbench views:
- **Order of Operations (`/process`, `/plan`)**: NetworkX-powered dependency graph (`planner/`), parallel build waves, and critical path rendered with `@xyflow/react`.
- **Printable Report (`/report`)** & **Traceability (`/traceability`)**: full audit log (`events`) and bidirectional Requirement ↔ BOM ↔ Test traceability.
- **Integrations (`/integrations`)**: live connectivity status for AI models, Perplexity, printers, slicer, SMTP, Stripe, and sales channels.

---

## 2. Flagship Worked Example: Baggage Claims Pro Duo

The live workspace is seeded with **Baggage Claims Pro Duo** (`src/lib/story/proDuoContent.ts`), a synchronized two-unit travel comedy hardware pair built on **Envelope v2**:

- **Unit A — Carry-On Pro (`96 × 50 × 30 mm`)**: ESP32-S3 (`Seeed XIAO ESP32S3`), Interlink FSR 408 handle grip sensor, LSM6DS3 6-axis IMU, MAX98357A 3.2 W Class-D amp, 40 mm 3 W speaker, and cabin-legal 3.7 V 1000 mAh Li-Po cell (3.7 Wh).
- **Unit B — Baggage Tag Sidekick (`62 × 92 × 12.8 mm`)**: Nordic nRF52840 (`XIAO nRF52840 Sense`), BLE 5.0 call-and-response pairing, WT588F02B-8S voice synthesizer, 20 mm 0.5 W speaker, and IATA-compliant parallel 2×CR2032 battery bay (`0.14 g` Li-metal behind a captive UL 4200A M2 screw door).
- **Paired Duo 3D Hardware Studio & Virtual Assembly Studio**: 7 CSG CAD views, 0-ERC wiring verification across 14 BOM parts, multi-material 4-toolhead **Snapmaker U1** PETG/TPU `.3mf` enclosures, and narrated step-by-step assembly.

---

## 3. Dual-Fleet Agent Studio (`/agents`)

Shipwright's **Dual-Fleet Agent Studio** (`src/app/agents/page.tsx`, `src/lib/agents/registry.ts`) coordinates eight HITL approval-gated agents metered against monthly AI credit allowances:

- **Fleet B — Internal Engineering & Manufacturing (4 agents)**:
  - `concept_envelope_architect` (10 credits) — Requirement-to-Part coverage, ERC health, Envelope v2 sync readiness
  - `parts_supply_scout` (8 credits) — Distributor SKU price breaks, single-source risks, bundle MSRP margin
  - `dfm_assembly_coach` (10 credits) — Snapmaker U1 `.3mf` bed checks, wall clearances, Virtual Assembly verification
  - `compliance_launch_agent` (8 credits) — FCC/FAA/UL 4200A/RoHS dossiers vs. proof-backed listing copy
- **Fleet A — Customer Acquisition & Revenue (4 agents)**:
  - `showcase_video_clip_agent` (6 credits) — Shorts/Reels/X storyboards from Virtual Assembly cues
  - `programmatic_seo_agent` (6 credits) — Structured `/builds/[slug]` teardowns and metadata
  - `lifecycle_email_concierge` (5 credits) — Activation, Day-1 BOM, Day-7 slice, and dunning emails via SMTP
  - `funnel_revenue_analyst` (5 credits) — Welcome conversion, seats, active subscriptions, and CRO experiments

Monthly credit allowances are tracked per UTC month (`YYYY-MM` in `src/lib/billing/subscriptions.ts`): **500 AI credits/month** on Maker and **2,000 AI credits/month** on Studio, plus instant `$10 (+500 AI Credits)` top-ups.

---

## 4. Stripe Billing & Subscriptions

- **Official SDK & Bounded Retries (`src/lib/billing/stripeClient.ts`)**: Powered by `stripe@^23.2.0` (`createStripeSdkClient` and `Stripe.webhooks.signature.verifyHeader`) alongside bounded 3-attempt `stripeApiRequest` helpers with `stderr` error logging.
- **Plans (`src/lib/admin/planSchema.ts`)**:
  - **Maker**: `$20/mo` or `$192/yr` (5 concepts, 1 seat, 500 AI credits/mo, 1,000 MB storage, 50 print jobs/mo)
  - **Studio**: `$40/mo` or `$384/yr` (25 concepts, 5 seats, 2,000 AI credits/mo, 10,000 MB storage, 250 print jobs/mo)
- **One-Time AI Credit Top-Ups**: `POST /api/billing/topup` starts a `$10` Stripe Checkout Session (`mode: "payment"`) granting `+500` bonus AI credits for the current billing month.
- **1-Click Catalog Sync**: `src/lib/billing/stripeSync.ts` (`POST /api/admin/plans/sync-stripe`) idempotently creates/matches Stripe Products and Monthly/Annual Prices and saves `price_...` IDs back to `plans.catalogue`.
- **Idempotent Webhooks**: `POST /api/billing/stripe/webhook` verifies `Stripe-Signature`, deduplicates via `claimStripeWebhookEvent` in PostgreSQL, updates `billing_subscriptions` and credit ledgers, and triggers lifecycle emails (`src/lib/billing/lifecycleEmail.ts`).
- **Self-Service Portal & Account Card**: `POST /api/billing/portal` launches the Stripe Customer Portal; `/account` (`src/app/account/BillingCard.tsx`) displays live plan status, remaining AI credits, top-up purchase, and portal access.

---

## 5. First-Party Conversion Funnel & Public Pages

- **First-Party Funnel (`/api/events`)**: Validates events against `EVENT_NAMES` (`src/lib/events/shared.ts`), strips query strings and email-like values, keeps only the referrer host, enforces a 4 KB body cap and per-IP rate limits, drops crawlers and visitors sending `DNT: 1` or `Sec-GPC: 1`, and writes to `site_events` in PostgreSQL—with **zero third-party trackers or cookies**.
- **Admin Funnel Dashboard (`src/components/admin/FunnelTab.tsx`)**: Displays daily and per-source funnel progression (`visits` → `reachedPricing` → `startedForm` → `sentForm` → `claimedPlace`) alongside the **Checkout & teardown conversion** panel (`teardownViews`, `billingToggles`, `checkoutStarts`, `checkoutCompletes`, `checkoutCancels`, completion rate).
- **Public Teardown & Legal Policies**:
  - Hardware teardown: [`/builds/baggage-claims-pro-duo`](https://emotionalbaggage-production.up.railway.app/builds/baggage-claims-pro-duo) (`src/app/builds/[slug]/page.tsx`)
  - Terms of Service: [`/legal/terms`](https://emotionalbaggage-production.up.railway.app/legal/terms)
  - Privacy Policy: [`/legal/privacy`](https://emotionalbaggage-production.up.railway.app/legal/privacy)
  - Refund & Cancellation Policy: [`/legal/refunds`](https://emotionalbaggage-production.up.railway.app/legal/refunds)

---

## 6. Local Docker & Dev Quickstart

### Docker Compose (Recommended)

```bash
cp .env.example .env      # optional: defaults work out of the box
DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build --wait
```

Open [http://localhost:3000](http://localhost:3000). PostgreSQL (`pgvector/pgvector:0.8.7-pg19-trixie`), `planner` (Python/NetworkX), and `web` (Next.js 16 standalone) start together; migrations and the seeded showcase initialize automatically. Add `--profile slicer` to also run the optional OrcaSlicer service.

### Local Node + Python Dev (Without Docker)

Start PostgreSQL with `pgvector`, then run the planner and Next.js dev server:

```bash
pip install -r planner/requirements.txt && (cd planner && uvicorn main:app --port 8000) &
DATABASE_URL=postgresql://user:pass@localhost:5432/c2r PLANNER_URL=http://localhost:8000 npm run dev
```

---

## 7. Testing & Verification

- **Pure Unit Suite (no database required)**:
  ```bash
  AUTH2=0 VITEST_UNIT_ONLY=1 npx vitest run tests/docs.test.ts tests/ux/railway-images.test.ts tests/ux/next-step.test.ts tests/welcome tests/legal tests/auth/proxy.test.ts src/lib/billing src/lib/events
  ```
- **Full Vitest Suite (requires throwaway PostgreSQL + `planner/` setup)**:
  ```bash
  createdb c2r_test
  DATABASE_URL=postgresql://localhost/c2r_test npm test
  ```
- **Static & Build Checks**: `npm run typecheck`, `npm run lint`, `npm run build`
- **Playwright Browser E2E**: `npm run test:e2e` (specs in `tests/e2e/`)

---

## 8. Railway Production Status

- **Live URL**: [https://emotionalbaggage-production.up.railway.app](https://emotionalbaggage-production.up.railway.app)
- **Active Services**: `web` (public domain, `/api/health`), `planner` (`planner.railway.internal:8000`), and `pgvector` (private network + persistent volume). The optional `slicer` service is not deployed to Railway yet (`docs/guide/railway.md`).
- **Integrations**: SMTP (`eigenia.nl`, `jim@eigenia.nl`) is active; Stripe is synced and end-to-end verified in **Test/Sandbox** mode (`mode: "test"`). See [HANDOVER.md](./HANDOVER.md) for service IDs, operational runbooks, test guardrails, and the Stripe Test → Live cutover checklist.
