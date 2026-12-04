/**
 * Transactional and SaaS lifecycle email builder & dispatcher backed by Shipwright's SMTP MailSender.
 */
import { currentMailSender, type MailMessage } from "@/lib/auth2/mail";
import { esc } from "@/lib/html";

export type LifecycleEmailKind =
  | "subscription_welcome"
  | "payment_failed_dunning"
  | "day1_first_bom"
  | "day7_first_slice";

export type LifecycleEmailContext = {
  planName?: string;
  intervalLabel?: string;
  projectUrl?: string;
  billingPortalUrl?: string;
};

/**
 * Builds plain-text and HTML content for a Shipwright lifecycle email without external dependencies.
 *
 * Args:
 *   to: Destination subscriber email address.
 *   kind: Lifecycle trigger template identifier.
 *   ctx: Personalization values (`planName`, `intervalLabel`, `projectUrl`, `billingPortalUrl`).
 *
 * Returns:
 *   Complete MailMessage ready for SMTP dispatch.
 */
export function buildLifecycleEmail(
  to: string,
  kind: LifecycleEmailKind,
  ctx: LifecycleEmailContext = {}
): MailMessage {
  const plan = ctx.planName ?? "Maker";
  const projectUrl = ctx.projectUrl ?? "https://emotionalbaggage-production.up.railway.app/s/design/studio?p=baggage-claims";
  const portalUrl = ctx.billingPortalUrl ?? "https://emotionalbaggage-production.up.railway.app/agents";

  const copy: Record<LifecycleEmailKind, { subject: string; headline: string; body: string[]; ctaLabel: string; ctaUrl: string }> = {
    subscription_welcome: {
      subject: `Welcome to Shipwright ${plan} — your hardware workbench is active`,
      headline: `Your ${plan} subscription (${ctx.intervalLabel ?? "monthly"}) is live`,
      body: [
        "Open the Baggage Claims Pro Duo showcase to explore paired schematics, zero-ERC wiring, 7 CSG CAD views, and landed unit economics.",
        "Start by cloning Pro Duo or opening Drafts to generate your own Concept-to-Realization hardware envelope.",
      ],
      ctaLabel: "Open Hardware Studio",
      ctaUrl: projectUrl,
    },
    payment_failed_dunning: {
      subject: "Action needed: update your Shipwright payment method",
      headline: "Your recent subscription renewal did not clear",
      body: [
        "Your concepts, BOMs, and CAD files remain untouched in your workspace.",
        "Update your card in Stripe Billing Portal so monthly AI agent credits stay active.",
      ],
      ctaLabel: "Update payment method",
      ctaUrl: portalUrl,
    },
    day1_first_bom: {
      subject: "Day 1 checklist: generate your 0-ERC wiring & BOM price breaks",
      headline: "Turn your parts list into a verified Envelope v2",
      body: [
        "Run the Parts & Supply-Chain Scout inside /agents to check distributor price breaks across qty 1, 25, 100, and 1,000.",
        "Sync Envelope v2 in Hardware Studio once to update BOM, Sourcing, Wiring, and Enclosure together.",
      ],
      ctaLabel: "Launch Parts Scout",
      ctaUrl: portalUrl,
    },
    day7_first_slice: {
      subject: "Day 7 milestone: prepare your first .3mf print & assembly guide",
      headline: "Check wall thickness, Snapmaker plate fit, and compliance",
      body: [
        "Run the DFM & Assembly Coach inside /agents before exporting your first printable .3mf pack.",
        "Generate step-by-step wiring narration clips directly from Virtual Assembly Studio.",
      ],
      ctaLabel: "Open Print & Assembly Coach",
      ctaUrl: portalUrl,
    },
  };

  const spec = copy[kind];
  const text = `${spec.headline}\n\n${spec.body.join("\n\n")}\n\n${spec.ctaLabel}: ${spec.ctaUrl}\n`;
  const html = `<!doctype html>
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.55; color: #18181b; max-width: 560px; margin: 24px auto; padding: 0 16px;">
    <h1 style="font-size: 20px; margin-bottom: 12px;">${esc(spec.headline)}</h1>
    ${spec.body.map((p) => `<p style="margin: 0 0 12px; color: #3f3f46;">${esc(p)}</p>`).join("\n    ")}
    <p style="margin-top: 20px;">
      <a href="${esc(spec.ctaUrl)}" style="display: inline-block; background: #d45512; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 8px;">${esc(spec.ctaLabel)}</a>
    </p>
  </body>
</html>`;

  return { to, subject: spec.subject, text, html };
}

/**
 * Dispatches a lifecycle email through Shipwright's configured mail sender (`Admin -> Email`),
 * catching and logging any delivery errors to `stderr` so billing webhooks never fail on SMTP outages.
 *
 * Args:
 *   to: Subscriber email address.
 *   kind: Lifecycle template identifier.
 *   ctx: Optional template personalization values.
 *
 * Returns:
 *   `{ sent: true }` if dispatched, `{ sent: false, reason }` otherwise.
 */
export async function sendLifecycleEmail(
  to: string,
  kind: LifecycleEmailKind,
  ctx: LifecycleEmailContext = {}
): Promise<{ sent: boolean; reason?: string }> {
  try {
    const sender = await currentMailSender();
    if (!sender) {
      return { sent: false, reason: "SMTP mail server not configured in Admin -> Email." };
    }
    const msg = buildLifecycleEmail(to, kind, ctx);
    await sender.send(msg);
    return { sent: true };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[lifecycleEmail] failed sending ${kind} to ${to}: ${reason}`);
    return { sent: false, reason };
  }
}
