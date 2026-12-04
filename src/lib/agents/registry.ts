/**
 * Canonical registry of Shipwright's Dual-Fleet Agents:
 * - Fleet B (`internal`): 4 DIY hardware engineering & manufacturing agents
 * - Fleet A (`growth`): 4 customer acquisition, promotion & revenue agents (HITL approval gated)
 */

export type AgentFleet = "internal" | "growth";

export type AgentKey =
  | "concept_envelope_architect"
  | "parts_supply_scout"
  | "dfm_assembly_coach"
  | "compliance_launch_agent"
  | "showcase_video_clip_agent"
  | "programmatic_seo_agent"
  | "lifecycle_email_concierge"
  | "funnel_revenue_analyst";

export type AgentDefinition = {
  key: AgentKey;
  fleet: AgentFleet;
  name: string;
  tagline: string;
  credits: number;
  requiresApproval: boolean;
  outputs: string[];
};

export const AGENT_REGISTRY: readonly AgentDefinition[] = [
  {
    key: "concept_envelope_architect",
    fleet: "internal",
    name: "Concept-to-Envelope Architect",
    tagline: "Audits requirements, BOM reference designators, ERC wiring coverage, and enclosure coupling.",
    credits: 10,
    requiresApproval: true,
    outputs: ["Requirement-to-Part coverage map", "ERC & pin-bus health check", "Envelope v2 sync readiness"],
  },
  {
    key: "parts_supply_scout",
    fleet: "internal",
    name: "Parts & Supply-Chain Scout",
    tagline: "Inspects distributor SKUs, quantity price breaks, single-source risks, and bundle margin.",
    credits: 8,
    requiresApproval: true,
    outputs: ["Landed BOM roll-up across qty tiers", "Supplier spread audit", "Bundle MSRP margin check"],
  },
  {
    key: "dfm_assembly_coach",
    fleet: "internal",
    name: "DFM, Print & Assembly Coach",
    tagline: "Reviews enclosure wall specs, Snapmaker U1 .3mf print readiness, and Virtual Assembly sequence.",
    credits: 10,
    requiresApproval: true,
    outputs: ["Multi-material .3mf bed check", "Fastener & wall clearance notes", "Assembly step verification"],
  },
  {
    key: "compliance_launch_agent",
    fleet: "internal",
    name: "Compliance & Launch Agent",
    tagline: "Cross-checks FCC/FAA/UL 4200A/RoHS dossiers against proof-backed Amazon & Kickstarter copy.",
    credits: 8,
    requiresApproval: true,
    outputs: ["Regulatory readiness summary", "Listing proof-gap flags", "Pre-shipment safety checklist"],
  },
  {
    key: "showcase_video_clip_agent",
    fleet: "growth",
    name: "Showcase Video Clip Agent",
    tagline: "Turns Virtual Assembly cues and Unit A/B banter into Shorts, Reels, and X demo hooks.",
    credits: 6,
    requiresApproval: true,
    outputs: ["30-sec Shorts/Reels storyboard", "Hook captions from real unit specs", "Call-to-action overlay"],
  },
  {
    key: "programmatic_seo_agent",
    fleet: "growth",
    name: "Programmatic SEO Teardown Agent",
    tagline: "Compiles structured /builds/[slug] teardowns with BOM receipts and technical search metadata.",
    credits: 6,
    requiresApproval: true,
    outputs: ["Teardown page brief", "Schema & keyword targets", "Internal link map to /welcome#pricing"],
  },
  {
    key: "lifecycle_email_concierge",
    fleet: "growth",
    name: "Lifecycle Email Concierge",
    tagline: "Drafts activation & recovery messages wired to Stripe billing and Day-1 / Day-7 maker milestones.",
    credits: 5,
    requiresApproval: true,
    outputs: ["Subject & preheader options", "Actionable hardware checklist body", "SMTP dispatch payload"],
  },
  {
    key: "funnel_revenue_analyst",
    fleet: "growth",
    name: "Funnel & Revenue Analyst",
    tagline: "Reviews /welcome block conversion, Founding-50 seats, active subscriptions, and upgrade triggers.",
    credits: 5,
    requiresApproval: true,
    outputs: ["Conversion funnel digest", "Subscription & seat snapshot", "Highest-leverage CRO next experiment"],
  },
] as const;

export function getAgentDefinition(key: string): AgentDefinition | null {
  return AGENT_REGISTRY.find((agent) => agent.key === key) ?? null;
}
