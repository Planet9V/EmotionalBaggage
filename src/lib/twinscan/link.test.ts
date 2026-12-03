import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQ, mockGetSetting, mockSetSetting } = vi.hoisted(() => ({
  mockQ: vi.fn(),
  mockGetSetting: vi.fn(),
  mockSetSetting: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  q: mockQ,
}));

vi.mock("@/lib/settings", () => ({
  getSetting: mockGetSetting,
  setSetting: mockSetSetting,
}));

import {
  conceptHardwareLinkKey,
  getConceptHardwareLink,
  listConceptHardwareLinks,
  setConceptHardwareLink,
} from "./link";

describe("Hardware Studio Concept-to-TwinScan link helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes trimmed settings keys", () => {
    expect(conceptHardwareLinkKey("  baggage-claims ")).toBe("twinscan.conceptLink.baggage-claims");
  });

  it("returns null for empty concept IDs or unlinked records", async () => {
    expect(await getConceptHardwareLink("  ")).toBeNull();
    mockGetSetting.mockResolvedValueOnce({ twinscanProjectId: " " });
    expect(await getConceptHardwareLink("baggage-claims")).toBeNull();
  });

  it("normalizes getConceptHardwareLink and setConceptHardwareLink payloads", async () => {
    mockGetSetting.mockResolvedValueOnce({
      twinscanProjectId: " mb_unit_a ",
      familyId: "fam_duo",
      lastSyncedRev: 4,
      lastSyncedAt: "2026-12-02T12:00:00.000Z",
    });

    const got = await getConceptHardwareLink("baggage-claims");
    expect(got).toEqual({
      twinscanProjectId: "mb_unit_a",
      familyId: "fam_duo",
      lastSyncedRev: 4,
      lastSyncedAt: "2026-12-02T12:00:00.000Z",
      lastMaterializedSummary: null,
    });

    const saved = await setConceptHardwareLink("baggage-claims", {
      twinscanProjectId: " mb_unit_a ",
      familyId: "fam_duo",
      lastSyncedRev: 5,
    });
    expect(mockSetSetting).toHaveBeenCalledWith("twinscan.conceptLink.baggage-claims", {
      twinscanProjectId: "mb_unit_a",
      familyId: "fam_duo",
      lastSyncedRev: 5,
      lastSyncedAt: null,
      lastMaterializedSummary: null,
    });
    expect(saved.lastSyncedRev).toBe(5);
  });

  it("builds twinscanProjectId -> shipwrightProjectId map from Postgres settings", async () => {
    mockQ.mockResolvedValueOnce([
      { key: "twinscan.conceptLink.baggage-claims", value: { twinscanProjectId: " mb_unit_a " } },
      { key: "twinscan.conceptLink.baggage-tag-sidekick", value: { twinscanProjectId: "mb_unit_b" } },
      { key: "twinscan.conceptLink.empty", value: { twinscanProjectId: "" } },
      { key: "unrelated.key", value: { twinscanProjectId: "mb_ignored" } },
    ]);

    const map = await listConceptHardwareLinks();
    expect(mockQ).toHaveBeenCalledWith(
      "SELECT key, value FROM settings WHERE key LIKE $1",
      ["twinscan.conceptLink.%"]
    );
    expect(map).toEqual({
      mb_unit_a: "baggage-claims",
      mb_unit_b: "baggage-tag-sidekick",
    });
  });
});
