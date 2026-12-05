# Zero-to-Hero Learning Path

Welcome to **Shipwright** (repository: `EmotionalBaggage`). This guide takes you from zero context—even if your primary background is Python and FastAPI—to shipping production-ready TypeScript, Next.js, PostgreSQL, and hardware-workbench changes with confidence.

---

## Part I: Web Stack Mastery (Python / FastAPI Side-by-Side)

Shipwright is a polyglot monorepo: a **Next.js 16 + React 19 + TypeScript** web application (`src/`) paired with a **Python + FastAPI + NetworkX** geometry and scheduling microservice (`planner/main.py`).

### 1. TypeScript vs. Python Type Hints + Pydantic

In Python (`planner/main.py:38-61`), you validate runtime JSON using Pydantic `BaseModel` classes and annotate functions with static type hints. In Shipwright's TypeScript layer, **Zod 4** schemas (`src/lib/domain/schemas.ts:19-120`, `src/lib/admin/planSchema.ts:29-62`) serve as the single runtime validator *and* static type generator via `z.infer<typeof Schema>`.

| Concept | Python / FastAPI (`planner/main.py`) | Shipwright TypeScript (`src/`) |
| :--- | :--- | :--- |
| **Runtime validation** | `class Node(BaseModel)` (`planner/main.py:38`) | `z.object({...}).strict()` (`src/lib/admin/planSchema.ts:29-47`) |
| **Static type extraction** | `Node` class itself | `export type PlanTier = z.infer<typeof planTier>` (`src/lib/admin/planSchema.ts:48`) |
| **Route validation error** | `_validation_failed` returns HTTP `422` (`planner/main.py:30-35`) | `route()` catches `ZodError` and returns HTTP `400` (`src/lib/api/route.ts:153-159`) |
| **Custom HTTP exceptions** | `raise HTTPException(status_code=503, ...)` (`planner/main.py:167,189`) | `throw new HttpError(402, "...")` (`src/lib/api/route.ts:9-19`) |

### 2. Next.js 16 App Router & `src/proxy.ts`

Next.js 16 replaces the older `middleware.ts` file convention with **`src/proxy.ts`** (`src/proxy.ts:4-15`). Think of `src/proxy.ts` as an outer ASGI edge filter running on the Node.js runtime:

- **Pages vs. API routes:** `config.matcher` (`src/proxy.ts:84-90`) intercepts page navigations while explicitly skipping `/api/`, `/_next/static`, `/_next/image`, and `/favicon.ico`. Skipping `/api/` is intentional so Next.js does not buffer multi-megabyte CAD/STL uploads before `route()` enforces `maxBodyBytes` (`src/lib/api/route.ts:50-126`).
- **Optimistic page gating:** In legacy single-user mode (`AUTH2=0`), `pageGate()` (`src/app/sign-in/shared.ts:74-80`) checks only whether `c2r_session` exists or `isPublicPath(pathname)` returns `true`. Under Better Auth (`AUTH2=1`), `newSignInPageGate()` (`src/proxy.ts:47-66`) validates the session and enforces two-factor setup before rendering protected pages.
- **Real authorization lives in `route()`:** Never rely on `src/proxy.ts` alone for security. Every API endpoint wraps its handler with `route(...)` or `route.open(...)` (`src/lib/api/route.ts`) so unauthenticated calls return `401` and cross-origin mutations return `403`.

### 3. React 19 Server Components vs. `"use client"`

In the App Router (`src/app/`), files are **React Server Components (RSC)** by default—they run only on the server, can read PostgreSQL or `fs` directly, and ship zero component JavaScript to the browser:

- **Server Component examples:** `src/app/welcome/page.tsx:83-88` queries plan levels, stripe readiness, and showcase data on the server (`await connection()` opts into request-time rendering); `src/app/docs/[slug]/page.tsx:13-38` reads static Markdown guides at build time via `readDoc(doc.slug)`.
- **Client Component examples:** Any file starting with `"use client"` (such as `src/components/Shell.tsx:1`, `src/components/agents/AgentStudioView.tsx:1`, or `src/components/admin/PricingTab.tsx:1`) hydrates in the browser to use `useState`, `useEffect`, TanStack Query (`src/lib/queries.ts:1`), and interactive Three.js / React Flow canvases.
- **Server/Client boundary rule:** Never import `pg`, `node:fs`, or `node:crypto` inside a `"use client"` file. Browser-safe schemas and types live in dedicated `shared.ts` or `*Schema.ts` modules (e.g., `src/lib/events/shared.ts:1-7`, `src/lib/admin/planSchema.ts:1-12`).

### 4. Tailwind CSS v4 & Eigenia Tokens

Shipwright uses **Tailwind CSS v4** (`package.json:109`) with zero `tailwind.config` file; all design tokens live in `src/app/globals.css`.

- **Semantic ink vs. fill tokens:** `text-primary`, `text-secondary`, and `text-muted` map to Eigenia ink colors, while `bg-canvas`, `bg-surface`, `bg-subtle`, `border-hairline`, and `text-dutchOrange` (`#d45512` family) style surfaces consistently across light and dark modes (`docs/guide/developer.md:133-137`).
- **Component kit:** Always compose from `src/components/ui/` (`Button`, `Card`, `Panel`, `Field`, `Input`, `StatusBadge`, `Table`) rather than writing raw `<style>` rules or inventing arbitrary CSS classes.

### 5. `pg` Connection Pools vs. Python SQL Drivers

Instead of an ORM like SQLAlchemy, Shipwright uses raw parameterized SQL via `pg` (`src/lib/db.ts:4,29-48`):

- **`pool()` (`DATABASE_APP_URL`):** Used by `q()` and `tx()` (`src/lib/db.ts:325-335`) for normal API requests. Connects as the unprivileged `c2r_app` role (`src/lib/auth2/dbRoles.ts:29-44`).
- **`ownerPool()` (`DATABASE_URL`):** Used for schema migrations (`node-pg-migrate` in `src/lib/db.ts:53-67`), `pgvector` index creation (`ownerTx()` in `src/lib/db.ts:342-345`), seeding, and Better Auth tables (`WITHHELD` list in `src/lib/auth2/dbRoles.ts:44`).
- **Transactions & advisory locks:** Multi-statement mutations run inside `tx(async (c) => { ... })` (`src/lib/db.ts:347-360`), and concurrent counters—such as monthly AI credit debits (`src/lib/billing/subscriptions.ts:296-297`) or Founding-50 seat claims (`src/lib/accessRequests/places.ts:30`)—serialize cleanly with `pg_advisory_xact_lock`.

---

## Part II: Shipwright Domain & Subsystems

### 1. The 7-Stage Product Realization Model (`src/lib/menu.ts`)

Every product concept moves through 7 ordered stages defined in `STAGES` (`src/lib/menu.ts:81-570`):

1. **Concept (`concept`):** `story` (`/story`), `files` (`/files`), `brief`, `press`, `faq`, `challenge` (AI reviewer), `names`, `decisions` (decision tree), `questions`.
2. **Research (`research`):** `ask` (Perplexity citations), `claims` (claims to verify).
3. **Design (`design`):** `requirements`, `studio` (Hardware Studio), `model` (3D STL/GLB), `schematic` (backed by `design/wiring`), `layout` (backed by `design/bom`), `enclosure`, `bom`.
4. **Prototype (`prototype`):** `sourcing` (backed by `design/bom`), `printing` (3D print jobs), `wiring` (backed by `design/wiring`), `assembly`, `tests`, `builds` (works-like, looks-like, EVT/DVT/PVT).
5. **Production (`production`):** `economics`, `batches`, `suppliers`, `pricing` (`Part prices`, backed by `design/bom`), `methods`, `compliance`.
6. **Marketing (`marketing`):** `personas`, `competitors`, `positioning`, `pricing`, `names` (backed by `concept/names`), `brand`, `imagery`, `landing`, `ads`, `campaigns`, `launch`, `results`, `links`, `social`, `announce`, `posting`, `inbox`, `replies`.
7. **Sales (`sales`):** `listing` (Amazon), `monitor` (Seller Central), `reviews`, `channels`.

All stage rows live in the `items` table (`migrations/0001_baseline.sql:14-26`) and write history simultaneously to `events` and the append-only `audit_log` via `logEventIn()` (`src/lib/db.ts:396-399`).

### 2. Flagship Showcase: Baggage Claims Pro Duo

The built-in seeded showcase (`src/lib/story/proDuoContent.ts:1-150`, `src/lib/story/seedProDuoShowcase.ts`) models a synchronized **two-unit travel comedy hardware pair**:

- **Unit A — Carry-On Pro (`96 × 50 × 30 mm`):** Seeed XIAO ESP32S3, Interlink FSR 408 handle grip sensor, LSM6DS3 6-axis IMU, MAX98357A 3.2 W Class-D amp, 40 mm 3 W speaker, and cabin-legal 3.7 V 1000 mAh Li-Po (`3.7 Wh`).
- **Unit B — Baggage Tag Sidekick (`62 × 92 × 12.8 mm`):** XIAO nRF52840 Sense (onboard IMU + BLE 5.0), WT588F02B-8S UART voice synthesizer, 20 mm speaker, and IATA-compliant parallel `2×CR2032` battery bay (`0.14 g` Li-metal behind a captive UL 4200A M2 screw).
- **BLE Proximity Engine & Public Teardown:** `src/lib/hardware-studio/duoProximity.ts:3-96` models the 4-state hysteresis loop (`OUT_OF_RANGE`, `HYSTERESIS_HOLD`, `TRIGGERED`, `COOLDOWN`), while `/builds/baggage-claims-pro-duo` (`src/app/builds/[slug]/page.tsx:20-88`) renders the public teardown with real BOM receipts and unit economics.

### 3. Dual-Fleet Agents (`src/lib/agents/`)

Located at `/agents` (`src/app/agents/page.tsx`, `src/components/agents/AgentStudioView.tsx`), Shipwright organizes 8 specialized agents into two fleets (`src/lib/agents/registry.ts:29-102`):

- **Fleet B (`internal` — Hardware Engineering & Manufacturing):** `concept_envelope_architect` (10 credits), `parts_supply_scout` (8 credits), `dfm_assembly_coach` (10 credits), `compliance_launch_agent` (8 credits).
- **Fleet A (`growth` — Growth & Revenue, HITL-gated):** `showcase_video_clip_agent` (6 credits), `programmatic_seo_agent` (6 credits), `lifecycle_email_concierge` (5 credits), `funnel_revenue_analyst` (5 credits).

Every run atomically debits credits via `consumeCredits()` (`src/lib/billing/subscriptions.ts:286-339`) and stages a `status = 'draft'` row in `agent_runs` (`migrations/0047_billing_and_agents.sql:39-51`). Humans must approve or execute drafts via `PATCH /api/agents/runs/[id]` (`src/app/api/agents/runs/[id]/route.ts:18-24`).

### 4. Hardware Studio & Python NetworkX Planner

- **Hardware Studio Proxy & Envelope v2:** Browser calls hit `/api/integrations/twinscan/proxy/[...path]` (`src/app/api/integrations/twinscan/proxy/[...path]/route.ts:24-73`), which allowlists paths and injects a server-signed HS256 JWT scoped to the user's active workspace (`src/lib/twinscan/workspace.ts:17-31`). Pressing Materialize invokes `src/lib/twinscan/materialize.ts` to sync `hardware.envelope/v2` BOM, wiring, and CAD meshes atomically into `items` and `files`.
- **NetworkX Planner (`planner/main.py`):** Computes topological build waves and critical path (`POST /plan`, blocking cycles via Tarjan SCC in `_blocked()` at `planner/main.py:69-84`), 3D grid Steiner-tree wire routing (`POST /route` -> `planner/routing.py`), downstream impact analysis (`POST /impact` -> `planner/impact.py`), WireViz harnesses (`POST /harness`), and parametric `YAPP_Box` OpenSCAD enclosures (`POST /enclosure/yapp` -> `planner/enclosure.py`).

### 5. Stripe Billing, First-Party Funnel & Legal Routes

- **Stripe Billing (`src/lib/billing/`):** Supports **Maker (`$20/mo | $192/yr`)** and **Studio (`$40/mo | $384/yr`)** tiers (`src/lib/admin/planSchema.ts:72-93`), `$10 (+500 Credits)` one-time packs (`/api/billing/topup`), Customer Portal (`/api/billing/portal`), 1-click **Sync Plans to Stripe** (`src/lib/billing/stripeSync.ts:45-161`), and idempotent webhook processing (`src/app/api/billing/stripe/webhook/route.ts:29-107`). See the dedicated *Stripe Billing & Subscriptions* guide (`docs/guide/billing-stripe.md`) for full operational details.
- **First-Party Funnel (`src/lib/events/`):** Public pages track 16 typed funnel events (`EVENT_NAMES` in `src/lib/events/shared.ts:10-27`) via `POST /api/events` (`src/app/api/events/route.ts:16-32`). Browsers sending `DNT: 1` or `Sec-GPC: 1`, known crawlers, and rate-limited IPs (`> 240` events / 10 min) return HTTP `204` without writing rows (`src/lib/events/store.ts:20-45`). Emails are scrubbed, referrers are reduced to hostnames, and retention defaults to 180 days.
- **Typed Legal Routes (`src/lib/legal/policies.ts`):** `/legal/terms`, `/legal/privacy`, and `/legal/refunds` render from a single strongly typed `LEGAL_POLICIES` registry (`src/lib/legal/policies.ts:69-236`) wrapped in `LegalPageShell` (`src/components/legal/LegalPageShell.tsx:26`), with automated tests enforcing zero forbidden marketing/open-source copy (`FORBIDDEN_LEGAL_WORDS` at `src/lib/legal/policies.ts:49-62`).

---

## Part III: Local Setup, Testing & Conventions

### 1. Running Locally: Docker Compose vs. Direct Node + Python

- **Docker Compose (recommended full stack):**
  ```bash
  cp .env.example .env   # optional; defaults work out of the box
  docker compose up -d --build --wait
  ```
  This boots `db` (`pgvector/pgvector:0.8.7-pg19-trixie`), `planner` (FastAPI + NetworkX + OpenSCAD), and `web` on `http://127.0.0.1:3000` (`docker-compose.yml:7-120`). Optional profiles add `--profile slicer` (OrcaSlicer) and `--profile voice` (Kokoro TTS).
- **Direct local development:**
  ```bash
  npm ci
  createdb c2r
  DATABASE_URL=postgresql://localhost/c2r npm run dev
  # Optional planner in another terminal:
  cd planner && pip install -r requirements-dev.txt && uvicorn main:app --port 8811
  ```

### 2. Running Tests (Vitest & Playwright E2E)

`vitest.config.mts:4-18` switches behavior based on `VITEST_UNIT_ONLY=1` or whether all CLI targets live under `src/`:

- **Fast pure unit tests (no DB or planner needed):**
  ```bash
  AUTH2=0 VITEST_UNIT_ONLY=1 npx vitest run tests/docs.test.ts tests/legal src/lib/billing src/lib/events
  ```
- **Full integration + API suite (real throwaway Postgres + planner):**
  ```bash
  createdb c2r_test
  DATABASE_URL=postgresql://localhost/c2r_test npm test
  ```
- **Static verification:**
  ```bash
  npm run typecheck && npm run lint && npm run build
  ```
- **Playwright E2E (`playwright.config.ts:14-48`):**
  ```bash
  npm run build
  E2E_DATABASE_URL=postgresql://c2r:c2r@localhost:5432/c2r_e2e npm run test:e2e
  ```
  (`tests/e2e/server.mjs` resets the `e2e` database, starts the planner, serves `.next/standalone` on port `3210`, and tests light/dark themes, accessibility, and navigation).

### 3. Code Conventions Checklist

- Wrap every API handler in `route()` or `route.open()` (`src/lib/api/route.ts`), validate inputs with Zod `.strict()`, and use `tx()` for multi-row writes.
- Never fetch user-supplied URLs with raw `fetch()`—always use `safeFetch()` (`src/lib/net/outbound.ts`) to block metadata IPs and DNS rebinding.
- Add Google-style JSDoc docstrings (`Args:` / `@param`, `Returns:` / `@returns`) to exported functions and classes.
- Style exclusively with Tailwind CSS utilities and `src/components/ui/*` primitives; zero raw CSS or `main.py` edits in the Node app.

---

## Appendix A: 45-Term Shipwright Glossary

1. **Access Request (`access_requests`):** A public `/welcome` submission claiming one of the Founding-50 early-access seats or joining the waiting list (`src/lib/accessRequests/places.ts:45-60`).
2. **Active Concept (`c2r.project`):** The currently selected product project ID persisted in `localStorage` by `Shell.tsx` (`src/components/Shell.tsx:21`) or overridden via `?concept=<id>`.
3. **Advisory Lock (`pg_advisory_xact_lock`):** PostgreSQL transaction-scoped lock used to serialize credit debits (`src/lib/billing/subscriptions.ts:297`) and early-access seat allocation (`src/lib/accessRequests/places.ts:30`).
4. **AI Credit Ledger (`ai_credit_ledger`):** Append-only monthly credit ledger keyed by `(scope_key, period_ym)` tracking plan usage (negative `delta`) and top-up grants (positive `delta`) (`migrations/0047_billing_and_agents.sql:26-37`).
5. **AI Credit Top-Up:** A one-time `$10` Stripe Checkout payment (`mode=payment`) granting `+500` bonus AI credits (`src/app/api/billing/topup/route.ts:6-41`).
6. **App Pool (`pool()`):** The PostgreSQL connection pool bound to `DATABASE_APP_URL` (`c2r_app`), restricted to `APP_TABLES` and `APPEND_ONLY` (`src/lib/db.ts:38-41`, `src/lib/auth2/dbRoles.ts:29-35`).
7. **Audit Log (`audit_log`):** Append-only install-wide log protected by database triggers (`migrations/0026_audit_append_only.sql`) recording all concept, admin, and billing changes (`src/lib/db.ts:366-399`).
8. **Auth2 (`AUTH2`):** Shipwright's multi-user Better Auth subsystem (`src/lib/auth2/`), toggled via the `AUTH2` env override or `auth2.enabled` setting (`src/lib/auth2/config.ts:10-58`).
9. **Baggage Claims Pro Duo:** Shipwright's flagship two-unit seeded hardware product pairing Unit A (Carry-On Pro) and Unit B (Baggage Tag Sidekick) (`src/lib/story/proDuoContent.ts:1-55`).
10. **Binary Quantization (`bq`):** A PostgreSQL stored generated `bit varying` column compressing 4,096-dimensional vectors into 512 bytes for millisecond Hamming-distance pre-filtering (`src/lib/db.ts:108`, `src/lib/ai/embeddings.ts:35-49`).
11. **Build Gate (`assertBuildMayPass`):** Server-side invariant preventing a `prototype/builds` row from entering `passed` if linked tests fail or exit criteria are unmet (`src/app/api/items/[id]/route.ts:61-76`).
12. **Catalogue (`docs/wiki/catalogue.json`):** Hierarchical `/wiki-architect` JSON tree driving the Wiki Architecture Map on `/docs` (`src/lib/docs.ts`).
13. **Challenge Reviewer:** Stage 1 (`concept/challenge`) AI critic that interrogates a concept's assumptions and returns structured counter-arguments (`/api/challenge`).
14. **Claim (`research/claims`):** An external factual assertion extracted from the concept that must be linked to verified Perplexity or source evidence before approval (`src/app/api/items/[id]/route.ts:36`).
15. **Closed Status (`CLOSED`):** Set of terminal item statuses (`done`, `decided`, `verified`, `pass`, `live`, `tested`, etc.) that zero out remaining minutes in `planGraph()` (`src/lib/menu.ts:583-600`, `src/lib/plan.ts:69`).
16. **Concept (`projects`):** Top-level product workspace container owning stage `items`, `files`, `events`, `research`, and `agent_runs` (`migrations/0001_baseline.sql:6-11`).
17. **Critical Path (`critical_path`):** Longest-duration chain of unblocked nodes returned by `POST /plan` in `planner/main.py:125-135`.
18. **Customer Portal (`/api/billing/portal`):** Hosted Stripe session allowing subscribers to update payment cards or cancel subscriptions (`src/app/api/billing/portal/route.ts:11-26`).
19. **Decision Tree (`concept/decisions`):** Keyed decision milestones (`chosen`, `dependsOn`, `unlocks`) that gate downstream stage sections in `planGraph()` (`src/lib/plan.ts:6,64-66`).
20. **Dual-Fleet Agents:** Shipwright's 8-agent orchestration system split into Fleet B (4 internal DIY hardware engineering agents) and Fleet A (4 HITL growth agents) (`src/lib/agents/registry.ts:1-102`).
21. **Duo Proximity Engine (`duoProximity.ts`):** Hysteresis state machine (`-68 dBm` trigger, `-82 dBm` re-arm, `30 s` cooldown) governing Unit A + Unit B BLE 5.0 banter (`src/lib/hardware-studio/duoProximity.ts:4-120`).
22. **Eigenia Tokens:** Shipwright's Tailwind v4 color and spacing token system (`--bg-surface`, `--bg-subtle`, `--text-primary`, `--link`) defined in `src/app/globals.css`.
23. **Electrical Rule Check (`erc.ts`):** Pure TypeScript validator enforcing 18 electrical sanity rules (`outputs-together`, `voltage`, `no-ground`, `floating-input`, etc.) across parts and wires (`src/lib/parts/erc.ts:31-50`).
24. **Envelope v2 (`hardware.envelope/v2`):** Versioned JSON exchange payload uniting multi-unit BOMs, pins, wiring, ERC checks, CAD geometry, and unit economics between Shipwright and Hardware Studio (`src/lib/twinscan/client.ts:14,104-120`).
25. **First-Party Funnel (`site_events`):** Cookie-free server-side conversion analytics honoring `DNT` and `Sec-GPC` with zero third-party scripts (`src/lib/events/store.ts:1-116`).
26. **Founding-50 (`earlyAccess.limit`):** Default cap of 50 early-access seats managed via advisory-locked transactions before overflow enters the waiting list (`src/lib/accessRequests/places.ts:22-54`).
27. **Hardware Studio (`design/studio`):** Integrated Stage 3 environment combining 3D PBR assembly, parametric CAD, pin schematic, and AI co-pilot via the TwinScan proxy (`src/lib/menu.ts:200-204`, `src/lib/hardware-studio/api.ts:1-14`).
28. **HITL (`requiresApproval`):** Human-in-the-loop gate requiring explicit user approval on `agent_runs` before Fleet A/B drafts execute side effects such as sending emails (`src/lib/agents/registry.ts:25`, `src/app/api/agents/runs/[id]/route.ts:16-23`).
29. **HttpError (`HttpError`):** Typed API error class caught by `route()` to emit deterministic HTTP status codes and plain-language messages (`src/lib/api/route.ts:9-19`).
30. **Idempotent Webhook Claim (`claimStripeWebhookEvent`):** `INSERT ... ON CONFLICT (event_id) DO NOTHING` guard ensuring duplicate Stripe webhook deliveries never double-grant credits or overwrite state (`src/lib/billing/subscriptions.ts:223-236`).
31. **Items Table (`items`):** Polymorphic PostgreSQL table storing every stage's structured rows with `section` and `data jsonb` (`migrations/0001_baseline.sql:14-26`).
32. **Maker Plan:** Entry paid tier at `$20/mo | $192/yr` granting 1 seat, 5 concepts, 500 monthly AI credits, 1,000 MB storage, and 50 print jobs/month (`src/lib/admin/planSchema.ts:74-82`).
33. **Materialize (`materialize.ts`):** Transactional pipeline importing a Hardware Studio `hardware.envelope/v2` snapshot into Shipwright's `design/bom`, `design/wiring`, `design/enclosure`, and `files` (`src/lib/twinscan/materialize.ts:37-51`).
34. **Owner Pool (`ownerPool()`):** Privileged PostgreSQL connection pool using `DATABASE_URL` exclusively for migrations, `pgvector` DDL, seeding, and Better Auth tables (`src/lib/db.ts:44-48`).
35. **Plan Catalogue (`plans.catalogue`):** Single validated JSON setting defining public tiers, prices, limits, and synced Stripe `price_...` IDs (`src/lib/admin/planSchema.ts:50-62`, `src/lib/admin/plans.ts:15-26`).
36. **Platform Administrator:** Privileged role under `AUTH2=1` authorized to modify Stripe keys, SMTP credentials, voice settings, and the plan catalogue (`src/lib/admin/guard.ts:3-41`).
37. **Print Flow State Machine (`flow.ts`):** Server-enforced job lifecycle (`queued` -> `slicing` -> `sliced` -> `sent` -> `printing` -> `done`) guarding hardware printer commands (`src/lib/slicing/flow.ts:1-56`).
38. **Proxy Gate (`src/proxy.ts`):** Next.js 16 replacement for `middleware.ts` that redirects unauthenticated page visitors while excluding `/api/*` (`src/proxy.ts:15-90`).
39. **Route Wrapper (`route()` / `route.open()`):** Mandatory API handler wrapper enforcing authentication, CSRF `Origin` validation, `maxBodyBytes`, NUL-byte checks, and PG error translation (`src/lib/api/route.ts:86-175`).
40. **Safe Fetch (`safeFetch()`):** DNS-pinning HTTP client preventing SSRF to link-local/cloud-metadata IPs (`169.254.0.0/16`, `fd00:ec2::254`) while permitting local LAN printers and Ollama (`src/lib/net/outbound.ts:1-58`).
41. **Scope Key (`scopeKey`):** Billing and AI credit tenant identifier (`user:<username>` or `email:<addr>`) shared across `billing_subscriptions` and `ai_credit_ledger` (`src/app/api/billing/checkout/route.ts:40`, `src/lib/billing/subscriptions.ts:102-118`).
42. **Steiner Tree Routing (`planner/routing.py`):** 3D voxel-grid wire router in the Python planner that routes multi-pin nets around placed part obstacles (`planner/routing.py:1-20`).
43. **Store Key (`storeKey`):** Resolved backend `items.section` string (`section.store ?? "<stage>/<key>"`) allowing multiple UI screens to share one canonical dataset (`src/lib/menu.ts:572-574`).
44. **Studio Plan:** Team paid tier at `$40/mo | $384/yr` granting 5 seats, 25 concepts, 2,000 monthly AI credits, 10,000 MB storage, and 250 print jobs/month (`src/lib/admin/planSchema.ts:84-92`).
45. **YAPP_Box (`planner/enclosure.py`):** Vendored OpenSCAD parametric enclosure generator (`v3.3.8`) invoked headless by `POST /enclosure/yapp` to produce base/lid STLs (`planner/enclosure.py:1-31`).

---

## Appendix B: Annotated Key File Reference

| File | Responsibility |
| :--- | :--- |
| `src/lib/menu.ts` | Canonical 7-stage product map, section views, statuses, and `storeKey()` aliasing. |
| `src/lib/db.ts` | Dual Postgres pools (`pool()`, `ownerPool()`), migrations, `pgvector` setup, `q()`, `tx()`, and `audit()`. |
| `src/proxy.ts` | Next.js 16 edge page gate and `AUTH2` redirect logic. |
| `src/lib/api/route.ts` | `route()` / `route.open()` security wrapper, body caps, NUL rejection, and PG error mapping. |
| `src/lib/domain/schemas.ts` | Zod schemas and TypeScript types for BOM parts, geometry, wires, steps, and decisions. |
| `src/lib/twinscan/client.ts` | `hardware.envelope/v2` types, HS256 JWT minter, and TwinScan bridge HTTP client. |
| `src/lib/twinscan/materialize.ts` | Atomic sync from Hardware Studio `Envelope v2` into Shipwright `items` and `files`. |
| `src/lib/billing/stripeClient.ts` | Official `stripe` SDK client, HMAC webhook verifier, and bounded-retry Stripe helpers. |
| `src/lib/billing/stripeSync.ts` | 1-click idempotent synchronization of `plans.catalogue` to Stripe Products & Prices. |
| `src/lib/billing/subscriptions.ts` | Subscription persistence, `claimStripeWebhookEvent`, `consumeCredits`, and `assertConceptQuota`. |
| `src/lib/agents/registry.ts` | Definitions and credit costs for Fleet B (DIY Hardware) and Fleet A (Growth HITL) agents. |
| `src/lib/events/store.ts` | Cookie-free funnel ingestion, DNT/`Sec-GPC` filtering, retention cleanup, and reports. |
| `src/lib/legal/policies.ts` | Typed Terms of Service, Privacy Policy, and Refund Policy content. |
| `planner/main.py` | FastAPI + NetworkX planner (`/plan`, `/route`, `/impact`, `/harness`, `/enclosure/yapp`). |
