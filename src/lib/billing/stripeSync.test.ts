import { afterEach, describe, expect, it, vi } from "vitest";
import { builtInCatalogue } from "@/lib/admin/planSchema";
import type { ActiveStripeSettings } from "./stripeClient";
import { syncCatalogueToStripe } from "./stripeSync";

const SETTINGS: ActiveStripeSettings = {
  configured: true,
  mode: "test",
  publishableKey: "pk_test_123",
  secretKey: "sk_test_123",
  webhookSecret: "whsec_test",
  apiBase: "https://api.stripe.com",
};

describe("syncCatalogueToStripe", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates missing Stripe Products and Monthly/Annual Prices cleanly and links IDs back", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // GET /products
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      // GET /prices
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      // POST /products (maker)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "prod_maker", name: "Shipwright Maker", active: true, metadata: { shipwright_plan_key: "maker" } }), { status: 200 }))
      // POST /prices (maker monthly $20)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "price_maker_mo", product: "prod_maker", active: true, currency: "usd", unit_amount: 2000, recurring: { interval: "month" } }), { status: 200 }))
      // POST /prices (maker yearly $192)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "price_maker_yr", product: "prod_maker", active: true, currency: "usd", unit_amount: 19200, recurring: { interval: "year" } }), { status: 200 }))
      // POST /products (studio)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "prod_studio", name: "Shipwright Studio", active: true, metadata: { shipwright_plan_key: "studio" } }), { status: 200 }))
      // POST /prices (studio monthly $40)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "price_studio_mo", product: "prod_studio", active: true, currency: "usd", unit_amount: 4000, recurring: { interval: "month" } }), { status: 200 }))
      // POST /prices (studio yearly $384)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "price_studio_yr", product: "prod_studio", active: true, currency: "usd", unit_amount: 38400, recurring: { interval: "year" } }), { status: 200 }));

    const { catalogue, synced } = await syncCatalogueToStripe(SETTINGS, builtInCatalogue(), fetchMock);
    expect(synced).toHaveLength(2);
    expect(catalogue.tiers[0]!.stripePriceMonthly).toBe("price_maker_mo");
    expect(catalogue.tiers[0]!.stripePriceYearly).toBe("price_maker_yr");
    expect(catalogue.tiers[1]!.stripePriceMonthly).toBe("price_studio_mo");
    expect(catalogue.tiers[1]!.stripePriceYearly).toBe("price_studio_yr");
    expect(synced.every((s) => s.created)).toBe(true);
  });

  it("reuses existing matching Stripe Products and Prices idempotently without duplicating", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { id: "prod_maker", name: "Shipwright Maker", active: true, metadata: { shipwright_plan_key: "maker" } },
              { id: "prod_studio", name: "Shipwright Studio", active: true, metadata: { shipwright_plan_key: "studio" } },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { id: "price_m_mo", product: "prod_maker", active: true, currency: "usd", unit_amount: 2000, recurring: { interval: "month" } },
              { id: "price_m_yr", product: "prod_maker", active: true, currency: "usd", unit_amount: 19200, recurring: { interval: "year" } },
              { id: "price_s_mo", product: "prod_studio", active: true, currency: "usd", unit_amount: 4000, recurring: { interval: "month" } },
              { id: "price_s_yr", product: "prod_studio", active: true, currency: "usd", unit_amount: 38400, recurring: { interval: "year" } },
            ],
          }),
          { status: 200 }
        )
      );

    const { catalogue, synced } = await syncCatalogueToStripe(SETTINGS, builtInCatalogue(), fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(synced.every((s) => !s.created)).toBe(true);
    expect(catalogue.tiers[0]!.stripePriceMonthly).toBe("price_m_mo");
    expect(catalogue.tiers[1]!.stripePriceYearly).toBe("price_s_yr");
  });
});
