import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQ, mockClient } = vi.hoisted(() => {
  const qFn = vi.fn();
  const cObj = { query: vi.fn() };
  return { mockQ: qFn, mockClient: cObj };
});

vi.mock("@/lib/db", () => ({
  q: mockQ,
  tx: async <T>(fn: (c: typeof mockClient) => Promise<T>) => fn(mockClient),
}));

vi.mock("@/lib/admin/plans", () => ({
  getPlanCatalogue: async () => ({
    catalogue: {
      showPrices: true,
      tiers: [
        {
          key: "maker",
          name: "Maker",
          limits: { aiCreditsPerMonth: 500, concepts: 5, members: 1, storageMb: 500, printJobsPerMonth: 50 },
        },
        {
          key: "studio",
          name: "Studio",
          limits: { aiCreditsPerMonth: 2000, concepts: null, members: 5, storageMb: 5000, printJobsPerMonth: null },
        },
      ],
    },
    source: "built-in",
  }),
}));

import { buildLifecycleEmail } from "./lifecycleEmail";
import { claimStripeWebhookEvent, consumeCredits, currentPeriodYm, getCreditSummary, grantBonusCredits } from "./subscriptions";

describe("billing subscriptions & credit metering", () => {
  beforeEach(() => {
    mockQ.mockReset();
    mockClient.query.mockReset();
  });

  it("enforces monthly AI credit limits atomically in consumeCredits", async () => {
    mockClient.query
      .mockResolvedValueOnce({ rows: [] }) // advisory lock
      .mockResolvedValueOnce({ rows: [{ used: 490 }] }) // already used 490 of 500
      .mockResolvedValueOnce({ rows: [] });

    const blocked = await consumeCredits("user:demo", "maker", 20, "Run BOM Scout", "parts_supply_scout");
    expect(blocked.ok).toBe(false);
    expect(blocked.summary.remaining).toBe(10);

    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({ rows: [] }) // advisory lock
      .mockResolvedValueOnce({ rows: [{ used: 450 }] })
      .mockResolvedValueOnce({ rows: [] });

    const ok = await consumeCredits("user:demo", "maker", 25, "Run BOM Scout", "parts_supply_scout");
    expect(ok.ok).toBe(true);
    expect(ok.summary.used).toBe(475);
    expect(ok.summary.remaining).toBe(25);
  });

  it("reports remaining credits for current UTC month", async () => {
    mockQ.mockResolvedValueOnce([{ used: 120 }]);
    const summary = await getCreditSummary("user:demo", "studio");
    expect(summary.periodYm).toBe(currentPeriodYm());
    expect(summary.limit).toBe(2000);
    expect(summary.used).toBe(120);
    expect(summary.remaining).toBe(1880);
  });

  it("records bonus credits and counts them toward effective monthly balance", async () => {
    mockQ.mockResolvedValueOnce([]).mockResolvedValueOnce([{ used: 490, bonus: 500 }]);
    const added = await grantBonusCredits("user:demo", 500, "Stripe AI Credit Top-Up (+500)");
    expect(added).toBe(500);
    const summary = await getCreditSummary("user:demo", "maker");
    expect(summary.limit).toBe(1000);
    expect(summary.used).toBe(490);
    expect(summary.remaining).toBe(510);
  });

  it("deduplicates Stripe webhook event IDs", async () => {
    mockQ.mockResolvedValueOnce([{ event_id: "evt_abc" }]).mockResolvedValueOnce([]);
    expect(await claimStripeWebhookEvent("evt_abc", "checkout.session.completed", { ok: true })).toBe(true);
    expect(await claimStripeWebhookEvent("evt_abc", "checkout.session.completed", { ok: true })).toBe(false);
  });

  it("builds HTML and plain-text lifecycle emails cleanly", () => {
    const welcome = buildLifecycleEmail("maker@example.com", "subscription_welcome", {
      planName: "Maker",
      intervalLabel: "annual",
    });
    expect(welcome.subject).toContain("Maker");
    expect(welcome.html).toContain("Open Hardware Studio");
    expect(welcome.text).toContain("annual");

    const dunning = buildLifecycleEmail("maker@example.com", "payment_failed_dunning");
    expect(dunning.subject).toContain("payment method");
  });
});
