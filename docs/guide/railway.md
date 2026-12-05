# Deploying on Railway

How Shipwright runs in production on Railway (`https://emotionalbaggage-production.up.railway.app`) and how to deploy, configure Stripe webhooks, and verify `eigenia.nl` SMTP.

**Live deployment status:** Shipwright is **live on Railway** at `https://emotionalbaggage-production.up.railway.app`, running the three core services: the PostgreSQL/pgvector database (`pgvector`), the Next.js web application (`web`), and the Python planner (`planner`). The optional slicer has not been deployed on Railway yet—without it, print jobs are sliced locally or attached manually in **Prototype, 3D printing** (or generated as multi-body `.3mf` via TwinScan Hardware Studio).

## The four services

| Service | Built from | Network | Required |
|---|---|---|---|
| `web` | Root `Dockerfile` | Public domain (`emotionalbaggage-production.up.railway.app`) | Yes |
| `planner` | `planner/Dockerfile` (Root Directory `/planner`) | Private only (`planner.railway.internal`) | Yes (powers Order of operations, wire routing, WireViz harnesses, and YAPP enclosures) |
| `db` (`pgvector`) | Image `pgvector/pgvector:0.8.7-pg19-trixie` with volume at `/var/lib/postgresql` | Private only (`pgvector.railway.internal`) | Yes |
| `slicer` | `slicer/Dockerfile` (Root Directory `/slicer`) | Private only | Optional (without it, slice manually or use TwinScan `.3mf`) |

### `web` service

- **Source**: repository root `Dockerfile`.
- **Listen address & port**: the Dockerfile sets `PORT=3000` and `HOSTNAME=0.0.0.0`, and starts Next.js standalone with `node -r ./client-address.cjs server.js`. Keep Railway's target port matched to `PORT`.
- **Health check**: `/api/health` (unauthenticated; returns HTTP `200` `{"ok":true}` only when PostgreSQL responds).
- **Variables**:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `postgresql://c2r:${{pgvector.POSTGRES_PASSWORD}}@pgvector.railway.internal:5432/c2r` |
| `DATABASE_APP_URL` | Optional restricted role URI: `postgresql://c2r_app:<password>@pgvector.railway.internal:5432/c2r` |
| `PLANNER_URL` | `http://planner.railway.internal:8000` |
| `PORT` | `3000` |
| `SLICER_URL` | `http://<slicer-service>.railway.internal:8000`, or omit when no slicer service is deployed |
| `TRUST_PROXY` | `1` (required behind Railway's edge proxy so per-IP rate limiting reads `X-Forwarded-For` instead of the proxy IP) |
| `TWINSCAN_API_URL`, `SHIPWRIGHT_SHARED_SECRET`, `NEXT_PUBLIC_TWINSCAN_STUDIO_URL` | Optional TwinScan Hardware Studio bridge settings; `SHIPWRIGHT_SHARED_SECRET` auto-generates in PostgreSQL if omitted |

### `planner` service

- **Root Directory**: set Railway's **Root Directory** to `/planner` (rather than setting `RAILWAY_DOCKERFILE_PATH=planner/Dockerfile` with repo root context, because `planner/Dockerfile` copies `requirements.lock` and `vendor/` relative to `/planner`).
- **Private networking**: no public domain; reachable from `web` at `http://planner.railway.internal:8000`.
- **Variables**: `HOST=::` and `PORT=8000` (listens on IPv6 and IPv4 on Railway's private network).
- **Health check**: `/health`.

### `db` (`pgvector`) service

- **Image**: `pgvector/pgvector:0.8.7-pg19-trixie` with persistent volume mounted at `/var/lib/postgresql` (PostgreSQL 18+ stores cluster files under `/var/lib/postgresql/<major>/docker`).
- **Variables**: `POSTGRES_DB=c2r`, `POSTGRES_USER=c2r`, `POSTGRES_PASSWORD=<random>`.
- **Shared memory**: set `RAILWAY_SHM_SIZE_BYTES=1073741824` (1 GB for 4 GB+ instances, matching `maintenance_work_mem=1GB`), or `RAILWAY_SHM_SIZE_BYTES=536870912` (512 MB) for 2 GB instances with smaller `shared_buffers=256MB` / `maintenance_work_mem=256MB`.
- **Start command (4 GB+)**:
  ```bash
  postgres -c shared_buffers=1GB -c effective_cache_size=3GB -c maintenance_work_mem=1GB -c max_parallel_maintenance_workers=4 -c work_mem=32MB -c random_page_cost=1.1
  ```

### `slicer` service (optional)

- **Root Directory**: `/slicer` (same context rule as `/planner`; do not rely on `RAILWAY_DOCKERFILE_PATH=slicer/Dockerfile` from repo root).
- **Variables**: `HOST=::`, `PORT=8000`.
- **Health check**: `/health`.

## Deploying via Railway GraphQL (`serviceInstanceDeployV2`)

Because Railway projects with disconnected GitHub branch metadata may not auto-trigger on `git push` (or require manual selection of "Deploy latest commit" in the dashboard command palette), deployments from automation use Railway's GraphQL API (`https://backboard.railway.com/graphql/v2`) with the CLI token stored in `~/.railway/config.json`:

1. **Commit and push** to `origin/main` and capture the commit SHA (`git rev-parse HEAD`).
2. **Trigger `serviceInstanceDeployV2`** for the `web` service:
   ```graphql
   mutation DeployWeb($serviceId: String!, $environmentId: String!, $commitSha: String!) {
     serviceInstanceDeployV2(
       serviceId: $serviceId
       environmentId: $environmentId
       commitSha: $commitSha
     )
   }
   ```
   (Production IDs: `serviceId: "65df9649-146c-4d60-9713-ab9875346a35"`, `environmentId: "a41449fa-ba8a-436d-9621-bb89fcffa97d"`.)
3. **Poll `deployment(id)`** until `status === "SUCCESS"` and inspect **`deploymentLogs(deploymentId, limit: 60)`** to confirm clean startup and database migrations.
4. **Verify live endpoints**:
   - `GET https://emotionalbaggage-production.up.railway.app/api/health` → `{"ok":true}`
   - `GET https://emotionalbaggage-production.up.railway.app/api/billing/status` → `stripeConfigured: true` and active `mode` (`"test"` or `"live"`)
   - `GET /welcome`, `/builds/baggage-claims-pro-duo`, `/legal/terms`, `/legal/privacy`, `/legal/refunds` → HTTP `200`

*(In the Railway web console, you can also trigger a build from the service command palette using **Deploy latest commit**.)*

## Live Stripe webhook & plan sync setup

1. Sign in as the platform administrator (`jim@eigenia.nl`) at `https://emotionalbaggage-production.up.railway.app/admin?tab=payments`.
2. Enter your **Publishable key** (`pk_test_...` or `pk_live_...`) and **Secret key** (`sk_test_...` or `sk_live_...`), save, and run **Test connection** (`GET /v1/balance`).
3. In the **Stripe Dashboard → Developers → Webhooks**, create an endpoint pointing to:
   ```
   https://emotionalbaggage-production.up.railway.app/api/billing/stripe/webhook
   ```
   Subscribe to `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed`.
4. Copy the generated signing secret (`whsec_...`) and save it in **Admin, Payments**.
5. Open **Admin, Pricing and tiers** (`/admin?tab=pricing`), confirm Maker (`$20/mo` | `$192/yr`) and Studio (`$40/mo` | `$384/yr`) pricing and **Show prices on the public page**, then click **Sync Plans to Stripe** so Stripe Products and recurring Prices link automatically.
6. Confirm **Admin, Sign-in** lists `https://emotionalbaggage-production.up.railway.app` as the installation base URL (`auth2.baseUrl`) so email links and Stripe return URLs resolve cleanly.

## Live `eigenia.nl` SMTP setup

1. Open `https://emotionalbaggage-production.up.railway.app/admin?tab=email`.
2. Switch **Mail** to **Send through an SMTP server** and enter your `eigenia.nl` sender name, sender address, SMTP host, port (`587` for `STARTTLS` or `465` for `TLS`), and SMTP username, then click **Save**.
3. Save the SMTP password in the **Mail server (SMTP)** credential card (write-only, bound to the SMTP server host).
4. Click **Test connection** to verify TLS/authentication, then use **Send a test message** to confirm real delivery before testing Stripe checkout welcome emails or password resets.
5. Verify **Notices to the owner** (`notify.signupRequestsTo` and `notify.lockAlertsTo`) point to `jim@eigenia.nl`.

## What does not work from a hosted Railway install

- **Localhost model servers**: `http://localhost:11434` (Ollama / LM Studio) refers to the Railway container itself, not your laptop. Use **OpenRouter** or a publicly reachable TLS endpoint.
- **LAN-only 3D printers**: printers at `192.168.x.x` or `.local` addresses cannot be reached from Railway. Download the `.3mf` or sliced G-code from **Prototype, 3D printing** and print via SD card or local host.
- **`host.docker.internal`**: only exists inside local Docker Compose.
- **Test stand-ins (`tests/standins/`)**: used strictly by Vitest suites, never in production.
