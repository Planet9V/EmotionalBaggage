import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQ, mockConsumeCredits } = vi.hoisted(() => ({
  mockQ: vi.fn(),
  mockConsumeCredits: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ q: mockQ }));
vi.mock("@/lib/billing/subscriptions", () => ({
  consumeCredits: mockConsumeCredits,
}));
vi.mock("@/lib/billing/lifecycleEmail", () => ({
  sendLifecycleEmail: vi.fn().mockResolvedValue({ sent: true }),
}));

import { AGENT_REGISTRY } from "./registry";
import { executeAgentRun, updateAgentRunStatus } from "./runner";

describe("Dual-Fleet Agent Registry & Runner", () => {
  beforeEach(() => {
    mockQ.mockReset();
    mockConsumeCredits.mockReset();
  });

  it("defines 4 Internal DIY agents and 4 External Acquisition/Promotion HITL agents", () => {
    expect(AGENT_REGISTRY).toHaveLength(8);
    expect(AGENT_REGISTRY.filter((a) => a.fleet === "internal")).toHaveLength(4);
    expect(AGENT_REGISTRY.filter((a) => a.fleet === "growth")).toHaveLength(4);
    expect(AGENT_REGISTRY.every((a) => a.requiresApproval)).toBe(true);
  });

  it("blocks execution with HTTP 402 when monthly AI credits are exhausted", async () => {
    mockConsumeCredits.mockResolvedValueOnce({
      ok: false,
      summary: { scopeKey: "user:demo", planKey: "maker", periodYm: "2026-12", limit: 500, used: 498, remaining: 2 },
    });

    const res = await executeAgentRun({
      projectId: "baggage-claims",
      agentKey: "parts_supply_scout",
      scopeKey: "user:demo",
      planKey: "maker",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(402);
      expect(res.error).toContain("credit limit");
    }
    expect(mockQ).not.toHaveBeenCalled();
  });

  it("persists generated agent runs in draft status and supports HITL approval transitions", async () => {
    mockConsumeCredits.mockResolvedValueOnce({
      ok: true,
      summary: { scopeKey: "user:demo", planKey: "maker", periodYm: "2026-12", limit: 500, used: 8, remaining: 492 },
    });
    mockQ
      .mockResolvedValueOnce([
        { section: "design/bom", title: "XIAO ESP32-S3", status: "ok", data: { supplier: "SEEED", unitCost: 7.49 } },
        { section: "sales/channels", title: "Own site (Bundle Direct)", status: "planned", data: { price: 69 } },
      ])
      .mockResolvedValueOnce([
        {
          id: 42,
          project_id: "baggage-claims",
          fleet: "internal",
          agent_key: "parts_supply_scout",
          status: "draft",
          title: "Supply-Chain & Margin Scout (1 SKUs across 1 suppliers)",
          summary: "Scanned SEEED BOM lines",
          payload: { bomCount: 1 },
          credits_used: 8,
          created_at: "2026-12-04T18:00:00.000Z",
          updated_at: "2026-12-04T18:00:00.000Z",
        },
      ]);

    const created = await executeAgentRun({
      projectId: "baggage-claims",
      agentKey: "parts_supply_scout",
      scopeKey: "user:demo",
      planKey: "maker",
    });

    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.run.status).toBe("draft");
      expect(created.run.creditsUsed).toBe(8);
    }

    mockQ.mockResolvedValueOnce([
      {
        id: 42,
        project_id: "baggage-claims",
        fleet: "internal",
        agent_key: "parts_supply_scout",
        status: "approved",
        title: "Supply-Chain & Margin Scout (1 SKUs across 1 suppliers)",
        summary: "Scanned SEEED BOM lines",
        payload: { bomCount: 1 },
        credits_used: 8,
        created_at: "2026-12-04T18:00:00.000Z",
        updated_at: "2026-12-04T18:01:00.000Z",
      },
    ]);

    const approved = await updateAgentRunStatus(42, "approved");
    expect(approved?.run.status).toBe("approved");
  });
});
