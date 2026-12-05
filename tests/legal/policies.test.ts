import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  FORBIDDEN_LEGAL_WORDS,
  getLegalPolicy,
  LEGAL_POLICIES,
  LEGAL_POLICY_SLUGS,
  listLegalPolicies,
} from "@/lib/legal/policies";

function collectStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === "object") return Object.values(value).flatMap(collectStrings);
  return [];
}

describe("Shipwright legal policies", () => {
  it("defines valid slugs, paths, effective dates, and non-empty sections for all 3 policies", () => {
    const policies = listLegalPolicies();
    expect(policies.map((p) => p.slug)).toEqual(["terms", "privacy", "refunds"]);

    for (const slug of LEGAL_POLICY_SLUGS) {
      const policy = getLegalPolicy(slug);
      expect(policy).toEqual(LEGAL_POLICIES[slug]);
      expect(policy.slug).toBe(slug);
      expect(policy.path).toBe(`/legal/${slug}`);
      expect(policy.title.trim().length).toBeGreaterThan(0);
      expect(policy.description.trim().length).toBeGreaterThan(0);
      expect(policy.summary.trim().length).toBeGreaterThan(0);
      expect(policy.effectiveDate.trim().length).toBeGreaterThan(0);
      expect(policy.sections.length).toBeGreaterThan(0);

      for (const section of policy.sections) {
        expect(section.id.trim().length).toBeGreaterThan(0);
        expect(section.heading.trim().length).toBeGreaterThan(0);
        expect(section.paragraphs.length).toBeGreaterThan(0);
        for (const p of section.paragraphs) {
          expect(p.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("documents pricing, Stripe zero-card storage, first-party funnel counting, workspace isolation, and refunds", () => {
    const termsText = collectStrings(LEGAL_POLICIES.terms).join("\n");
    expect(termsText).toContain("Maker");
    expect(termsText).toContain("$20/mo | $192/yr");
    expect(termsText).toContain("Studio");
    expect(termsText).toContain("$40/mo | $384/yr");
    expect(termsText).toContain("$10 for +500 credits");
    expect(termsText).toContain("Stripe");
    expect(termsText).toContain("zero payment card numbers");
    expect(termsText.toLowerCase()).toContain("workspace isolation");

    const privacyText = collectStrings(LEGAL_POLICIES.privacy).join("\n");
    expect(privacyText.toLowerCase()).toContain("workspace isolation");
    expect(privacyText.toLowerCase()).toContain("first-party server-side funnel counting");
    expect(privacyText).toContain("DNT");
    expect(privacyText).toContain("Sec-GPC");
    expect(privacyText).toContain("zero third-party analytics");
    expect(privacyText).toContain("zero card numbers");

    const refundsText = collectStrings(LEGAL_POLICIES.refunds).join("\n");
    expect(refundsText).toContain("14 calendar days");
    expect(refundsText.toLowerCase()).toContain("unused");
    expect(refundsText).toContain("$10 for +500 credits");
    expect(refundsText).toContain("Stripe");
  });

  it.each(FORBIDDEN_LEGAL_WORDS)("keeps forbidden word %s out of all legal policies and UI files", (word) => {
    const policyCopy = collectStrings(LEGAL_POLICIES).join("\n").toLowerCase();
    expect(policyCopy).not.toContain(word);

    const uiFiles = [
      path.join("src", "components", "legal", "LegalPageShell.tsx"),
      path.join("src", "app", "legal", "terms", "page.tsx"),
      path.join("src", "app", "legal", "privacy", "page.tsx"),
      path.join("src", "app", "legal", "refunds", "page.tsx"),
    ];
    for (const file of uiFiles) {
      const content = readFileSync(file, "utf8").toLowerCase();
      expect(content, `${file} must not contain "${word}"`).not.toContain(word);
    }
  });
});
