import { createHmac } from "node:crypto";
import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createStripeSdkClient,
  encodeStripeForm,
  stripeApiRequest,
  verifyStripeWebhookSignature,
  type ActiveStripeSettings,
} from "./stripeClient";

const TEST_SETTINGS: ActiveStripeSettings = {
  configured: true,
  mode: "test",
  publishableKey: "pk_test_12345",
  secretKey: "sk_test_12345",
  webhookSecret: "whsec_test_secret",
  apiBase: "https://api.stripe.com",
};

describe("stripeClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("verifies valid Stripe webhook signatures and rejects tampered or expired payloads", () => {
    const secret = "whsec_unit_test_secret";
    const payload = JSON.stringify({ id: "evt_123", type: "checkout.session.completed" });
    const now = 1_800_000_000;
    const digest = createHmac("sha256", secret).update(`${now}.${payload}`).digest("hex");
    const header = `t=${now},v1=${digest}`;

    expect(verifyStripeWebhookSignature(payload, header, secret, 300, now + 10)).toBe(true);
    expect(verifyStripeWebhookSignature(`${payload} `, header, secret, 300, now + 10)).toBe(false);
    expect(verifyStripeWebhookSignature(payload, header, secret, 300, now + 900)).toBe(false);
    expect(verifyStripeWebhookSignature(payload, null, secret, 300, now)).toBe(false);
  });

  it("serializes nested objects and line_items arrays into Stripe form syntax", () => {
    const form = encodeStripeForm({
      mode: "subscription",
      line_items: [{ price_data: { currency: "usd", unit_amount: 19200, recurring: { interval: "year" } }, quantity: 1 }],
      metadata: { planKey: "maker" },
    });
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("line_items[0][price_data][currency]")).toBe("usd");
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("19200");
    expect(form.get("line_items[0][price_data][recurring][interval]")).toBe("year");
    expect(form.get("line_items[0][quantity]")).toBe("1");
    expect(form.get("metadata[planKey]")).toBe("maker");
  });

  it("retries transient 5xx Stripe API failures up to 3 times and logs errors to stderr", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Overloaded" } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Rate limit" } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "cs_ok", url: "https://checkout.stripe.com/ok" }), { status: 200 }));

    const result = await stripeApiRequest<{ id: string; url: string }>(TEST_SETTINGS, "POST", "/checkout/sessions", { mode: "subscription" }, fetchMock);
    expect(result.id).toBe("cs_ok");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(errSpy).toHaveBeenCalledTimes(2);
  });

  it("creates an official Stripe SDK client with default and custom apiBase routing", () => {
    const defaultClient = createStripeSdkClient(TEST_SETTINGS);
    expect(defaultClient).toBeInstanceOf(Stripe);
    const defaultApi = (defaultClient as unknown as { _api: { host: string; protocol: string; port: string | number } })._api;
    expect(defaultApi.host).toBe("api.stripe.com");
    expect(defaultApi.protocol).toBe("https");
    expect(String(defaultApi.port)).toBe("443");

    const localClient = createStripeSdkClient({
      ...TEST_SETTINGS,
      apiBase: "http://127.0.0.1:4123",
    });
    expect(localClient).toBeInstanceOf(Stripe);
    const localApi = (localClient as unknown as { _api: { host: string; protocol: string; port: string | number } })._api;
    expect(localApi.host).toBe("127.0.0.1");
    expect(localApi.protocol).toBe("http");
    expect(Number(localApi.port)).toBe(4123);
  });

  it("delegates webhook verification to the official Stripe SDK when nowSeconds is omitted", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const secret = "whsec_official_sdk_secret";
    const payload = JSON.stringify({ id: "evt_sdk_123", type: "checkout.session.completed" });
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });

    expect(verifyStripeWebhookSignature(payload, header, secret)).toBe(true);
    expect(verifyStripeWebhookSignature(`${payload} `, header, secret)).toBe(false);
    expect(verifyStripeWebhookSignature(payload, header, "whsec_wrong_secret")).toBe(false);
    expect(verifyStripeWebhookSignature(payload, null, secret)).toBe(false);

    const expiredHeader = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret,
      timestamp: Math.floor(Date.now() / 1000) - 900,
    });
    expect(verifyStripeWebhookSignature(payload, expiredHeader, secret, 300)).toBe(false);
    expect(errSpy).toHaveBeenCalled();
  });
});
