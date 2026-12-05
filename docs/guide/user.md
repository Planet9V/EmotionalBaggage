# User guide

Shipwright is a hardware concept-to-realization workbench that takes a product idea through seven connected stages, from the first brief to sales. Every concept uses the same structure, so anything you learn on one product applies directly to the next.

The flagship worked example included with Shipwright is **Baggage Claims Pro Duo**, a synchronized two-unit travel comedy hardware pair:

- **Unit A — Carry-On Pro** (`96 × 50 × 30 mm`): mounts beneath a cabin roller's telescoping handle with a Seeed XIAO ESP32-S3, Interlink FSR 408 grip strip, LSM6DS3 6-axis IMU, MAX98357A 3.2 W Class-D amp, 40 mm 3 W speaker, and a cabin-legal 3.7 V 1000 mAh Li-Po cell (3.7 Wh).
- **Unit B — Baggage Tag Sidekick** (`62 × 92 × 12.8 mm`): attaches to a checked suitcase with a XIAO nRF52840 Sense (onboard IMU + BLE 5.0), WT588F02B-8S voice synthesizer, 20 mm mylar speaker, braided steel cable eyelet, and an IATA-compliant parallel 2×CR2032 battery bay behind a captive UL 4200A M2 screw.

```mermaid
flowchart LR
  A["1 Concept"] --> B["2 Research"] --> C["3 Design"] --> D["4 Prototype"] --> E["5 Production"] --> F["6 Marketing"] --> G["7 Sales"]
  C -. "parts list & schematic" .-> D
  C -. "BOM & enclosure" .-> E
  B -. "verified claims" .-> F
```

## Getting around

- **Concept switcher** (top of the sidebar): switch between your concepts, start a new one with **New concept**, or open **All concepts** (`/concepts`).
- **Whole concept** (top sidebar group): Status, Concept story, Chat, Files, Process, Order of operations, Drafts, **Agents** (`/agents`), Optimise, Traceability, Activity, and Report.
- **Stages** (sidebar): the seven stages (`Concept`, `Research`, `Design`, `Prototype`, `Production`, `Marketing`, `Sales`), each with its sections.
- **Workbench** (bottom sidebar group): Integrations (`/integrations`), Admin (`/admin`), Supported printers (`/printers`), and Documentation (`/docs`).
- **Account & theme** (foot of the sidebar): **Account** (`/account`) for password, subscription, and AI credits, plus the **Dark theme** / **Light theme** toggle.

### Folding the menu

The left menu folds. Each group (Whole concept, Stages, Workbench) and each stage heading can be clicked or toggled with Enter. The active stage stays open while other stages stay collapsed until opened; your open/closed state is remembered in this browser. Below 1024 px, the sidebar becomes a drawer opened from the **Menu** button.

### Help on every page

- Every row and card has an **Ask the assistant** menu: **Challenge this** and **Verify this**.
- An empty page explains why its rows matter and offers **Draft with AI**, or links to **Admin, AI models** if no model is chosen yet.
- The Next strip highlights missing configuration, drafts waiting for review, or the next blocking item in the stage.
- Money inputs accept `"$150"`, `"150 USD"`, and `"1,200.50"`.
- `"Skip to content"` is the first Tab target on every page. In Physical layout, select a part from Placed parts and move it with the arrow keys.
- Without a manual theme choice, the app follows your system's light or dark preference.

## Public showcase, teardown, pricing, and legal pages

Visitors who are not signed in see the public showcase at `/welcome` (opening `/` while signed out redirects there).

- **Hero & Pro Duo preview**: demonstrates the **Baggage Claims Pro Duo** concept (Handle Lift, Scale Weigh-In, and Carousel Reunion triggers), the seven-stage pipeline, and the Dual-Fleet Agent capabilities.
- **Origin film**: a six-scene interactive film with optional voice-over audio (always muted until the visitor enables sound).
- **Public hardware teardown** (`/builds/baggage-claims-pro-duo`): an unauthenticated technical teardown displaying Unit A and Unit B architecture specs, 14 BOM parts, 26 verified nets, 0 ERC errors, linked requirements and acceptance tests, regulatory compliance tracks (UL 4200A, FAA PackSafe, FCC/RoHS), and unit economics (`$19.38` landed to `$69` MSRP).
- **Plans & early access** (`/welcome#pricing`): toggle between **Monthly** and **Annual (Save 20%)** pricing for **Maker** (`$20/mo` or `$192/yr`) and **Studio** (`$40/mo` or `$384/yr`). When Stripe is configured in Admin, plan cards open Stripe Checkout directly; otherwise visitors can submit the **Claim an early-access place** form (`50` places, then wait-list).
- **Legal policies**: linked in the public footer and on `/account`:
  - **Terms of Service** (`/legal/terms`): Maker and Studio plans, `$10 (+500 Credits)` top-ups, Stripe billing, workspace isolation, and engineering verification responsibilities.
  - **Privacy Policy** (`/legal/privacy`): workspace data isolation, zero card-number storage, zero third-party trackers, DNT (`DNT: 1`) and Global Privacy Control (`Sec-GPC: 1`) honored, and first-party server-side funnel counting.
  - **Refund Policy** (`/legal/refunds`): 14-day refund window on initial subscriptions and unused `$10 (+500 Credits)` top-up packs, processed back to the original payment method through Stripe.

Visits to `/welcome` and `/builds/baggage-claims-pro-duo` are counted strictly first-party on Shipwright's own server when DNT/Sec-GPC is not enabled; nothing is sent to external analytics services.

## Account, billing, and AI credit top-ups

Open **Account** (`/account`) from the foot of the sidebar to manage your password and billing:

- **Change password**: update your password (and revoke other active sessions with **Sign out everywhere**).
- **Subscription & AI Credits**: displays your active tier (`Maker` or `Studio`), billing interval, and remaining monthly AI credits (`remaining` of `limit` for the current UTC `YYYY-MM` period).
  - **Maker** includes 500 monthly AI credits, up to 5 active concepts, 1 seat, 1,000 MB storage, and 50 print jobs/month.
  - **Studio** includes 2,000 monthly AI credits, up to 25 concepts, 5 team seats, 10,000 MB storage, and 250 print jobs/month.
- **Buy +500 Credits ($10)**: launches a one-time `$10` Stripe Checkout session (`$10 (+500 Credits)`) that credits `+500` bonus AI credits to your current month immediately on checkout completion or verified webhook delivery.
- **Manage Billing Portal**: opens the hosted Stripe Customer Portal to update payment cards, switch plans, download invoices, or cancel in one click (or **Upgrade Plan** to `/welcome#pricing` if no Stripe customer is linked yet).

## Dual-Fleet Agent Studio (`/agents`)

Open **Agents** (`/agents`) from **Whole concept** in the sidebar to run eight specialized agents across two fleets against the open concept's live database rows:

- **Plan & Monthly AI Credit Meter**: shows credits used, remaining balance, quick link to `/builds/baggage-claims-pro-duo`, **Buy +500 Credits ($10)**, and **Manage Billing Portal** / **Upgrade Plan**.
- **Fleet B — Internal DIY Maker Agents**:
  1. **Concept-to-Envelope Architect** (`10 cr`): audits requirement-to-part coverage, ERC/pin-bus health, and Envelope v2 sync readiness.
  2. **Parts & Supply-Chain Scout** (`8 cr`): inspects distributor SKUs, quantity price breaks, single-source risks, and bundle MSRP margin.
  3. **DFM, Print & Assembly Coach** (`10 cr`): checks enclosure wall thickness, Snapmaker U1 `.3mf` plate readiness, and assembly step sequence.
  4. **Compliance & Launch Agent** (`8 cr`): cross-checks FCC/FAA/UL 4200A/RoHS compliance dossiers against proof-backed Amazon and Kickstarter copy.
- **Fleet A — Acquisition, Teardown & Lifecycle Agents**:
  1. **Showcase Video Clip Agent** (`6 cr`): drafts 30-second Shorts/Reels/X scripts from Virtual Assembly cues and Unit A/B specs.
  2. **Programmatic SEO Teardown Agent** (`6 cr`): compiles structured `/builds/[slug]` teardown briefs with BOM receipts and metadata.
  3. **Lifecycle Email Concierge** (`5 cr`): drafts Day-1 BOM / Day-7 slicing and billing activation emails wired to SMTP dispatch.
  4. **Funnel & Revenue Analyst** (`5 cr`): summarizes landing page events, early-access requests, active subscriptions, and CRO experiments.
- **Human-in-the-Loop (HITL) Approval Queue**: every agent run atomically deducts its credit cost and saves a `draft` payload in PostgreSQL. Nothing is published or emailed automatically—review the structured JSON output and click **Approve** or **Reject**.

## Concepts

The **Concepts** page (`/concepts`) lists every concept with its name, one-line summary, product type, current stage, last change time, and row counts. Search covers names and descriptions, and you can sort by last changed or name.

- **Open**: sets the active concept and opens its overview.
- **Edit**: updates name, one-line summary, product type, and stage. Changing product type previews any hidden sections; their rows are preserved and reappear if you switch back.
- **Duplicate**: copies rows and files into a new concept (history, reviewer messages, research answers, and stage decisions stay with the original).
- **Archive / Restore**: hides a concept from the sidebar without deleting any rows.
- **Delete**: lists what will be removed, offers a JSON export first, and requires typing the exact concept name. The deletion is recorded in the audit log.
- **Deep linking**: append `?concept=<id>` to any app URL (for example `/report?concept=baggage-claims`) to open that concept directly.

## Concept story and Files

**Concept story** (`/story`, first under Whole concept) tells the whole idea in nine chapters: the pitch, where it came from, how it works, why it should work (claims marked Sourced, Measured, or Assumption to test), who it is for, positioning, voice and humour, what is decided and open, and the validation gate. Edit any chapter, review its history, or run **Draft with AI**; drafts wait for approval.

**Files** (`/files`) is the concept's file store. Upload multiple files, paste text as a file, organize folders, rename, replace with a new version (previous versions are kept), preview Markdown/text/CSV/code/PDF/images, or download. Search covers file names and extracted text, and Chat and Draft with AI cite files by name. Files are up to 25 MB (save Word documents as PDF first).

The seeded Pro Duo showcase arrives with its source documents, schematic renders, and 3D STL/voxel assets pre-loaded in Files.

## Chat

**Chat** (`/chat`) answers questions about the open concept using only its recorded rows, files, and saved research answers, with clickable numbered source citations. Under each reply you can see the model used and the retrieval method (`both`, `meaning`, or `text`).

Chat requires a reasoning model in **Admin, AI models**. When an embedding model is configured and indexed (**Index this concept**), Chat fuses vector similarity search with PostgreSQL full-text search; otherwise it falls back to word-matching search.

## History, activity and traceability

- **History**: inside any row's editor, view field-by-field before/after changes newest first and restore earlier values as new recorded changes.
- **Activity** (`/activity`): filters every change across the concept by section and event kind.
- **Traceability** (`/traceability`): links requirements to acceptance tests and BOM parts, displays the requirement-by-test matrix, and highlights coverage gaps (requirements with no test, tests linked to no requirement, unlinked parts). Use **Draft links with AI** to propose requirement links with reasons for approval.

### Reasons, builds and skipped gates

- Add a **Why** note when changing row status, moving board cards, archiving/deleting concepts, approving drafts, or moving a stage back (or use **Add reason** on a history line). Overriding a stage gate always requires a reason.
- A build requires at least one exit criterion and one linked test before it can be marked `passed`. If a linked test later fails or is unlinked, the build reverts to `testing`.
- If a stage was entered past an unmet gate, **Process** (`/process`) and the Next strip show **Show what is missing** and **Move back**.
- **Report** (`/report`) gathers the whole concept, computed tables, compliance, builds, electrical/enclosure checks, and process history for printing or download.

## Drafting with AI, challenge and impact

Sections with AI generators have a **Draft with AI** button. Generated rows wait as drafts in **Drafts** (`/drafts`) and at the top of the section until you edit, approve, or reject them. Generators read approved rows only.

- Approved **Press release** and **FAQ** entries are automatically critiqued once by the AI reviewer; **Revise with this critique** creates a refined draft.
- **Challenge this** asks the AI reviewer to argue against a row; **Verify this** opens Research with the row's claim.
- Changing a decision, requirement, part, claim, or positioning triggers an impact notice (**Show what it affects** and **Propose updates**).
- **Optimise** (`/optimise`) analyzes lower parts cost, fewer parts, and shorter print time from priced parts and sliced print jobs.

## Hardware Studio, 3D model, schematic, and enclosure

### Hardware Studio (`/s/design/studio`)

**Hardware Studio** (under **Design**) provides an interactive 5-stage engineering workspace (`1. Concept & Parts`, `2. Wire & Verify`, `3. Simulate & Code`, `4. 3D CAD & Fit`, `5. Print & Build Pack`) with:

- Interactive 3D PBR assembly viewport, parametric CSG CAD, pin schematic, carrier PCB layout, and virtual sensor workbench.
- **AI Hardware Co-Pilot** with step-up approval for automated design modifications and datasheet research.
- **Paired Duo Simulator**: simulates **Baggage Claims Pro Duo** Unit A and Unit B over BLE 5.0 with live distance/RSSI hysteresis (`TRIGGERED`, `HYSTERESIS HOLD`, `OUT OF RANGE`), trauma-event bitmasks, live banter playback, manufacturer advertising hex packets, and a Snapmaker U1 4-toolhead multi-material plate matrix.
- **TwinScan Hardware Link**: links the Shipwright concept 1:1 to a TwinScan Hardware Studio project (`/api/projects/[id]/hardware-link`), syncs `hardware.envelope/v2`, materializes BOM/wiring/enclosure rows back into Shipwright, and triggers multi-body `.3mf`, CAD, PCB, and firmware jobs.

### 3D model, schematic, layout, and enclosure

- **3D model**: move (`1 mm`) or rotate (`15°`) parts with drag, inputs, or keyboard (`R`, `Ctrl+Z`, `Ctrl+Shift+Z`), inspect with **Section cut**, **Measure** distances, attach STL or STEP models under **Real shape**, and export STL or 3MF.
- **Route wires**: uses the planner service to route wires around part obstacles and store routed lengths. **Draw the harness** renders a WireViz harness diagram.
- **Bill of materials & Schematic**: open **Kind and pins** on parts to pick standard library components with datasheet-sourced voltages/currents, switch between **Symbols** and **Pins and wires**, run **Electrical checks** (ERC), export KiCad 10 schematics, and print A4 landscape sheets.
- **Enclosure**: generate printable base and lid shells with **CaseMaker** (in-process) or **YAPP_Box** (OpenSCAD in planner), inspect five automated watertight/clearance/opening checks, save STLs and 3MF to concept Files, and click **Send to printing**.

## Virtual Assembly Studio, printers, and slicing

- **Virtual Assembly Studio** (under **Prototype**): interactive 3D step-by-step assembly player with **X-Ray Enclosure**, **Electronics Only**, and **Solid Shell** view modes; **Beginner**, **Standard**, and **Quick Bench** detail levels; live pin-to-pin callouts, resistor band badges, step voice narration, and browser `.webm`/`.mp4` video recording saved to the concept.
- **Printers**: configure printers in **Admin, Printers** (supported models and sources are listed at `/printers`). **3D printing** shows live status, progress, temperatures, and Pause/Resume/Stop controls for OctoPrint and Moonraker printers.
- **Slicing and printing**: create a print job from a stored STL or 3MF, slice via **OrcaSlicer** (or attach a manually sliced `.gcode`/`.3mf` marked "Entered by hand" when no slicer service is deployed), confirm before sending or starting a print, and record actual time, grams, photos, and outcome.

## Sourcing, production, marketing, and sales

- **Sourcing**: search links for Digi-Key, Mouser, LCSC, Adafruit, SparkFun, Amazon, AliExpress, and McMaster-Carr; add supplier offers by hand or run **Check prices** / **Find alternates** via Perplexity (cited drafts only); export a supplier-grouped shopping list CSV.
- **Unit economics & Batch plan**: one unit cost and currency across the app. Parts without an offer are flagged as unpriced (never treated as zero). Batch plans track cash needed and readiness checks (tests, compliance, parts priced/sourced, economics complete).
- **Marketing & Proof discipline**: every number or superlative in copy requires a linked proof row (verified claim, passing test, requirement, or approved price); unbacked copy is flagged **No proof**. Ads enforce platform character limits from their official URLs; Landing page exports a static zip (and previews behind sign-in at `/p/<concept id>`).
- **Campaigns, Launch plan, Results, Tracked links**: compute allowable cost per order, schedule reverse-dated launch templates, evaluate stop/hold/scale verdicts in code from imported CSVs, and create `/l/` short UTM links and QR codes.
- **Posting, Replies, Reviews, Sales monitor**: X and Instagram posting/replies always require explicit confirmation per send (and acknowledging X's per-use cost statement). Reviews and questions group recurring feedback into draft requirements. Sales monitor syncs Amazon Seller Central orders on demand when configured.

## Starting a concept

**New concept** (`/new`) opens a six-step wizard: name and description, audience and problem, how it works and 3D-printed outer size, known parts, cheapest test, and sales channel/price/names. Only the name is required; blanks become open questions.

## The stages

### 1 Concept

| Section | What you do there |
|---|---|
| Concept story | Tell the whole idea in nine structured chapters with history and AI drafting. |
| Files | Store source documents, CAD files, schematics, PDFs, and renders (up to 25 MB each). |
| Brief | Record what the product is, who it is for, why now, and what it costs to find out. |
| Press release | Write the launch-day announcement first; approved rows are critiqued by the AI reviewer. |
| FAQ | Capture buyer and sceptic questions with straight answers; critiqued on approval. |
| Challenge | Ask the AI reviewer to push back on the proposition and expose weak assumptions. |
| Names and taglines | Collect candidates and move them across candidate, shortlist, chosen, and rejected. |
| Decision tree | Lay out key product decisions, options, outcomes, and dependencies. |
| Open questions | Track unresolved decisions and conflicts blocking later stages. |

### 2 Research

| Section | What you do there |
|---|---|
| Ask | Query Perplexity with citations and keep sourced answers with cost estimates. |
| Claims to verify | Judge supporting/contradicting sources and quotes to mark claims verified, wrong, or unverified. |

### 3 Design

| Section | What you do there |
|---|---|
| Requirements | Define what the product must do and link each row to tests and parts. |
| Hardware Studio | Interactive 3D PBR assembly, parametric CSG CAD, pin schematic, carrier PCB, Paired Duo simulator, TwinScan sync, and AI hardware co-pilot. |
| 3D model | Place, rotate, section-cut, measure, attach STEP/STL shapes, route wires, and export STL/3MF. |
| Schematic | Wire pins in Symbols or Pins and wires views, run electrical checks (ERC), and export KiCad 10 schematics. |
| Physical layout | Position parts inside the enclosure in top, front, and side views with overlap/bounds warnings. |
| Enclosure | Generate printable base and lid shells (CaseMaker or YAPP_Box) and run five geometry checks. |
| Bill of materials | Manage parts, quantities, pins/library entries, sources, and unit costs. |

### 4 Prototype

| Section | What you do there |
|---|---|
| Sourcing | Compare distributor offers, run cited price/alternate research, and export supplier shopping lists. |
| 3D printing | Create print jobs, slice via OrcaSlicer or attach manual slices, send to printers, and record results. |
| Wiring and soldering | Follow the generated soldering build sheet, cut list, wire gauges, and pin checks. |
| Assembly | Sequence assembly phases, durations, and dependencies, and launch Virtual Assembly Studio. |
| Acceptance tests | Record pass/fail verification tests linked back to requirements and builds. |
| Builds | Manage named builds (works-like, looks-like, EVT, DVT, PVT) with exit criteria and linked tests. |

### 5 Production

| Section | What you do there |
|---|---|
| Unit economics | Combine part costs and packaging/labour/tooling lines to calculate margin and break-even by batch size. |
| Batch plan | Plan production runs with target dates, cash requirements, and four readiness checks. |
| Suppliers | Track approved suppliers, lead times, minimum orders, locations, and public URLs. |
| Part prices | Maintain unit prices and quantity price breaks per part feeding unit economics. |
| Manufacturing methods | Record custom fabrication methods, tooling costs, and per-unit adders. |
| Compliance | Track regional regulatory checklists (FCC, FAA, UL 4200A, RoHS, CE) for your own verification. |

### 6 Marketing

| Section | What you do there |
|---|---|
| Personas | Define buyer segments, jobs-to-be-done, triggers, objections, and channels. |
| Competitors | Compare alternatives (including "do nothing") with cited prices and claims. |
| Positioning | Lock one positioning line and three proof-backed supporting messages. |
| Pricing | Evaluate candidate prices against unit cost, channel fees, and competitor pricing. |
| Names and taglines | Shared candidate list with manual clearance checklists (domains, marketplaces, trademarks, handles). |
| Brand kit | Define voice rules, contrast-checked colours, typography, logos, and boilerplate. |
| Imagery | Plan and store listing and ad visuals, including 3D renders. |
| Landing page | Edit and reorder proof-backed page sections, preview behind sign-in (`/p/<id>`), and export static HTML + images. |
| Ads | Write channel-compliant ad variants with stop/scale thresholds and export CSVs. |
| Campaigns | Plan campaigns against marketing budget, allowable cost per order, and calendar dates. |
| Launch plan | Generate dated launch checklists from templates (Kickstarter, Amazon, own site, retail, soft launch). |
| Campaign results | Import CSVs or enter daily metrics to compute stop/hold/scale verdicts in code. |
| Tracked links | Generate `/l/` UTM short links and QR codes with daily click counts. |
| Social | Draft, approve, and schedule posts on a board or calendar. |
| Launch email and press note | Draft launch emails, press notes, and three-email sequences from the approved press release. |
| Posting | Manually confirm and publish approved X and Instagram posts one at a time. |
| Replies and comments | Fetch X mentions and Instagram comments on demand and draft brand-voice replies. |
| Replies to send | Send approved X/Instagram replies with confirmation, or copy review replies marked posted by hand. |

### 7 Sales

| Section | What you do there |
|---|---|
| Amazon listing | Draft title, five bullets, description, and search terms with Amazon claim warnings and image checklist. |
| Sales monitor | Sync Amazon Seller Central orders on demand and compare daily totals. |
| Reviews and questions | Import customer reviews/questions, group recurring themes, and convert them into draft requirements. |
| Channels and pricing | Configure sales channels, platform fees, payment fees, fulfilment, returns, and ad allowances. |

## Order of operations and report

**Order of operations** (`/plan`) sends keyed steps and decisions to the Python planner service (`planner/`) to compute parallel waves, dependency loops, earliest start/finish times, and the critical path. If the planner service is unreachable, the page lists the steps without guessing an order.

**Report** (`/report`) compiles the concept story, all stage rows, computed economics/checks, and process gates into a printable and downloadable summary.

## What is saved, and where

Everything—concepts, rows, files (up to 25 MB per file), Dual-Fleet agent runs, subscriptions, AI credit ledger entries, and the append-only audit log—is saved in PostgreSQL with workspace isolation.
