# Principal-Level Onboarding Guide

Shipwright (repo: **EmotionalBaggage**) is a full-stack Concept-to-Realization hardware workbench built on Next.js 16, React 19, TypeScript, PostgreSQL 19 (`pgvector`), Stripe, and a Python/FastAPI/NetworkX geometry & scheduling engine. If you only internalize one mental model before touching the codebase, internalize the triad below.

---

## 1. The Core Architectural Insight

Shipwright rejects per-domain SQL proliferation in favor of a **three-part invariant**:

1. **One Polymorphic `items` JSONB Store Driven by a Declarative Menu (`src/lib/menu.ts:81-574`):** Every stage row across all 7 stages—requirements, BOM parts, wires, decisions, print jobs, unit-economics lines, compliance items, and social drafts—lives in a single PostgreSQL table (`items` in `migrations/0001_baseline.sql:14-26`) partitioned by `section = "<stage>/<key>"` and validated at write time against per-store Zod schemas (`src/lib/domain/schemas.ts:19-120`). Several UI views alias the same backing store via `Section.store` (`src/lib/menu.ts:59-60,216,224,252,346`): `design/layout` and `prototype/sourcing` both read/write `design/bom`, while `design/schematic` and `prototype/wiring` share `design/wiring`.
2. **Bidirectional `hardware.envelope/v2` Dual-Unit Graph (`src/lib/twinscan/client.ts:14,104-120`):** Complex physical hardware cannot live purely as flat rows. Shipwright bridges concepts 1:1 (`src/lib/twinscan/link.ts:68-105`) to the Hardware Studio engine via the versioned `hardware.envelope/v2` JSON contract supporting multi-unit product families (e.g., Baggage Claims Pro Duo Unit A + Unit B). Materialization (`src/lib/twinscan/materialize.ts:37-51`) atomically projects the envelope's CAD meshes, BOM lines, wires, and ERC status back into Shipwright `items` and `files` inside a single Postgres transaction (`tx()`).
3. **Strict Proxy / Route / Two-Role DB Isolation (`src/proxy.ts:15-90`, `src/lib/api/route.ts:9-180`, `src/lib/db.ts:15-48`):** `src/proxy.ts` acts purely as an optimistic browser redirect gate (and explicitly excludes `/api/*` via `config.matcher` so Next.js never buffers large uploads). Every API handler *must* wrap itself in `route()` or `route.open()` (`src/lib/api/route.ts`), which enforces session verification, CSRF `Origin` checks, `maxBodyBytes` caps, NUL-byte rejection, and PostgreSQL error mapping before business logic runs. Beneath that, `pool()` connects as the unprivileged `c2r_app` role (`DATABASE_APP_URL`) while `ownerPool()` (`DATABASE_URL`) owns migrations, `pgvector` index DDL, and Better Auth secret tables (`src/lib/auth2/dbRoles.ts:29-44`).

### Mental Model in Python Pseudocode

If you come from Python/SQLAlchemy/FastAPI, Shipwright's core architecture maps directly to this pattern:

```python
# Equivalent Python mental model for Shipwright's core triad:
from typing import Literal, Any
from pydantic import BaseModel

# 1. Menu-keyed polymorphic store (src/lib/menu.ts + src/lib/domain/schemas.ts)
STORE_SCHEMAS: dict[str, type[BaseModel]] = {
    "design/bom": BomPartSchema,        # aliased by design/layout & prototype/sourcing
    "design/wiring": WireSchema,        # aliased by prototype/wiring
    "concept/decisions": DecisionSchema,
    "prototype/printing": PrintJobSchema,
}

# 2. Strict route() boundary + dual-pool execution (src/lib/api/route.ts + src/lib/db.ts)
async def api_route(req: Request, schema: type[BaseModel], allow_open: bool = False):
    guard_request_size_and_nul(req, max_bytes=4 * 1024 * 1024)
    session = None if allow_open else require_verified_session_and_origin(req)
    payload = schema.model_validate(await req.json())
    async with app_pool.transaction() as tx:  # c2r_app role; never ownerPool()
        return await handler(tx, session, payload)

# 3. Envelope v2 atomic materialization (src/lib/twinscan/materialize.ts)
async def materialize_envelope(tx, project_id: str, envelope: HardwareEnvelopeV2):
    assert_non_empty_or_explicit_force(envelope)
    for unit in envelope.units:
        upsert_items(tx, project_id, "design/bom", unit.bom)
        upsert_items(tx, project_id, "design/wiring", unit.wiring)
        store_binary_bytes_in_pg(tx, project_id, unit.mechanics.stl_3mf)
    write_audit_and_event(tx, project_id, "twinscan.envelope.synced")
```

---

## 2. System Architecture

```mermaid
flowchart TD
  Browser["Browser (React 19 + TanStack Query + R3F 3D)"] -->|"Page navigation"| Proxy["Next.js 16 Proxy (src/proxy.ts)"]
  Browser -->|"JSON & uploads (/api/*)"| RouteGuard["API Guard route() (src/lib/api/route.ts)"]
  Proxy -->|"Optimistic cookie / Auth2 gate"| AppPages["RSC & Client Views (src/app/*)"]
  RouteGuard -->|"Business queries (c2r_app role)"| AppPool["App Pool (src/lib/db.ts pool())"]
  RouteGuard -->|"Migrations, Auth2 & pgvector DDL"| OwnerPool["Owner Pool (src/lib/db.ts ownerPool())"]
  AppPool --> PG[("PostgreSQL 19 + pgvector 0.8.7")]
  OwnerPool --> PG
  RouteGuard -->|"POST /plan, /route, /enclosure/yapp"| Planner["Python FastAPI + NetworkX + OpenSCAD (planner/main.py)"]
  RouteGuard -->|"HS256 JWT + Envelope v2 proxy"| Studio["Hardware Studio / TwinScan Engine"]
  RouteGuard -->|"SDK + 3x bounded retry"| Stripe["Stripe Checkout, Billing Portal & Webhooks"]
  RouteGuard -->|"safeFetch() SSRF-guarded"| External["AI Models, Perplexity, Printers & SMTP"]
```

---

## 3. Domain Entity-Relationship Diagram

```mermaid
erDiagram
  PROJECTS ||--o{ ITEMS : "owns stage rows"
  PROJECTS ||--o{ FILES : "stores bytea blobs"
  PROJECTS ||--o{ EVENTS : "logs activity"
  PROJECTS ||--o{ RESEARCH : "stores citations"
  PROJECTS ||--o{ AGENT_RUNS : "stages HITL drafts"
  ITEMS ||--o{ EMBEDDINGS : "vectors + binary bq"
  RESEARCH ||--o{ EMBEDDINGS : "vectors + binary bq"
  ITEMS ||--o{ SOURCE_CHUNKS : "parsed passages"
  SOURCE_CHUNKS ||--o{ EMBEDDINGS : "passage vectors"
  BILLING_SUBSCRIPTIONS ||--o{ AI_CREDIT_LEDGER : "scope_key + period_ym"
  STRIPE_WEBHOOK_EVENTS {
    text event_id PK
    text event_type
    jsonb payload
    timestamptz processed_at
  }
  PROJECTS {
    text id PK
    text name
    text one_liner
    timestamptz created_at
  }
  ITEMS {
    bigint id PK
    text project_id FK
    text section
    text title
    jsonb data
    text status
    int sort
  }
  FILES {
    bigint id PK
    text project_id FK
    text name
    text kind
    int size
    bytea bytes
  }
  BILLING_SUBSCRIPTIONS {
    bigserial id PK
    text scope_key UK
    text stripe_customer_id
    text stripe_subscription_id UK
    text plan_key
    text status
  }
  AI_CREDIT_LEDGER {
    bigserial id PK
    text scope_key
    text period_ym
    int delta
    text agent_key
  }
  AGENT_RUNS {
    bigserial id PK
    text project_id FK
    text fleet
    text agent_key
    text status
    int credits_used
  }
```

---

## 4. Key Architectural Tradeoffs

| Decision | Chosen Approach | Alternative Rejected | Why & Where Enforced |
| :--- | :--- | :--- | :--- |
| **Binary artifact storage** | PostgreSQL `files.bytes` (`bytea`, 25 MB upload check in DB, 100 MB print/3MF cap in slicing) | S3 / MinIO external object store | Zero external bucket credentials needed for Docker Compose or Railway single-DB setups; transactional atomicity with `items` and `audit_log` during concept duplication or deletion (`migrations/0001_baseline.sql:29-41`, `src/lib/slicing/flow.ts:16,58-60`). Tradeoff: keep blobs bounded (< 100 MB) and avoid streaming huge video/CAD archives without size guards. |
| **Public funnel analytics** | First-party `POST /api/events` into `site_events` with per-tab `sessionStorage` visit ID, DNT / `Sec-GPC` opt-out, crawler regex, and email stripping | Google Analytics, PostHog, or Segment JS tags | Zero third-party scripts, zero cookie banners, and zero PII/IP persistence (`src/lib/events/shared.ts:5-81`, `src/lib/events/store.ts:17-100`, `src/app/api/events/route.ts:16-32`). Hourly lazy retention cleanup (`cleanupEvents`) avoids needing a separate cron container. |
| **Stripe integration** | Official `stripe@^23.2.0` SDK (`createStripeSdkClient` + `Stripe.webhooks.signature.verifyHeader`) paired with bounded 3-attempt `stripeApiRequest` and `claimStripeWebhookEvent` | Ad-hoc unretried `fetch` or raw webhook parsing | Combines Stripe's canonical signature verification with deterministic test clock overrides (`nowSeconds`), custom `apiBase` overrides for local stand-ins, and `ON CONFLICT (event_id) DO NOTHING` idempotency (`src/lib/billing/stripeClient.ts:47-220`, `src/lib/billing/subscriptions.ts:223-236`). |
| **Vector search at 4,096 dims** | Binary quantization (`bit varying` generated column `bq`) scan + full-vector re-rank (`EXACT_SEARCH_MAX_ROWS = 2000`, `BIT_SCAN_MAX_ROWS = 100_000`) | Unindexed sequential float scans or external vector DB | `pgvector` caps `vector` HNSW indexes at 2,000 dims, whereas Qwen3 Embedding 8B emits 4,096 dims (`src/lib/ai/embeddings.ts:13-59`, `src/lib/db.ts:104-110`). Storing a 512-byte `bq` bitstring inline yields 4–6 ms scans per concept without a separate Qdrant/Pinecone service. |
| **Outbound SSRF defense** | Custom DNS-pinning `safeFetch()` (`node:http`/`https` `lookup` hook) | Plain `fetch()` with pre-flight URL regex | Allows RFC 1918 LAN devices (3D printers, Ollama, LM Studio) while blocking `169.254.0.0/16`, `fe80::/10`, `fd00:ec2::254`, and DNS-rebinding attacks (`src/lib/net/outbound.ts:1-58`). |

---

## 5. Where to Go Deep (Reading Order)

Follow this exact sequence to build full operational mastery in under 90 minutes:

1. **Data & Stage Backbone:** `src/lib/menu.ts:81-574` (7 stages + `storeKey` aliasing) -> `src/lib/domain/schemas.ts:19-120` (Zod contracts) -> `migrations/0001_baseline.sql:6-71` (core tables).
2. **Security, Auth & DB Roles:** `src/proxy.ts:15-90` (optimistic gate + `/api` exclusion) -> `src/lib/api/route.ts:94-180` (`route()`, `guardRequest`, `HttpError`) -> `src/lib/db.ts:15-48,325-404` (`pool()` vs `ownerPool()`, `tx()`, `auditIn()`) -> `src/lib/auth2/dbRoles.ts:29-44` (`APP_TABLES` vs `WITHHELD`).
3. **Traceability & Mutation Gates:** `src/app/api/projects/[id]/items/route.ts:19-59` & `src/app/api/items/[id]/route.ts:27-129` (transactional `FOR UPDATE`, `mirrorLinks`, `demoteBrokenBuilds`, `logEventIn`).
4. **Hardware Studio & Python Planner:** `src/lib/twinscan/client.ts:14-120` (`HardwareEnvelopeV2`) -> `src/lib/twinscan/materialize.ts:37-120` -> `src/app/api/integrations/twinscan/proxy/[...path]/route.ts:24-103` -> `planner/main.py:69-194` (SCC cycle blocking, Steiner wire routing, OpenSCAD `YAPP_Box`).
5. **Monetization, Agents & Funnel:** `src/lib/admin/planSchema.ts:72-93` -> `src/lib/billing/stripeClient.ts:47-390` -> `src/lib/billing/stripeSync.ts:45-161` -> `src/lib/billing/subscriptions.ts:223-408` -> `src/app/api/billing/stripe/webhook/route.ts:29-107` -> `src/lib/agents/registry.ts:29-102` & `src/lib/agents/runner.ts:66-180`.
