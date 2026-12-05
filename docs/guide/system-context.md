# System context

Shipwright, the people who interact with it, and the external systems it connects to. This is the top level of the C4 model: actors and system boundaries.

## Overview

**In one sentence:** Shipwright is a hosted hardware concept-to-realization workbench that takes a physical product from initial concept and engineering verification through unit economics, marketing, and live sales.

**In more detail:** Makers, founders, and small product teams use Shipwright across seven connected stages—Concept, Research, Design, Prototype, Production, Marketing, and Sales—backed by PostgreSQL with pgvector, an order-of-operations and wire-routing Python planner, optional OrcaSlicer 3D slicing, an optional TwinScan Hardware Engine bridge, Dual-Fleet AI Agents, Stripe billing, and `eigenia.nl` transactional email. Public visitors explore the worked flagship example (**Baggage Claims Pro Duo**, Unit A + Unit B), inspect the public hardware teardown (`/builds/baggage-claims-pro-duo`), read the legal policies (`/legal/terms`, `/legal/privacy`, `/legal/refunds`), and subscribe via Stripe Checkout.

## People

| Person | Who they are | What they want | What they use |
|---|---|---|---|
| Visitor / Buyer | A prospective customer browsing public pages signed out. | To evaluate Shipwright through the Baggage Claims Pro Duo showcase and teardown, review legal policies, and subscribe or request early access. | `/welcome`, `/builds/baggage-claims-pro-duo`, `/legal/terms`, `/legal/privacy`, `/legal/refunds`, Stripe Checkout. |
| Product owner / Maker | A founder or small team building a hardware product. | To take an idea from brief and BOM to zero-ERC schematics, enclosures, landed margins, and launch assets with Dual-Fleet AI assistance. | Stages 1–7, Hardware Studio, Dual-Fleet Agent Studio (`/agents`), Account & Billing (`/account`). |
| Builder | Whoever sources parts, prints shells, wires units, and runs acceptance tests. | Clear cut lists, virtual assembly guidance, `.3mf` print packs, and pass/fail test matrices. | Sourcing, 3D printing, Wiring and soldering, Virtual Assembly Studio, Builds. |
| Platform administrator | Whoever operates the deployment and manages accounts, billing, and mail. | To configure Stripe keys/webhooks, plan prices, `eigenia.nl` SMTP, users, workspaces, and monitor funnel conversion. | Admin (`/admin`: Payments, Pricing, Email, Funnel, Users, Workspaces, Audit log). |
| Developer | Whoever extends the workbench, schemas, agents, and integrations. | Safe typed APIs, domain schemas, unit/integration/E2E tests, and clear service boundaries. | Next.js codebase, Vitest suites, Playwright E2E, Documentation (`/docs`). |

## Connected systems

| System | Role | Integration status |
|---|---|---|
| Stripe | Recurring Maker/Studio subscriptions, `$10 (+500 Credits)` top-ups, Customer Portal, and verified webhooks (`/api/billing/stripe/webhook`). | Live integration via official `stripe` Node SDK (`src/lib/billing/stripeClient.ts`); Test and Live modes configured in **Admin, Payments**. |
| `eigenia.nl` SMTP mail server | Transactional sign-up confirmations, invitations, password resets, sign-in lock alerts, and billing lifecycle emails (welcome, dunning, Day-1 BOM, Day-7 slice). | Active SMTP sender via `nodemailer` (`src/lib/admin/mail.ts`), configured and tested in **Admin, Email**. |
| TwinScan Hardware Engine | Interactive 3D PBR assembly, parametric CSG CAD, Snapmaker U1 multi-body `.3mf`, PCB/Gerber, firmware, and multi-device field-test bridge (`hardware.envelope/v2`). | Integrated via HS256 JWT + HMAC-SHA256 webhook bridge (`src/lib/twinscan/client.ts`); gracefully degrades when `TWINSCAN_API_URL` is unset. |
| AI model hosts & Perplexity | Reasoning/embedding models (OpenRouter, Ollama, LM Studio) for Chat, Drafting, Review, and vector search; Perplexity for cited research and sourcing checks. | Configured in **Admin, AI models** and **All keys**; tested with stand-ins and live provider endpoints. |
| Planner service (`planner/`) | Python/FastAPI service using NetworkX, Graphviz/WireViz, and OpenSCAD for critical-path scheduling, wire routing, harness diagrams, and YAPP enclosures. | Deployed alongside the web service over private networking (`PLANNER_URL`). |
| Slicer & 3D printers | Optional OrcaSlicer (`slicer/`) service for server-side slicing; OctoPrint, Moonraker, Bambu, Prusa, Duet, and File-only printer workflows. | Optional container (`SLICER_URL`); manual slice attachment works when no slicer service is deployed. |
| Sales & marketing channels | Amazon SP-API (read-only orders/totals), X (OAuth 2.0 PKCE posting/mentions), Instagram (posting/comments), and distributor search links. | Configured in **Admin, Sales channels**; all outbound posts and syncs require explicit user action. |

## Diagram

```mermaid
flowchart LR
  subgraph people ["People"]
    visitor(["Visitor or Buyer"])
    maker(["Maker or Builder"])
    admin(["Platform Admin"])
  end

  subgraph public ["Public Web Surface"]
    welcome["Welcome & Pricing (/welcome)"]
    teardown["Public Teardown (/builds/baggage-claims-pro-duo)"]
    legal["Legal Pages (/legal/terms, /privacy, /refunds)"]
    events["First-Party Funnel (/api/events)"]
  end

  subgraph core ["Shipwright Platform"]
    wb["Shipwright Workbench & Hardware Studio"]
    agents["Dual-Fleet Agent Studio (/agents) & Credits"]
    db[("PostgreSQL + pgvector")]
    planner["Python Planner (NetworkX, WireViz, OpenSCAD)"]
  end

  subgraph external ["External Services"]
    stripe["Stripe (Checkout, Portal, Webhooks)"]
    smtp["eigenia.nl SMTP Mail"]
    twinscan["TwinScan Hardware Engine (CAD, .3mf, Field Tests)"]
    ai["OpenRouter / Ollama / Perplexity"]
    channels["Printers, Slicer, Amazon SP, X, Instagram"]
  end

  visitor -->|"browses & reads"| welcome
  visitor -->|"inspects Pro Duo"| teardown
  visitor -->|"reads policies"| legal
  welcome -->|"DNT-respecting events"| events
  teardown -->|"teardown_view events"| events
  events -->|"stores counts"| db

  maker -->|"designs, builds & runs agents"| wb
  maker -->|"launches Fleet A & B drafts"| agents
  admin -->|"manages plans, keys, users & funnel"| wb

  wb -->|"reads & persists"| db
  agents -->|"atomic credit debit & runs"| db
  wb -->|"build order, routing & YAPP"| planner
  wb -->|"Checkout, Top-Ups & Portal"| stripe
  stripe -->|"signed webhooks (/api/billing/stripe/webhook)"| wb
  wb -->|"confirmations, alerts & lifecycle mail"| smtp
  wb -->|"HS256 JWT & HMAC webhooks"| twinscan
  wb -->|"completions, embeddings & citations"| ai
  wb -->|"prints & explicit channel actions"| channels
```

## Key user and system journeys

**Visitor to subscriber**

1. Opens `/welcome` (with `DNT` / `Sec-GPC` honored by `/api/events`), toggles Monthly or Annual pricing, and inspects the **Baggage Claims Pro Duo** showcase.
2. Opens the public hardware teardown at `/builds/baggage-claims-pro-duo` and reviews `/legal/terms`, `/legal/privacy`, and `/legal/refunds`.
3. Clicks **Maker** or **Studio** to complete **Stripe Checkout**; Stripe notifies `/api/billing/stripe/webhook`, activates the subscription, allocates monthly AI credits, and triggers a welcome email over `eigenia.nl` SMTP.

**Maker & Dual-Fleet Agents**

1. Opens or clones **Baggage Claims Pro Duo** (Unit A + Unit B) and works inside **Hardware Studio** (`/s/design/studio`) with TwinScan `hardware.envelope/v2` sync and **Virtual Assembly Studio**.
2. Opens **Dual-Fleet Agent Studio** (`/agents`) to run Fleet B engineering audits or Fleet A growth/SEO/lifecycle drafts, approving or rejecting each staged output in the HITL queue.
3. Monitors remaining monthly credits or buys `$10 (+500 Credits)` top-ups and opens the Stripe Customer Portal from `/account`.

**Platform administrator**

1. Signs in via Better Auth (`AUTH2`), configures Stripe keys/webhook secret in **Admin, Payments**, and clicks **Sync Plans to Stripe** in **Admin, Pricing and tiers**.
2. Configures `eigenia.nl` SMTP in **Admin, Email** and verifies delivery with **Send test message**.
3. Monitors **Subscribers**, **Funnel** conversion metrics (`Visits`, `Checkout & teardown conversion`, `retentionDays`), **Users**, **Workspaces**, and the append-only **Audit log**.
