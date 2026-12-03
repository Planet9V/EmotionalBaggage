import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQ,
  mockLogEvent,
  mockSessionFromRequest,
  mockAuth2Enabled,
  mockPinsOfProject,
  mockErcForProject,
  mockGetSpeechSynthesizer,
  mockResolveTwinscanUrl,
  mockGetTwinscanHealth,
} = vi.hoisted(() => ({
  mockQ: vi.fn(),
  mockLogEvent: vi.fn(),
  mockSessionFromRequest: vi.fn(),
  mockAuth2Enabled: vi.fn(),
  mockPinsOfProject: vi.fn(),
  mockErcForProject: vi.fn(),
  mockGetSpeechSynthesizer: vi.fn(),
  mockResolveTwinscanUrl: vi.fn(),
  mockGetTwinscanHealth: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  ITEM_COLS: "id, project_id, section, title, body, data, status, sort",
  q: mockQ,
  logEvent: mockLogEvent,
  toItem: (r: Record<string, unknown>) => ({
    id: Number(r.id),
    projectId: r.project_id,
    section: r.section,
    title: r.title,
    body: r.body,
    data: r.data,
    status: r.status,
    sort: r.sort,
  }),
}));

vi.mock("@/lib/auth", () => ({
  sessionFromRequest: mockSessionFromRequest,
}));

vi.mock("@/lib/auth2/config", () => ({
  auth2Enabled: mockAuth2Enabled,
  SwitchUnavailable: class SwitchUnavailable extends Error {},
}));

vi.mock("@/lib/parts/server", () => ({
  pinsOfProject: mockPinsOfProject,
  ercForProject: mockErcForProject,
}));

vi.mock("@/lib/voice/speech", () => ({
  getSpeechSynthesizer: mockGetSpeechSynthesizer,
}));

vi.mock("@/lib/twinscan/client", () => ({
  resolveTwinscanUrl: mockResolveTwinscanUrl,
  getTwinscanHealth: mockGetTwinscanHealth,
}));

import { emitAssemblyReadyIfEligible } from "@/lib/assembly/server";
import { GET } from "./route";

const VALID_SESSION = {
  sessionId: 1,
  userId: 1,
  username: "demo",
  usingDefaultPassword: false,
};

function makeCtx(id = "baggage-claims") {
  return { params: Promise.resolve({ id }) };
}

function makeRequest(id = "baggage-claims") {
  return new Request(`http://test.local/api/projects/${id}/assembly/readiness`, {
    method: "GET",
  });
}

function makeElectronicsDbRows() {
  const project = {
    id: "baggage-claims",
    name: "Baggage Claims",
    one_liner: "Talking luggage tag",
    product_type: "electronics",
    stage: "prototype",
    currency: "USD",
  };

  const items = [
    {
      id: "1",
      project_id: "baggage-claims",
      section: "design/bom",
      title: "XIAO ESP32S3",
      body: "MCU",
      status: "ok",
      sort: 1,
      data: {
        ref: "U1",
        boardId: "xiao_esp32s3",
        connection: "solder",
        geometry: { shape: "box", size: [17.8, 4, 21], pos: [0, 2, 0] },
      },
    },
    {
      id: "2",
      project_id: "baggage-claims",
      section: "design/bom",
      title: "MAX98357A I2S Amp",
      body: "Audio amp",
      status: "ok",
      sort: 2,
      data: {
        ref: "M1",
        accessoryId: "max98357a",
        connection: "solder",
        geometry: { shape: "box", size: [19, 3, 18], pos: [25, 1.5, 0] },
      },
    },
    {
      id: "3",
      project_id: "baggage-claims",
      section: "design/bom",
      title: "Carry-On Enclosure",
      body: "Shell",
      status: "ok",
      sort: 3,
      data: {
        ref: "ENC1",
        kind: "enclosure",
        geometry: {
          shape: "box",
          size: [68, 24, 68],
          pos: [12, 12, 0],
          file: { id: 77, name: "carry-on-enclosure.stl", format: "stl", scale: 1 },
        },
      },
    },
    {
      id: "4",
      project_id: "baggage-claims",
      section: "design/wiring",
      title: "Ground link",
      body: "",
      status: "planned",
      sort: 4,
      data: {
        order: 1,
        from: "U1",
        fromPin: "GND",
        to: "M1",
        toPin: "GND",
        net: "GND",
        netClass: "ground",
        colour: "black",
        routedLengthMm: 42,
        routedPath: [
          [0, 4, 0],
          [0, 10, 0],
          [25, 10, 0],
          [25, 3, 0],
        ],
      },
    },
  ];

  const enclosureFiles = [
    {
      id: "77",
      name: "carry-on-enclosure.stl",
      mime: "model/stl",
      kind: "stl",
      size: 4096,
      sha256: "stlsha25600001111",
      meta: { enclosure: true },
      created_at: "2026-12-01T12:00:00.000Z",
    },
  ];

  return { project, items, enclosureFiles };
}

describe("GET /api/projects/[id]/assembly/readiness", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth2Enabled.mockResolvedValue(false);
    mockSessionFromRequest.mockResolvedValue(VALID_SESSION);
    mockPinsOfProject.mockResolvedValue([]);
    mockErcForProject.mockResolvedValue({ ok: true, errors: 0, warnings: 0, infos: 0, findings: [] });
    mockGetSpeechSynthesizer.mockResolvedValue({
      configured: false,
      reason: "No voice is set up, so narration is off. Choose a provider in Admin, Voice.",
    });
    mockResolveTwinscanUrl.mockResolvedValue(null);
    mockGetTwinscanHealth.mockResolvedValue({ configured: false, ok: false, studioUrl: null });
  });

  it("returns full readiness, plan, voice tier (kokoro), transcode availability, and video staleness flags", async () => {
    const { project, items, enclosureFiles } = makeElectronicsDbRows();

    mockGetSpeechSynthesizer.mockResolvedValueOnce({
      configured: true,
      settings: {
        provider: "kokoro",
        baseUrl: "http://kokoro.local:8880/v1",
        model: "kokoro",
        voice: "af_heart",
        speed: 1,
      },
      synth: { synthesize: vi.fn() },
    });
    mockResolveTwinscanUrl.mockResolvedValue("http://twinscan.local:8080");
    mockGetTwinscanHealth.mockResolvedValue({
      configured: true,
      ok: true,
      studioUrl: "http://twinscan.local:8080",
      supported_jobs: ["erc", "cad", "transcode"],
    });

    // First call to get the real designFingerprint, then test staleness with one fresh & one stale video
    mockQ
      .mockResolvedValueOnce([project])
      .mockResolvedValueOnce(items)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(enclosureFiles)
      .mockResolvedValueOnce([{ links: "0", results: "0", enclosure_files: "1" }]);

    const probeRes = await GET(makeRequest(), makeCtx());
    expect(probeRes.status).toBe(200);
    const probeJson = await probeRes.json();
    const currentFp: string = probeJson.designFingerprint;
    expect(currentFp).toMatch(/^[a-f0-9]{64}$/);
    expect(probeJson.readiness.state).toBe("ready");
    expect(probeJson.readiness.canGenerate).toBe(true);
    expect(probeJson.voice).toMatchObject({
      provider: "kokoro",
      tier: "tier1_admin_tts",
      configured: true,
      model: "kokoro",
      voice: "af_heart",
    });
    expect(probeJson.transcode).toMatchObject({
      available: true,
      configured: true,
    });
    expect(probeJson.plan.units).toHaveLength(1);
    expect(probeJson.plan.units[0].totals.wireCount).toBe(1);

    // Second call with two saved videos: one matching fingerprint (fresh), one mismatched (stale)
    mockGetSpeechSynthesizer.mockResolvedValueOnce({
      configured: false,
      reason: "No voice configured.",
    });
    mockQ
      .mockResolvedValueOnce([project])
      .mockResolvedValueOnce(items)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        ...enclosureFiles,
        {
          id: "201",
          name: "assembly-main-beginner.webm",
          mime: "video/webm;codecs=vp9,opus",
          kind: "assembly-video",
          size: 512000,
          sha256: "vidsha201",
          meta: {
            unitId: "main",
            experienceLevel: "beginner",
            designFingerprint: currentFp,
            manifestFileId: 202,
            durationSec: 28.5,
            voiceTier: "tier1_admin_tts",
          },
          created_at: "2026-12-02T10:00:00.000Z",
        },
        {
          id: "199",
          name: "assembly-main-old.webm",
          mime: "video/webm",
          kind: "assembly-video",
          size: 400000,
          sha256: "vidsha199",
          meta: {
            unitId: "main",
            experienceLevel: "standard",
            designFingerprint: "0".repeat(64),
            manifestFileId: null,
            durationSec: 22,
            voiceTier: "tier3_captions_chimes",
          },
          created_at: "2026-12-01T10:00:00.000Z",
        },
      ])
      .mockResolvedValueOnce([{ links: "0", results: "0", enclosure_files: "1" }]);

    const res = await GET(makeRequest(), makeCtx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.savedVideos).toHaveLength(2);
    expect(body.savedVideos[0]).toMatchObject({
      fileId: 201,
      stale: false,
      videoUrl: "/api/files/201?inline=1",
      manifestUrl: "/api/files/202",
    });
    expect(body.savedVideos[1]).toMatchObject({
      fileId: 199,
      stale: true,
    });
    expect(body.savedVideosByUnit.main).toHaveLength(2);
  });

  it("reports non-applicable readiness for pure printed concepts and unavailable transcode in standalone mode", async () => {
    mockQ
      .mockResolvedValueOnce([
        {
          id: "desk-hook",
          name: "Desk Hook",
          one_liner: "Simple 3D printed hook",
          product_type: "printed",
          stage: "design",
          currency: "USD",
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ links: "0", results: "0", enclosure_files: "0" }]);

    const res = await GET(makeRequest("desk-hook"), makeCtx("desk-hook"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.readiness.applicable).toBe(false);
    expect(body.readiness.canGenerate).toBe(false);
    expect(body.transcode.available).toBe(false);
    expect(body.transcode.configured).toBe(false);
  });

  it("enforces authentication (401) and missing concept handling (404)", async () => {
    mockSessionFromRequest.mockResolvedValueOnce(null);
    const unauth = await GET(makeRequest(), makeCtx());
    expect(unauth.status).toBe(401);

    mockQ.mockResolvedValueOnce([]);
    const missing = await GET(makeRequest("nonexistent"), makeCtx("nonexistent"));
    expect(missing.status).toBe(404);
  });

  it("emits assembly.ready idempotently per designFingerprint", async () => {
    const { project, items, enclosureFiles } = makeElectronicsDbRows();

    // First invocation: no prior assembly.ready event -> emits once
    mockQ
      .mockResolvedValueOnce([project])
      .mockResolvedValueOnce(items)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(enclosureFiles)
      .mockResolvedValueOnce([{ links: "0", results: "0", enclosure_files: "1" }])
      .mockResolvedValueOnce([]); // events check -> none
    mockLogEvent.mockResolvedValueOnce(undefined);

    const first = await emitAssemblyReadyIfEligible("baggage-claims", "stage.advanced");
    expect(first.emitted).toBe(true);
    expect(first.reason).toBe("emitted");
    expect(mockLogEvent).toHaveBeenCalledTimes(1);
    expect(mockLogEvent).toHaveBeenCalledWith(
      "baggage-claims",
      "assembly.ready",
      expect.stringContaining("ready"),
      expect.objectContaining({
        trigger: "stage.advanced",
        designFingerprint: first.designFingerprint,
      })
    );

    // Second invocation for same designFingerprint: event already exists -> skipped
    mockQ
      .mockResolvedValueOnce([project])
      .mockResolvedValueOnce(items)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(enclosureFiles)
      .mockResolvedValueOnce([{ links: "0", results: "0", enclosure_files: "1" }])
      .mockResolvedValueOnce([{ id: "501" }]); // events check -> already emitted

    const second = await emitAssemblyReadyIfEligible("baggage-claims", "hardware.materialized");
    expect(second.emitted).toBe(false);
    expect(second.reason).toBe("already_emitted");
    expect(mockLogEvent).toHaveBeenCalledTimes(1);
  });
});
