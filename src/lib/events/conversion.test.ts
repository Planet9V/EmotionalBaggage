import { describe, expect, it } from "vitest";
import {
  checkoutCompletionRate,
  cleanDetail,
  conversionRate,
  EMPTY_CONVERSION_COUNTS,
  EVENT_NAMES,
  EventBody,
  formatConversionRate,
} from "./shared";

const VALID_VISIT = "visitAAAA1111bbbb";
const NEW_CONVERSION_EVENTS = [
  "billing_toggle",
  "checkout_start",
  "checkout_complete",
  "checkout_cancel",
  "teardown_view",
] as const;

describe("conversion event schema & privacy", () => {
  it("exports and accepts all 5 new conversion event names in EventBody", () => {
    for (const event of NEW_CONVERSION_EVENTS) {
      expect(EVENT_NAMES).toContain(event);
      const parsed = EventBody.safeParse({
        event,
        path: "/welcome",
        section: "pricing",
        visit: VALID_VISIT,
        detail: { interval: "annual", slug: "baggage-claims-pro-duo" },
      });
      expect(parsed.success, event).toBe(true);
    }
  });

  it("rejects unlisted 'purchase' event name", () => {
    expect(EVENT_NAMES).not.toContain("purchase");
    const parsed = EventBody.safeParse({
      event: "purchase",
      path: "/welcome",
      section: "pricing",
      visit: VALID_VISIT,
    });
    expect(parsed.success).toBe(false);
  });

  it("strips email strings from event details while preserving safe metadata", () => {
    const cleaned = cleanDetail(
      {
        plan: "maker",
        interval: "annual",
        note: "reach out at founder@example.test",
        rawEmail: "ada@shipwright.test",
        referrer: "https://news.example.com/post?id=1",
        count: 2,
        ok: true,
      },
      "shipwright.local"
    );
    expect(cleaned).toEqual({
      plan: "maker",
      interval: "annual",
      referrer: "news.example.com",
      count: 2,
      ok: true,
    });
  });
});

describe("conversion rate helpers", () => {
  it("computes conversionRate and returns null when denominator is zero or negative", () => {
    expect(conversionRate(3, 12)).toBe(25);
    expect(conversionRate(0, 10)).toBe(0);
    expect(conversionRate(1, 0)).toBeNull();
    expect(conversionRate(1, -5)).toBeNull();
    expect(conversionRate(-1, 5)).toBeNull();
  });

  it("computes checkoutCompletionRate from ConversionCounts", () => {
    expect(checkoutCompletionRate(EMPTY_CONVERSION_COUNTS)).toBeNull();
    expect(
      checkoutCompletionRate({
        ...EMPTY_CONVERSION_COUNTS,
        checkoutStarts: 8,
        checkoutCompletes: 3,
      })
    ).toBeCloseTo(37.5);
  });

  it("formats conversion rates cleanly with one decimal or en-dash fallback", () => {
    expect(formatConversionRate(0, 0)).toBe("–");
    expect(formatConversionRate(1, 3)).toBe("33.3%");
    expect(formatConversionRate(5, 10)).toBe("50.0%");
  });
});
