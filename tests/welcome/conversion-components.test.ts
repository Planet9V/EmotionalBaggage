import { describe, expect, it } from "vitest";
import { AGENT_STRIP_COPY } from "@/components/welcome/AgentCapabilitiesStrip";
import { BLUEPRINT_PRESETS, generateBlueprintPreview } from "@/components/welcome/blueprintPreview";
import { CHECKOUT_RETURN_COPY } from "@/components/welcome/CheckoutReturnBanner";
import { PREVIEWER_COPY } from "@/components/welcome/ConceptPreviewer";
import { annualAmountFor, PLAN_LEGAL_DISCLOSURE } from "@/components/welcome/PlanCardsClient";
import { PRO_DUO_HERO_COPY } from "@/components/welcome/proDuoHeroData";
import { TOOL_STACK_ANCHOR_COPY } from "@/components/welcome/ToolStackAnchor";

const FORBIDDEN = [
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
];

function collectStrings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(collectStrings);
  if (v && typeof v === "object") return Object.values(v).flatMap(collectStrings);
  return [];
}

describe("Phase 2 conversion showcase & pricing helpers", () => {
  it("generates accurate presets and custom outlines in generateBlueprintPreview", () => {
    expect(BLUEPRINT_PRESETS.length).toBeGreaterThanOrEqual(4);
    const duo = generateBlueprintPreview("pro-duo");
    expect(duo.title).toContain("Baggage Claims Pro Duo");
    expect(duo.landedEstimate).toContain("$19.38");

    const custom = generateBlueprintPreview("Portable BLE Luggage Tracker with Voice Alerts");
    expect(custom.title).toContain("Portable BLE Luggage Tracker");
    expect(custom.boardProfile).toContain("XIAO");
    expect(custom.bomSummary).toContain("I2S");
  });

  it("calculates annual pricing savings cleanly (custom override or 20% off -> $192 Maker, $384 Studio)", () => {
    expect(annualAmountFor(20)).toBe(192);
    expect(annualAmountFor(40)).toBe(384);
    expect(annualAmountFor(20, 180)).toBe(180);
    expect(annualAmountFor(0)).toBeNull();
    expect(annualAmountFor(null)).toBeNull();
  });

  it.each(FORBIDDEN)("keeps forbidden word %s out of all Phase 2 conversion copy", (word) => {
    const allCopy = collectStrings([
      PRO_DUO_HERO_COPY,
      TOOL_STACK_ANCHOR_COPY,
      PREVIEWER_COPY,
      AGENT_STRIP_COPY,
      CHECKOUT_RETURN_COPY,
      PLAN_LEGAL_DISCLOSURE,
      BLUEPRINT_PRESETS,
      generateBlueprintPreview("custom sensor wearable audio box"),
    ])
      .join("\n")
      .toLowerCase();
    expect(allCopy).not.toContain(word);
  });

  it("exposes legal disclosure routes and copy without forbidden words in PlanCardsClient and CheckoutReturnBanner", () => {
    expect(PLAN_LEGAL_DISCLOSURE.prefix).toContain("Subscriptions renew automatically");
    expect(PLAN_LEGAL_DISCLOSURE.links.map((l) => ({ label: l.label, href: l.href }))).toEqual([
      { label: "Terms", href: "/legal/terms" },
      { label: "Privacy Policy", href: "/legal/privacy" },
      { label: "Refund Policy", href: "/legal/refunds" },
    ]);
    expect(CHECKOUT_RETURN_COPY.successTitle).toBeTruthy();
    expect(CHECKOUT_RETURN_COPY.cancelledNotice).toBeTruthy();

    const legalAndReturnText = collectStrings([PLAN_LEGAL_DISCLOSURE, CHECKOUT_RETURN_COPY])
      .join("\n")
      .toLowerCase();
    for (const word of FORBIDDEN) {
      expect(legalAndReturnText).not.toContain(word);
    }
  });
});
