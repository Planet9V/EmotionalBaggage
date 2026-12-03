import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQ, mockTx, mockLogEventIn, mockSessionFromRequest, mockAuth2Enabled } = vi.hoisted(() => ({
  mockQ: vi.fn(),
  mockTx: vi.fn(),
  mockLogEventIn: vi.fn(),
  mockSessionFromRequest: vi.fn(),
  mockAuth2Enabled: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  q: mockQ,
  tx: mockTx,
  logEventIn: mockLogEventIn,
}));

vi.mock("@/lib/auth", () => ({
  sessionFromRequest: mockSessionFromRequest,
}));

vi.mock("@/lib/auth2/config", () => ({
  auth2Enabled: mockAuth2Enabled,
  SwitchUnavailable: class SwitchUnavailable extends Error {},
}));

import { DELETE, GET } from "./route";

type StoredFileRow = {
  name: string;
  mime: string;
  bytes: Buffer;
  sha256: string;
};

const VALID_SESSION = {
  sessionId: 1,
  userId: 1,
  username: "demo",
  usingDefaultPassword: false,
};

function makeBytes(length: number): Buffer {
  const buf = Buffer.alloc(length);
  for (let i = 0; i < length; i++) {
    buf[i] = i % 256;
  }
  return buf;
}

function makeFileRow(overrides: Partial<StoredFileRow> = {}): StoredFileRow {
  return {
    name: "assembly-step.webm",
    mime: "video/webm;codecs=vp9,opus",
    bytes: makeBytes(256),
    sha256: "abc123deadbeef0000",
    ...overrides,
  };
}

function makeCtx(id = "42") {
  return { params: Promise.resolve({ id }) };
}

function makeRequest(path = "/api/files/42", headers: Record<string, string> = {}) {
  return new Request(`http://test.local${path}`, {
    method: "GET",
    headers,
  });
}

describe("GET /api/files/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth2Enabled.mockResolvedValue(false);
    mockSessionFromRequest.mockResolvedValue(VALID_SESSION);
  });

  describe("inline media & MIME parameter stripping", () => {
    it.each([
      { name: "clip.webm", mime: "video/webm;codecs=vp9,opus" },
      { name: "clip.mp4", mime: "video/mp4" },
      { name: "voice.mp3", mime: "audio/mpeg" },
      { name: "voice.wav", mime: "audio/wav" },
      { name: "voice.ogg", mime: "audio/ogg; codecs=opus" },
      { name: "voice.webm", mime: "audio/webm;codecs=opus" },
      { name: "upper.mp4", mime: 'VIDEO/MP4; codecs="avc1.42E01E"' },
      { name: "spec.pdf", mime: "application/pdf" },
      { name: "render.png", mime: "image/png" },
    ])("serves $mime with Content-Disposition: inline when ?inline=1 is set", async ({ name, mime }) => {
      const row = makeFileRow({ name, mime });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(makeRequest("/api/files/42?inline=1"), makeCtx("42"));

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(mime);
      expect(res.headers.get("content-disposition")).toBe(`inline; filename="${name}"`);
      expect(res.headers.get("accept-ranges")).toBe("bytes");
      expect(res.headers.get("etag")).toBe(`"${row.sha256}"`);
      expect(res.headers.get("content-length")).toBe(String(row.bytes.length));
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      const body = new Uint8Array(await res.arrayBuffer());
      expect(body).toEqual(new Uint8Array(row.bytes));
    });

    it("defaults to Content-Disposition: attachment when ?inline=1 is omitted", async () => {
      const row = makeFileRow({ name: "clip.mp4", mime: "video/mp4" });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(makeRequest("/api/files/42"), makeCtx("42"));

      expect(res.status).toBe(200);
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="clip.mp4"');
    });

    it.each([
      { name: "evil.html", mime: "text/html" },
      { name: "evil-charset.html", mime: "text/html; charset=utf-8" },
      { name: "icon.svg", mime: "image/svg+xml" },
      { name: "script.js", mime: "application/javascript" },
    ])("forces dangerous type $mime to attachment even when ?inline=1 is set", async ({ name, mime }) => {
      const row = makeFileRow({ name, mime });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(makeRequest("/api/files/42?inline=1"), makeCtx("42"));

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(mime);
      expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${name}"`);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    });
  });

  describe("HTTP byte-range streaming (206 / 416)", () => {
    it("returns 206 Partial Content with exact Content-Range and slice for Range: bytes=0-99", async () => {
      const row = makeFileRow({ bytes: makeBytes(256) });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(
        makeRequest("/api/files/42?inline=1", { range: "bytes=0-99" }),
        makeCtx("42")
      );

      expect(res.status).toBe(206);
      expect(res.headers.get("accept-ranges")).toBe("bytes");
      expect(res.headers.get("content-range")).toBe("bytes 0-99/256");
      expect(res.headers.get("content-length")).toBe("100");
      expect(res.headers.get("content-type")).toBe(row.mime);
      expect(res.headers.get("content-disposition")).toBe('inline; filename="assembly-step.webm"');
      expect(res.headers.get("etag")).toBe(`"${row.sha256}"`);

      const body = new Uint8Array(await res.arrayBuffer());
      expect(body.byteLength).toBe(100);
      expect(body).toEqual(new Uint8Array(row.bytes.subarray(0, 100)));
    });

    it("supports open-ended and suffix ranges and clamps end past EOF", async () => {
      const row = makeFileRow({ bytes: makeBytes(200) });
      mockQ.mockResolvedValue([row]);

      const openEnded = await GET(makeRequest("/api/files/42", { range: "bytes=150-" }), makeCtx("42"));
      expect(openEnded.status).toBe(206);
      expect(openEnded.headers.get("content-range")).toBe("bytes 150-199/200");
      expect(openEnded.headers.get("content-length")).toBe("50");
      expect(new Uint8Array(await openEnded.arrayBuffer())).toEqual(new Uint8Array(row.bytes.subarray(150, 200)));

      const suffix = await GET(makeRequest("/api/files/42", { range: "bytes=-40" }), makeCtx("42"));
      expect(suffix.status).toBe(206);
      expect(suffix.headers.get("content-range")).toBe("bytes 160-199/200");
      expect(suffix.headers.get("content-length")).toBe("40");
      expect(new Uint8Array(await suffix.arrayBuffer())).toEqual(new Uint8Array(row.bytes.subarray(160, 200)));

      const clamped = await GET(makeRequest("/api/files/42", { range: "bytes=180-999" }), makeCtx("42"));
      expect(clamped.status).toBe(206);
      expect(clamped.headers.get("content-range")).toBe("bytes 180-199/200");
      expect(clamped.headers.get("content-length")).toBe("20");
    });

    it.each([
      "bytes=256-300",
      "bytes=500-600",
      "bytes=50-10",
      "bytes=-0",
    ])("returns 416 Range Not Satisfiable for out-of-bounds header %s", async (rangeHeader) => {
      const row = makeFileRow({ bytes: makeBytes(256) });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(
        makeRequest("/api/files/42?inline=1", { range: rangeHeader }),
        makeCtx("42")
      );

      expect(res.status).toBe(416);
      expect(res.headers.get("content-range")).toBe("bytes */256");
      expect(res.headers.get("accept-ranges")).toBe("bytes");
      expect(res.headers.get("etag")).toBe(`"${row.sha256}"`);
      expect((await res.arrayBuffer()).byteLength).toBe(0);
    });

    it("returns 416 when requesting a suffix range on an empty 0-byte file", async () => {
      const row = makeFileRow({ bytes: Buffer.alloc(0) });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(makeRequest("/api/files/42", { range: "bytes=-10" }), makeCtx("42"));

      expect(res.status).toBe(416);
      expect(res.headers.get("content-range")).toBe("bytes */0");
    });
  });

  describe("ETag and conditional requests (304)", () => {
    it("returns 304 Not Modified when If-None-Match matches the file ETag", async () => {
      const row = makeFileRow({ sha256: "f00dbabe1234" });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(
        makeRequest("/api/files/42?inline=1", { "if-none-match": '"f00dbabe1234"' }),
        makeCtx("42")
      );

      expect(res.status).toBe(304);
      expect(res.headers.get("etag")).toBe('"f00dbabe1234"');
      expect(res.headers.get("accept-ranges")).toBe("bytes");
      expect((await res.arrayBuffer()).byteLength).toBe(0);
    });

    it("matches weak ETags and comma-separated If-None-Match lists", async () => {
      const row = makeFileRow({ sha256: "f00dbabe1234" });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(
        makeRequest("/api/files/42", { "if-none-match": '"other", W/"f00dbabe1234"' }),
        makeCtx("42")
      );

      expect(res.status).toBe(304);
      expect(res.headers.get("etag")).toBe('"f00dbabe1234"');
    });

    it("returns 200 with full body when If-None-Match does not match", async () => {
      const row = makeFileRow({ sha256: "f00dbabe1234", bytes: makeBytes(32) });
      mockQ.mockResolvedValueOnce([row]);

      const res = await GET(
        makeRequest("/api/files/42", { "if-none-match": '"different-hash"' }),
        makeCtx("42")
      );

      expect(res.status).toBe(200);
      expect((await res.arrayBuffer()).byteLength).toBe(32);
    });
  });

  describe("auth, validation, and deletion", () => {
    it("preserves authentication check and rejects unauthenticated requests with 401", async () => {
      mockSessionFromRequest.mockResolvedValueOnce(null);

      const res = await GET(makeRequest("/api/files/42"), makeCtx("42"));

      expect(res.status).toBe(401);
      expect(mockQ).not.toHaveBeenCalled();
    });

    it("returns 404 for non-numeric file IDs or missing records", async () => {
      const badId = await GET(makeRequest("/api/files/not-a-number"), makeCtx("not-a-number"));
      expect(badId.status).toBe(404);
      expect(mockQ).not.toHaveBeenCalled();

      mockQ.mockResolvedValueOnce([]);
      const missing = await GET(makeRequest("/api/files/999"), makeCtx("999"));
      expect(missing.status).toBe(404);
    });

    it("deletes a file and logs a file.removed audit event", async () => {
      const mockClient = {
        query: vi.fn().mockResolvedValueOnce({
          rows: [{ project_id: "proj-1", name: "clip.webm", kind: "video", size: 256, sha256: "abc123" }],
        }),
      };
      mockTx.mockImplementationOnce(async (fn: (c: typeof mockClient) => Promise<void>) => fn(mockClient));

      const req = new Request("http://test.local/api/files/42", {
        method: "DELETE",
        headers: { origin: "http://test.local", host: "test.local" },
      });
      const res = await DELETE(req, makeCtx("42"));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(mockLogEventIn).toHaveBeenCalledWith(
        mockClient,
        "proj-1",
        "file.removed",
        "Removed file clip.webm",
        expect.objectContaining({ fileId: 42 })
      );
    });
  });
});
