/**
 * Typed legal policy definitions for Shipwright public legal pages (`/legal/terms`,
 * `/legal/privacy`, and `/legal/refunds`).
 */

/** Canonical URL slugs for Shipwright's public legal policy pages. */
export type LegalPolicySlug = "terms" | "privacy" | "refunds";

/**
 * One structured section within a Shipwright legal policy document.
 */
export interface LegalPolicySection {
  /** Anchor identifier for deep-linking to this section. */
  id: string;
  /** Section heading displayed on the legal page. */
  heading: string;
  /** Body paragraphs explaining the policy terms in plain language. */
  paragraphs: readonly string[];
  /** Optional bulleted list items for structured obligations or limits. */
  bullets?: readonly string[];
}

/**
 * Complete typed definition for a Shipwright public legal policy page.
 */
export interface LegalPolicy {
  /** Policy route slug under `/legal/`. */
  slug: LegalPolicySlug;
  /** Canonical site path for this policy. */
  path: `/legal/${LegalPolicySlug}`;
  /** Short navigation tab label. */
  navLabel: string;
  /** Page title used for headings and document metadata. */
  title: string;
  /** Concise meta description for search and social cards. */
  description: string;
  /** Effective date of the policy in ISO-like human-readable format. */
  effectiveDate: string;
  /** Lead summary shown under the page heading. */
  summary: string;
  /** Ordered policy sections rendered on the page. */
  sections: readonly LegalPolicySection[];
}

/** Ordered list of all supported legal policy slugs. */
export const LEGAL_POLICY_SLUGS: readonly LegalPolicySlug[] = ["terms", "privacy", "refunds"] as const;

/** Forbidden marketing/welcome terms that must never appear in public Shipwright legal copy. */
export const FORBIDDEN_LEGAL_WORDS = [
  "free",
  "faster",
  "demo",
  "github",
  "open source",
  "open-source",
  "self-host",
  "docker",
  "apache",
  "being built",
  "run it yourself",
  "request access",
] as const;

const EFFECTIVE_DATE = "December 1, 2026";

/**
 * Typed map of Shipwright's Terms of Service, Privacy Policy, and Refund Policy.
 */
export const LEGAL_POLICIES: Readonly<Record<LegalPolicySlug, LegalPolicy>> = {
  terms: {
    slug: "terms",
    path: "/legal/terms",
    navLabel: "Terms of Service",
    title: "Terms of Service",
    description:
      "Terms governing Shipwright subscriptions (Maker and Studio), AI Credit Top-Ups, Stripe billing, workspace isolation, and hardware engineering outputs.",
    effectiveDate: EFFECTIVE_DATE,
    summary:
      "These Terms of Service govern your use of Shipwright, the hosted hardware workbench operated on our platform.",
    sections: [
      {
        id: "service-scope",
        heading: "1. The Shipwright Service",
        paragraphs: [
          "Shipwright provides a hosted workbench for taking physical product ideas from Concept and Research through Design, Prototype, Production, Marketing, and Sales.",
          "Access to Shipwright requires an active account and a valid plan entitlement or early-access invitation. Accounts are provisioned on Shipwright-managed infrastructure.",
        ],
      },
      {
        id: "plans-and-pricing",
        heading: "2. Plans, Subscriptions, and AI Credit Top-Ups",
        paragraphs: [
          "Paid subscriptions and optional credit packs are billed in USD according to the plan you select at checkout:",
        ],
        bullets: [
          "Maker Plan ($20/mo | $192/yr): Built for individual makers and first-time founders, including 1 seat, up to 5 concepts, 500 monthly AI credits, 1,000 MB workspace storage, and 50 print jobs per month.",
          "Studio Plan ($40/mo | $384/yr): Built for small product firms, including up to 5 team seats, 25 concepts, 2,000 monthly AI credits, 10,000 MB workspace storage, and 250 print jobs per month.",
          "AI Credit Top-Ups ($10 for +500 credits): One-time credit packs that add +500 AI agent credits to your workspace balance when monthly plan allowances are exhausted.",
        ],
      },
      {
        id: "stripe-billing",
        heading: "3. Payment Processing via Stripe",
        paragraphs: [
          "All subscription charges and AI Credit Top-Ups are processed securely by Stripe. Shipwright stores zero payment card numbers, security codes, or bank account credentials on its servers.",
          "Subscriptions renew automatically at your chosen monthly or annual interval unless you cancel prior to the renewal date through the Stripe Billing Portal in Account settings.",
        ],
      },
      {
        id: "workspace-isolation",
        heading: "4. Workspace Isolation and Your Product Materials",
        paragraphs: [
          "Every concept, parts list, schematic, 3D enclosure model, sourcing record, and launch plan you create inside Shipwright lives within your isolated workspace.",
          "Shipwright enforces strict workspace isolation across database queries, file storage, and AI agent runs so unrelated customer workspaces cannot read or modify your product data.",
          "You retain your rights to the designs, hardware artifacts, and marketing copy you author or export from your workspace.",
        ],
      },
      {
        id: "engineering-responsibility",
        heading: "5. Engineering Checks and Responsible Use",
        paragraphs: [
          "Shipwright generates AI-assisted drafts, electrical checks, unit-cost tables, and compliance checklists as structured decision aids. Before placing supplier orders or selling hardware, you remain responsible for independently verifying physical safety, electrical ratings, regulatory compliance, and manufacturing tolerances.",
          "You agree not to misuse the platform to probe unauthorized accounts, circumvent workspace isolation, or disrupt service availability.",
        ],
      },
      {
        id: "cancellation-and-changes",
        heading: "6. Cancellation and Updates",
        paragraphs: [
          "You may cancel your subscription at any time via the Stripe Billing Portal. Upon cancellation, your workspace remains accessible through the end of the paid billing cycle. Refunds are governed by our Refund Policy.",
        ],
      },
    ],
  },
  privacy: {
    slug: "privacy",
    path: "/legal/privacy",
    navLabel: "Privacy Policy",
    title: "Privacy Policy",
    description:
      "How Shipwright protects workspace isolation, honors DNT and Sec-GPC with first-party server-side funnel counting, and processes payments via Stripe without storing card numbers.",
    effectiveDate: EFFECTIVE_DATE,
    summary:
      "Shipwright is built to keep your product ideas private, isolate workspace data, and measure public page visits strictly on our own servers without third-party trackers.",
    sections: [
      {
        id: "workspace-isolation",
        heading: "1. Workspace Isolation and Account Data",
        paragraphs: [
          "When you create an account, Shipwright stores the email address, salted password credential hash, session cookie (`c2r_session`), and workspace records required to run your projects.",
          "All concepts, bills of materials, schematics, enclosure files, and launch assets are scoped to your workspace. Strict workspace isolation prevents any other customer workspace from viewing or querying your projects.",
        ],
      },
      {
        id: "first-party-analytics",
        heading: "2. First-Party Server-Side Funnel Counting",
        paragraphs: [
          "Public pages on Shipwright measure visits, section views, and checkout funnel steps solely through first-party server-side funnel counting (`POST /api/events`) stored in Shipwright's own PostgreSQL database.",
          "We load zero third-party analytics scripts, zero advertising pixels, and zero cross-site tracking cookies. Nothing recorded by public page counting is sold or transmitted to external analytics vendors.",
        ],
        bullets: [
          "Do Not Track (DNT) and Global Privacy Control (Sec-GPC): Shipwright honors both DNT and Sec-GPC browser signals. When either signal is enabled, public funnel events are neither sent by the browser nor recorded by the server.",
          "No tracking cookies: Public visit counting uses a random per-tab identifier in browser `sessionStorage`, never a persistent tracking cookie.",
          "Email stripping and host-only referrers: Event detail payloads automatically strip email-like strings, omit query parameters from paths, and retain only the referrer hostname.",
        ],
      },
      {
        id: "stripe-payments",
        heading: "3. Payment Data and Stripe Processing",
        paragraphs: [
          "Paid plans—Maker ($20/mo | $192/yr), Studio ($40/mo | $384/yr), and AI Credit Top-Ups ($10 for +500 credits)—are billed through Stripe Checkout and the Stripe Billing Portal.",
          "Shipwright stores zero card numbers or sensitive cardholder data. Stripe handles payment collection directly and provides Shipwright only the customer, subscription, and checkout status identifiers needed to activate your plan or credit balance.",
        ],
      },
      {
        id: "ai-processing",
        heading: "4. AI Providers and Product Prompts",
        paragraphs: [
          "When you run an AI-assisted stage action inside your workspace, only the project context needed to complete that request is sent to the configured model provider. Workspace records are never published to public pages unless you explicitly export or publish them.",
        ],
      },
      {
        id: "retention-and-rights",
        heading: "5. Retention and Data Deletion",
        paragraphs: [
          "We retain account and workspace data while your workspace remains active, and we keep minimal billing references as required for tax and accounting compliance.",
          "You may request an export or deletion of your workspace and account records at any time from your account support channel.",
        ],
      },
    ],
  },
  refunds: {
    slug: "refunds",
    path: "/legal/refunds",
    navLabel: "Refund Policy",
    title: "Refund Policy",
    description:
      "Clear 14-day subscription and unused AI Credit Top-Up refund rules for Shipwright Maker ($20/mo | $192/yr), Studio ($40/mo | $384/yr), and $10 top-up packs.",
    effectiveDate: EFFECTIVE_DATE,
    summary:
      "Shipwright offers a straightforward 14-day refund window on initial subscriptions and unused AI Credit Top-Ups, processed back to your original payment method via Stripe.",
    sections: [
      {
        id: "subscription-refunds",
        heading: "1. 14-Day Subscription Refund Window",
        paragraphs: [
          "New subscriptions to Maker ($20/mo | $192/yr) and Studio ($40/mo | $384/yr) are eligible for a full refund if requested within 14 calendar days of the initial payment.",
          "After the initial 14-day window, you may cancel anytime in the Stripe Billing Portal so your subscription stops before the next monthly or annual renewal date. Access continues through the remainder of the already-paid period.",
        ],
      },
      {
        id: "credit-topup-refunds",
        heading: "2. AI Credit Top-Ups ($10 for +500 Credits)",
        paragraphs: [
          "Unused AI Credit Top-Up purchases ($10 for +500 credits) qualify for a full refund within 14 calendar days of the purchase date, provided zero credits from that top-up pack have been spent.",
          "Once any credit from a top-up pack has been consumed by an AI agent run or generation task, that top-up pack is non-refundable except in cases of duplicate billing or verified technical error.",
        ],
      },
      {
        id: "billing-errors",
        heading: "3. Duplicate Charges and Billing Errors",
        paragraphs: [
          "If you experience a duplicate charge, an unintended renewal caused by a billing portal error, or a failed top-up credit grant, contact support with your account email and Stripe checkout or invoice reference. Verified billing errors are refunded in full regardless of the 14-day window.",
        ],
      },
      {
        id: "refund-processing",
        heading: "4. How Refunds Are Issued",
        paragraphs: [
          "All refunds are issued through Stripe to the original payment method used at checkout. Because Shipwright stores zero card numbers, you never need to send card details when requesting a refund.",
          "Once approved, refunds are submitted to Stripe promptly and typically post to your card or bank statement within 5 to 10 business days depending on your financial institution.",
        ],
      },
    ],
  },
};

/**
 * Returns the legal policy definition for a given slug.
 *
 * @param slug - One of `"terms"`, `"privacy"`, or `"refunds"`.
 * @returns The matching typed `LegalPolicy` object.
 */
export function getLegalPolicy(slug: LegalPolicySlug): LegalPolicy {
  return LEGAL_POLICIES[slug];
}

/**
 * Returns all Shipwright legal policies in canonical navigation order.
 *
 * @returns Ordered array containing Terms of Service, Privacy Policy, and Refund Policy.
 */
export function listLegalPolicies(): LegalPolicy[] {
  return LEGAL_POLICY_SLUGS.map((slug) => LEGAL_POLICIES[slug]);
}
