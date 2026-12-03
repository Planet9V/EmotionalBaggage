import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQ,
  mockTx,
  mockLogEventIn,
  mockSessionFromRequest,
  mockAuth2Enabled,
} = vi.hoisted(() => ({
  mockQ: vi.fn(),
  mockTx: vi.fn(),
  mockLogEventIn: vi.fn(),
  mockSessionFromRequest: vi.fn(),
  mockAuth2Enabled: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  ITEM_COLS: "id, project_id, section, title, body, data, status, sort",
  q: mockQ,
  tx: mockTx,
  logEvent: vi.fn(),
  logEventIn: mockLogEventIn,
  toItem: (r: Record<string, unknown>) => r,
}));

vi.mock("@/lib/auth", () => ({
  sessionFromRequest: mockSessionFromRequest,
}));

vi.mock("@/lib/auth2/config", () => ({
  auth2Enabled: mockAuth2Enabled,
  SwitchUnavailable: class SwitchUnavailable extends Error {},
}));

import { DELETE } from "./route";

const VALID_SESSION = {
  sessionId: 1,
  userId: 1,
  username: "demo",
  usingDefaultPassword: false,
};

function makeCtx(fileId: string, id = "baggage-claims") {
  return { params: Promise.resolve({ id, fileId }) };
}

function makeDeleteRequest(fileId: string, id = "baggage-claims") {
  return new Request(`http://test.local/api/projects/${id}/assembly/videos/${fileId}`, {
    method: "DELETE",
    headers: {
      origin: "http://test.local",
      host: "test.local",
    },
  });
}

describe("DELETE /api/projects/[id]/assembly/videos/[fileId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth2Enabled.mockResolvedValue(false);
    mockSessionFromRequest.mockResolvedValue(VALID_SESSION);
    mockQ.mockResolvedValueOnce([
      { id: "baggage-claims", name: "Baggage Claims", one_liner: "Smart luggage tag" },
    ]);
  });

  it("rejects unauthenticated callers with 401", async () => {
    mockSessionFromRequest.mockResolvedValueOnce(null);
    const res = await DELETE(makeDeleteRequest("42"), makeCtx("42"));
    expect(res.status).toBe(401);
    expect(mockTx).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-5", "1.5", "42abc"])(
    "returns 400 for invalid positive integer fileId %s",
    async (badId) => {
      const res = await DELETE(makeDeleteRequest(badId), makeCtx(badId));
      expect(res.status).toBe(400);
      expect(mockTx).not.toHaveBeenCalled();
    }
  );

  it("returns 404 when the concept does not exist", async () => {
    mockQ.mockReset();
    mockQ.mockResolvedValueOnce([]);
    const res = await DELETE(makeDeleteRequest("42", "missing-project"), makeCtx("42", "missing-project"));
    expect(res.status).toBe(404);
    expect(mockTx).not.toHaveBeenCalled();
  });

  it("returns 404 when the file is missing or not an assembly-video owned by the project", async () => {
    const clientQuery = vi.fn().mockResolvedValueOnce({ rows: [] });
    mockTx.mockImplementationOnce(async (fn) => fn({ query: clientQuery }));

    const res = await DELETE(makeDeleteRequest("999"), makeCtx("999"));
    expect(res.status).toBe(404);
    expect(clientQuery).toHaveBeenCalledTimes(1);
    expect(clientQuery.mock.calls[0][0]).toContain("kind = 'assembly-video'");
    expect(clientQuery.mock.calls[0][1]).toEqual([999, "baggage-claims"]);
    expect(mockLogEventIn).not.toHaveBeenCalled();
  });

  it("cascades delete of video, linked manifest, concept/files rows, and logs audit event", async () => {
    const clientQuery = vi
      .fn()
      // 1. Lookup existing assembly-video
      .mockResolvedValueOnce({
        rows: [
          {
            id: "101",
            name: "baggage-claims-a-beginner.webm",
            meta: { unitId: "A", manifestFileId: 102 },
          },
        ],
      })
      // 2. Delete assembly-video row(s)
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      // 3. Delete linked unshared assembly-manifest row(s) RETURNING id
      .mockResolvedValueOnce({ rows: [{ id: "102" }], rowCount: 1 })
      // 4. Delete concept/files items pointing to fileId or manifestFileId
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    mockTx.mockImplementationOnce(async (fn) => fn({ query: clientQuery }));

    const res = await DELETE(makeDeleteRequest("101"), makeCtx("101"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      deletedFileId: 101,
      deletedManifestFileId: 102,
    });

    expect(clientQuery).toHaveBeenCalledTimes(4);
    expect(clientQuery.mock.calls[1][0]).toContain("DELETE FROM files");
    expect(clientQuery.mock.calls[1][1]).toEqual(["baggage-claims", [101]]);

    expect(clientQuery.mock.calls[2][0]).toContain("kind = 'assembly-manifest'");
    expect(clientQuery.mock.calls[2][1]).toEqual(["baggage-claims", [102]]);

    expect(clientQuery.mock.calls[3][0]).toContain("DELETE FROM items");
    expect(clientQuery.mock.calls[3][1]).toEqual(["baggage-claims", "concept/files", [101, 102]]);

    expect(mockLogEventIn).toHaveBeenCalledTimes(1);
    expect(mockLogEventIn.mock.calls[0][1]).toBe("baggage-claims");
    expect(mockLogEventIn.mock.calls[0][2]).toBe("assembly.video.deleted");
    expect(mockLogEventIn.mock.calls[0][4]).toMatchObject({
      fileId: 101,
      deletedFileId: 101,
      deletedManifestFileId: 102,
      fileName: "baggage-claims-a-beginner.webm",
      unitId: "A",
    });
  });

  it("handles videos without a manifestFileId cleanly", async () => {
    const clientQuery = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: "205",
            name: "baggage-claims-b-quick.mp4",
            meta: { unitId: "B", manifestFileId: null },
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    mockTx.mockImplementationOnce(async (fn) => fn({ query: clientQuery }));

    const res = await DELETE(makeDeleteRequest("205"), makeCtx("205"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      deletedFileId: 205,
      deletedManifestFileId: null,
    });

    expect(clientQuery).toHaveBeenCalledTimes(3);
    expect(clientQuery.mock.calls[2][1]).toEqual(["baggage-claims", "concept/files", [205]]);
  });
});
