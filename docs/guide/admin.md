# Admin guide

For the platform administrator and anyone who installs, configures, or operates Shipwright.

## Admin

Open **Admin** from the sidebar (`/admin`, or directly via `/admin?tab=<section>`). All configuration entered here is persisted in PostgreSQL and takes effect immediately without restarting or redeploying.

Available tabs (`src/lib/admin/client.ts`): `setup` (**Overview**), `users` (**Users**), `workspaces` (**Workspaces**), `signin` (**Sign-in**), `payments` (**Payments**), `pricing` (**Pricing and tiers**), `email` (**Email**), `channels` (**Sales channels**), `models` (**AI models**), `voice` (**Voice**), `voiceovers` (**Voice-overs**), `printers` (**Printers**), `services` (**Other services**), `credentials` (**All keys**), `audit` (**Audit log**), `access` (**Access requests**), and `funnel` (**Funnel**).

**Platform administrator powers** (`src/lib/admin/guard.ts`):

- When **Sign-in** (`AUTH2`) is **on**, the entire Admin area (`/admin`, all `/api/admin/*` routes, and install-wide channel setup routes) is restricted to **platform administrators**. Any other account receives HTTP `403` (`"This area is for the platform administrator."`).
- When **Sign-in** (`AUTH2`) is **off** (local single-account mode), any signed-in user can configure models, printers, and legacy channel keys, while platform-admin-only sections (**Users**, **Workspaces**, **Payments**, **Pricing and tiers**, **Email**, **Voice**, **Voice-overs**, **Funnel**) display a notice and disable Save/Test buttons until the new sign-in is enabled and an owner is created.

**Nothing in Admin is required to boot.** Every screen degrades cleanly and explains what is missing when an integration is unconfigured.

### Overview

**Overview** (`/admin?tab=setup`) summarizes every external service on one line (*Configured*, *Not configured*, or *Configured, but failing* when its last Test connection failed), where its settings originate (saved in Admin, environment variable fallback, or built-in), and when it was last tested. Saving new settings or keys clears the previous test result.

## Pricing and tiers

Open **Admin, Pricing and tiers** (`/admin?tab=pricing`) to manage the plan catalogue (`plans.catalogue` in `settings`, validated by `src/lib/admin/planSchema.ts`):

- **Built-in tiers**:
  - **Maker** (`maker`): `$20` / month or `$192` / year (20% annual discount), `5` concepts, `1` member seat, `500` AI credits/month, `1,000` MB storage, `50` print jobs/month.
  - **Studio** (`studio`): `$40` / month or `$384` / year (20% annual discount), `25` concepts, `5` member seats, `2,000` AI credits/month, `10,000` MB storage, `250` print jobs/month.
- **Public pricing switch**: toggle **Show prices on the public page** (`showPrices`) so `/welcome#pricing` displays live pricing cards and Monthly/Annual toggles immediately on the next request without a redeploy.
- **Editing tiers**: configure each tier's `name`, `key`, `currency` (`USD`), `priceMonthly`, `priceYearly`, `shown` / `paid` switches, included limits (`concepts`, `members`, `aiCreditsPerMonth`, `storageMb`, `printJobsPerMonth`), marketing copy (`who`, `what`, `includes`), and Stripe price IDs (`stripePriceMonthly`, `stripePriceYearly`, formatted `price_...`).
- **Save the catalogue**: validates uniqueness, non-negative prices, and at least one shown tier, saves `plans.catalogue`, clears the 60-second public cache, and records before/after diffs in the audit log.
- **Sync Plans to Stripe**: once Stripe keys are saved in **Admin, Payments** and the catalogue has no unsaved edits, click **Sync Plans to Stripe** (`POST /api/admin/plans/sync-stripe`, implemented in `src/lib/billing/stripeSync.ts`). It idempotently finds or creates active Stripe Products (`metadata.shipwright_plan_key`) and matching recurring Monthly (`interval: "month"`) and Annual (`interval: "year"`) Prices in your active Stripe mode (Test or Live), then saves the resulting `price_...` IDs back onto the catalogue.
- **Reset to built-in**: removes the custom saved catalogue row so the built-in Maker (`$20/mo | $192/yr`) and Studio (`$40/mo | $384/yr`) tiers apply again.
- **Early access panel**: configures the early-access seat cap (`50` by default) shown beside the `/welcome` form.

## Payments

Open **Admin, Payments** (`/admin?tab=payments`) to connect Stripe (`src/lib/admin/stripe.ts`):

- **Keys & Test vs Live mode**:
  - **Publishable key**: must begin with `pk_test_` or `pk_live_`.
  - **Secret key**: must begin with `sk_test_`, `sk_live_`, `rk_test_`, or `rk_live_`.
  - **Webhook signing secret**: must begin with `whsec_` (stored write-only with `noLast4: true` so not even the last 4 characters are ever returned).
  - Shipwright derives `mode` (`test` or `live`) from the key prefix. Mixing a `test` publishable key with a `live` secret key (or vice versa) is rejected as *Not configured*.
  - The header badge clearly shows **Test mode: no real money** (`info`) or **Live mode: real payments** (`warning`).
- **Webhook address**: copy the endpoint URL shown in the **Webhook address** field (`https://<your-domain>/api/billing/stripe/webhook`, path `/api/billing/stripe/webhook`). In the Stripe Dashboard under **Developers → Webhooks**, add an endpoint pointing there and listen for:
  - `checkout.session.completed` (activates Maker/Studio subscriptions, credits `+500` on `$10` credit top-up packs, and sends `subscription_welcome` lifecycle emails)
  - `customer.subscription.updated` & `customer.subscription.deleted` (updates status, `cancel_at_period_end`, and `current_period_end`)
  - `invoice.payment_failed` (sets status to `past_due` and dispatches `payment_failed_dunning` email)
  Paste the endpoint's `whsec_...` signing secret into the Stripe card and save.
- **Test connection**: runs a harmless read (`GET /v1/balance`) against Stripe (`testStripe` in `src/lib/admin/serviceTests.ts`) and verifies key mode and connectivity.
- **Subscribers table**: visible to the platform administrator below the Stripe credentials card (`GET /api/admin/payments/subscribers`), listing up to 100 recent records from `billing_subscriptions` with subscriber email or `scopeKey`, plan (`maker` / `studio`), interval (`month` / `year`), subscription status (`active`, `trialing`, `past_due`, `canceled`), Stripe subscription ID (`sub_...`), and last update date.

## Funnel

Open **Admin, Funnel** (`/admin?tab=funnel`) to inspect first-party analytics stored solely in PostgreSQL (`site_events`, `src/lib/events/store.ts`):

- **Privacy defaults**: browsers sending Do Not Track (`DNT: 1`) or Global Privacy Control (`Sec-GPC: 1`), and known crawlers/bots, are excluded before storage. No IP addresses, user agents, or email strings are retained.
- **Date range & presets**: filter by any UTC date range up to 366 days (`From`, `To`, or **Last 7 / 30 / 90 days**).
- **Per day & By source tables**: tracks `FunnelCounts` per unique session `visit` (`Visits`, `Reached pricing`, `Started form`, `Sent form`, `Claimed place`) with conversion percentages, grouped by UTC day and by first-touch `Referrer` host and `utm_campaign`.
- **Checkout & teardown conversion panel**: reports distinct-visit conversion counts across `Teardown views` (`/builds/baggage-claims-pro-duo`), `Billing toggles` (Monthly/Annual switches), `Checkout starts`, `Checkout completes`, `Checkout cancels`, and the computed **Checkout completion rate** (`checkoutCompletes / checkoutStarts`).
- **Retention (`retentionDays`)**: under **Keep events**, enter an integer between `1` and `3650` (default `180`) and click **Save** (`PUT /api/admin/funnel`). Saving updates `events.retentionDays` and immediately purges older `site_events` rows.

## Email

Open **Admin, Email** (`/admin?tab=email`) to configure outbound transactional mail (`src/lib/admin/mail.ts`)—used for sign-up confirmations, invitations, password resets, two-step re-enrolment, lock alerts, sign-up notifications, and Stripe lifecycle emails (welcome, payment-failed dunning, Day-1 BOM, Day-7 slice):

- **Mail mode**: choose **No mail** (default: nothing is sent and no tokens/links are written to production logs) or **Send through an SMTP server** (`mode: "smtp"`).
- **SMTP settings (`eigenia.nl` or your mail relay)**:
  - **Sender name**: display name (e.g. `Shipwright`).
  - **Sender address**: authorized sender address (e.g. `noreply@eigenia.nl` or your `eigenia.nl` mailbox).
  - **Server**: SMTP hostname (for example `mail.eigenia.nl` or your SMTP host, no scheme or port).
  - **Security & Port**: `STARTTLS` (default port `587`), `TLS` (port `465`), or `None` (port `25`; allowed with a username only for `localhost`/`127.0.0.1`/`::1`).
  - **User name**: SMTP login username.
- **SMTP password**: save the server settings first, then enter the password in the **Mail server (SMTP)** credential card below. The password is write-only (`noLast4: true`) and bound to that exact `host:port` origin—changing the SMTP server automatically clears the stored password.
- **Testing SMTP**:
  - **Test connection** (on the SMTP credential card): connects, performs TLS/STARTTLS handshake, and authenticates without sending a message.
  - **Send a test message**: enter a recipient address (defaults to the configured sender address) and click **Send test message** to dispatch a real test email (`"Test message from Shipwright"`) and verify inbox delivery.
- **Notices to the owner**: set **Send sign-up requests to** (`notify.signupRequestsTo`, default `jim@eigenia.nl`) and **Send sign-in lock alerts to** (`notify.lockAlertsTo`, default `jim@eigenia.nl`). Clear either field to disable email notifications.

## Credentials

Open **Admin, All keys** (`/admin?tab=credentials`) to manage all provider secrets in one view (`src/lib/admin/providers.ts`):

- Providers: `ollama`, `lmstudio`, `openrouter`, `perplexity`, `amazon-sp`, `x`, `instagram`, `stripe`, `smtp`, `kokoro`, and `twinscan`.
- Secrets are never returned in full by any API endpoint. Most keys show at most their last 4 characters when 12+ characters long; high-sensitivity secrets (`stripe.webhookSecret`, `smtp.password`, `twinscan.sharedSecret`) never reveal even their last 4 characters.
- Credentials saved in Admin take precedence over environment variable fallbacks.
- **Host binding (`bound_origin`)**: model and SMTP secrets are bound to the origin (`scheme://host:port`) they were saved for and are never sent to another host.
- **TwinScan shared secret**: if `twinscan.sharedSecret` is not entered manually or set via `SHIPWRIGHT_SHARED_SECRET`, `ensureTwinscanSecret()` auto-generates a 256-bit hex secret in PostgreSQL on first use.

## Sales channels, AI models, Voice, Printers, and Services

- **Sales channels** (`/admin?tab=channels`): configure Amazon Selling Partner API (`refreshToken`, `clientId`, `clientSecret`), X OAuth 2.0 PKCE (`clientId`, `clientSecret`, optional `callbackUrl`, plus **Connect X account**), and Instagram (`accessToken`, `accountId`).
- **AI models** (`/admin?tab=models`): choose reasoning and embedding providers (`Ollama`, `LM Studio`, or `OpenRouter`), model names, and embedding vector dimensions (e.g. Qwen3 Embedding 8B at `4,096` dimensions). Changing embedding model or width requires confirming and re-indexing concepts (**Index the current concept**).
- **Voice & Voice-overs** (`/admin?tab=voice`, `/admin?tab=voiceovers`): configure TTS narration (`None`, `Kokoro`, or `OpenRouter`), audition voice takes, and publish audio cues for the `/welcome` film.
- **Printers** (`/admin?tab=printers`): add, enable/disable, edit, test, and remove printers across supported families (OctoPrint, Klipper/Moonraker, Prusa, Duet, Bambu Lab, Creality, Elegoo, File only), and override the **Slicer** URL (`SLICER_URL`).
- **Other services** (`/admin?tab=services`): configure `PLANNER_URL`, `SLICER_URL`, test the PostgreSQL connection, and inspect every environment variable Shipwright reads without revealing secrets.
- **Audit log** (`/admin?tab=audit`): append-only log (`audit_log`, protected by PostgreSQL triggers in migration `0026`) filterable by concept, action, and text, with JSONL export.
- **Access requests** (`/admin?tab=access`): review `/welcome` early-access and `/auth/sign-up` account requests (`New`, `Contacted`, `Declined`) and export CSV.

## Users, Workspaces, and Sign-in

### Sign-in (`/admin?tab=signin`)

Shipwright supports Better Auth multi-user accounts (`AUTH2`, `src/lib/auth2/`), enabled in production and persisted in `auth2_settings`:

- **Addresses**: **Address of this installation** (`auth2.baseUrl`) and **Other addresses it is opened at** (`auth2.trustedOrigins`, `https://` required except `localhost`). Changing addresses is guarded so an admin cannot lock themselves out.
- **Account rules**: configure invitation lifetime (`invites.expiryDays`, 1–30, default `7`), failed sign-in lock threshold (`signIn.maxFailures`, 3–20, default `7`), lock duration (`signIn.lockMinutes`, 5–1,440, default `15`, or until unlocked; platform admins auto-unlock after 15 minutes at most), password policy (minimum 8–64, default `12`, max `128`, upper/lower/digit/symbol, not email/name, not in bundled SecLists 3,000 common passwords), and whether self sign-up is open (`signUpOpen`, closed by default during early access).

### Switching to the new sign-in

On a fresh install with `AUTH2` off, `demo` / `demo` is active:

1. Start the stack (`docker compose up -d`).
2. Enable `AUTH2` inside the running environment: `docker compose exec web node scripts/sign-in.mjs on` (or `node scripts/sign-in.mjs on|off|status` on hosted environments).
3. Open the app to reach **Create the owner** (`/auth/first-run`).
4. Read the one-time set-up code printed to standard output (`docker compose logs web | grep 'set-up code'`) and create the initial platform administrator (e.g. `jim@eigenia.nl`).
5. Verify **Admin, Sign-in** and **Admin, Email**, then manage users and workspaces.

### Users (`/admin?tab=users`)

Platform administrators can search and filter accounts by role and state (`active`, `invited`, `disabled`, `locked`, `asked for a reset`) in pages of 25:

- **Add a person**: create by email invitation (or temporary password requiring change at `/auth/password/first`), optionally setting the platform administrator flag.
- **Account actions**: rename, change email, confirm email manually, promote/demote platform administrator (requires password step-up), enable/disable, unlock locked accounts, send password reset or set temporary password, require/reset/disable two-factor authentication (TOTP `/auth/re-enrol`), revoke all sessions, **View as this user** (timed impersonation up to `impersonation.minutes`, default 60, audited and displayed with a red banner), and delete (with exact-email confirmation).
- **Safety rails**: the last enabled platform administrator cannot be demoted, disabled, deleted, or have 2FA reset; administrators cannot disable or delete their own account.

### Workspaces (`/admin?tab=workspaces`)

Platform administrators can search, create, rename, and delete workspaces, and manage members (`Owner`, `Admin`, `Member`), transfer sole ownership, add users directly without an invitation, enforce workspace-wide two-step sign-in, or launch **View as** for a non-admin member.

## Failed sign-ins

1. **The lock**: after `7` consecutive failed passwords (`signIn.maxFailures`) for an email address, that address is locked for `15` minutes (`signIn.lockMinutes`). Unknown email addresses receive the identical response and timing so account existence cannot be enumerated. Each lock is written to **Audit log** and alerts `notify.lockAlertsTo` (up to 20 emails/hour). A browser with a prior signed-in cookie is exempt from locking out the owner.
2. **The growing wait**: after 3 failures from the same IP (or `/64` IPv6 prefix), waits double (`1s`, `2s`, `4s`, up to 15 minutes).

## Signing in (legacy single-account mode)

When `AUTH2` is off, a fresh database boots with `demo` / `demo`. Change the password in **Account** immediately (at least 8 characters, not `demo`). To reset a lost legacy password:

```bash
docker compose exec db psql -U c2r c2r -c "DELETE FROM users;"
docker compose restart web
```

### Behind a reverse proxy

Set `TRUST_PROXY=1` when running behind Nginx, Caddy, or Railway's edge proxy so rate limiting and event throttling read the client IP from `X-Forwarded-For` (`TRUSTED_PROXIES` can list intermediate proxy CIDRs such as `10.0.0.0/8` to skip from the right). Ensure the reverse proxy passes `X-Forwarded-Proto: https` and preserves the original `Host` header.

## Two database roles

Shipwright supports two PostgreSQL roles:

- **Owner role** (`DATABASE_URL`): runs migrations, seeds initial concepts, and manages auth tables (`auth2_settings`, `auth2_secrets`, `users`).
- **Request role** (`DATABASE_APP_URL`, e.g. `c2r_app` created with `PGAPPPASSWORD`): owns no tables, cannot read credential/auth secret tables directly, and can only append to `audit_log`. If `DATABASE_APP_URL` is omitted or equal to `DATABASE_URL`, requests use the owner role.

## Settings (`.env`)

`docker-compose.yml` supplies database defaults. All `.env` keys are optional overrides or fallbacks—values saved in **Admin** take precedence over environment variables:

| Setting | Purpose |
|---|---|
| `PGPASSWORD` | PostgreSQL superuser/owner password applied when initializing a fresh data volume (default `c2r`). |
| `PGAPPPASSWORD` | Password for the `c2r_app` request role created on first start (default `c2r_app`). |
| `DATABASE_URL` | Primary PostgreSQL connection URI for migrations and owner operations. |
| `DATABASE_APP_URL` | Optional restricted PostgreSQL connection URI for request-scoped queries. |
| `WEB_PORT` | Host port mapped to the web container (default `3000`). |
| `WEB_BIND` | Host interface binding (default `127.0.0.1`; set `0.0.0.0` only after securing passwords/HTTPS). |
| `PG_IMAGE` | PostgreSQL container image (default `pgvector/pgvector:0.8.7-pg19-trixie`). |
| `PG_SHARED_BUFFERS`, `PG_EFFECTIVE_CACHE_SIZE`, `PG_MAINTENANCE_WORK_MEM`, `PG_MAX_PARALLEL_MAINTENANCE_WORKERS`, `PG_WORK_MEM`, `PG_RANDOM_PAGE_COST`, `PG_SHM_SIZE` | PostgreSQL memory tuning for pgvector HNSW/binary index builds (defaults tuned for 4 GB+ Docker RAM; reduce for 2 GB hosts). |
| `AUTH2`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `AUTH2_TRUSTED_ORIGINS` | Optional environment overrides for multi-user Better Auth (`AUTH2=1` / `AUTH2=0` overrides `auth2.enabled` in PostgreSQL; `BETTER_AUTH_SECRET` must be >= 32 random chars). |
| `TRUST_PROXY`, `TRUSTED_PROXIES` | Reverse-proxy IP extraction (`TRUST_PROXY=1`, optional comma-separated CIDRs in `TRUSTED_PROXIES`). |
| `PLANNER_URL`, `SLICER_URL`, `ROUTE_PLANNER_SECONDS` | Planner and OrcaSlicer service URLs and wire-routing timeout (default `30` s). |
| `OPENROUTER_API_KEY` | Fallback API key for OpenRouter (used only with `https://openrouter.ai` when not set in Admin). |
| `PERPLEXITY_API_KEY`, `PERPLEXITY_BASE_URL` | Fallback Perplexity API key and optional base URL override (default `https://api.perplexity.ai`). |
| `PRINTER_KIND`, `PRINTER_URL`, `PRINTER_API_KEY` | Fallback 3D printer configuration (`octoprint` or `moonraker`) when none is saved in Admin, Printers. |
| `AMAZON_SP_REFRESH_TOKEN`, `AMAZON_SP_CLIENT_ID`, `AMAZON_SP_CLIENT_SECRET` | Fallback Amazon Selling Partner API credentials for Sales monitor. |
| `X_ACCESS_TOKEN` | Fallback X OAuth access token when none is saved in Admin, Sales channels. |
| `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_ACCOUNT_ID` | Fallback Instagram Graph API token and professional account ID. |
| `TWINSCAN_API_URL`, `SHIPWRIGHT_SHARED_SECRET`, `NEXT_PUBLIC_TWINSCAN_STUDIO_URL` | TwinScan Hardware Engine bridge URL, shared HS256/HMAC secret fallback, and browser Studio URL. Leave `TWINSCAN_API_URL` unset (when not falling back to `PLANNER_URL`) to run without external hardware bridge calls. |

## Install, backups, and updating

1. Copy `.env.example` to `.env` if needed, then run `docker compose up -d --build --wait`.
2. Back up PostgreSQL (all concepts, files, billing records, and audit logs live in Postgres):
   ```bash
   docker compose exec -T db pg_dump -U c2r c2r > backup.sql
   ```
3. Restore:
   ```bash
   docker compose exec -T db psql -U c2r c2r < backup.sql
   ```
4. Update:
   ```bash
   git pull
   docker compose up -d --build
   ```
   Migrations in `migrations/` run automatically in order on startup.
