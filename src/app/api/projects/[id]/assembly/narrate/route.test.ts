import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQ,
  mockSessionFromRequest,
  mockAuth2Enabled,
  mockPinsOfProject,
  mockErcForProject,
  mockGetSpeechSynthesizer,
  mockResolveTwinscanUrl,
  mockProxyTwinscanRequest,
  mockHasLocalEspeakBinary,
} = vi.hoisted(() => ({
  mockQ: vi.fn(),
  mockSessionFromRequest: vi.fn(),
  mockAuth2Enabled: vi.fn(),
  mockPinsOfProject: vi.fn(),
  mockErcForProject: vi.fn(),
  mockGetSpeechSynthesizer: vi.fn(),
  mockResolveTwinscanUrl: vi.fn(),
  mockProxyTwinscanRequest: vi.fn(),
  mockHasLocalEspeakBinary: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  ITEM_COLS: "id, project_id, section, title, body, data, status, sort",
  q: mockQ,
  logEvent: vi.fn(),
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
  SpeechError: class SpeechError extends Error {
    constructor(
      message: string,
      public status?: number
    ) {
      super(message);
      this.name = "SpeechError";
    }
  },
}));

vi.mock("@/lib/twinscan/client", () => ({
  resolveTwinscanUrl: mockResolveTwinscanUrl,
  proxyTwinscanRequest: mockProxyTwinscanRequest,
  getTwinscanHealth: vi.fn().mockResolvedValue({ configured: false, ok: false, studioUrl: null }),
}));

vi.mock("@/lib/assembly/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/assembly/server")>();
  return {
    ...actual,
    hasLocalEspeakBinary: mockHasLocalEspeakBinary,
  };
});

import { POST } from "./route";

const VALID_SESSION = {
  sessionId: 1,
  userId: 1,
  username: "demo",
  usingDefaultPassword: false,
};

/** Generates a valid 16-bit mono PCM WAV buffer with a 440 Hz tone for real decodeAudio()/loudness tests. */
function makeSyntheticWav(durationSec = 0.5, sampleRate = 16000): Uint8Array {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return new Uint8Array(buf);
}

function makeCtx(id = "baggage-claims") {
  return { params: Promise.resolve({ id }) };
}

function makePostRequest(payload: Record<string, unknown>, id = "baggage-claims") {
  return new Request(`http://test.local/api/projects/${id}/assembly/narrate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://test.local",
      host: "test.local",
    },
    body: JSON.stringify(payload),
  });
}

function queueProjectContextMocks() {
  mockQ
    .mockResolvedValueOnce([
      {
        id: "baggage-claims",
        name: "Baggage Claims",
        one_liner: "Talking luggage tag",
        product_type: "electronics",
        stage: "prototype",
        currency: "USD",
      },
    ])
    .mockResolvedValueOnce([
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
        title: "MAX98357A",
        body: "Amp",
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
        section: "design/wiring",
        title: "GND wire",
        body: "",
        status: "planned",
        sort: 3,
        data: {
          order: 1,
          from: "U1",
          fromPin: "GND",
          to: "M1",
          toPin: "GND",
          net: "GND",
          netClass: "ground",
          colour: "black",
        },
      },
    ])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ links: "0", results: "0", enclosure_files: "0" }]);
}

const TWO_STEP_SCRIPT = {
  unitId: "main",
  experienceLevel: "quick" as const,
  designFingerprint: "a".repeat(64),
  globalSafetyCallouts: [],
  steps: [
    {
      stepId: "main:prep",
      index: 1,
      kind: "prep" as const,
      title: "Bench prep",
      subtitleText: "Stage 2 parts and 1 wire.",
      spokenText: "Stage two parts and one wire.",
      safetyCallouts: [],
      wordCount: 6,
      defaultDurationSec: 4,
      contentHash: "1".repeat(64),
    },
    {
      stepId: "main:wire:3",
      index: 2,
      kind: "wire_solder" as const,
      title: "Solder U1.GND -> M1.GND",
      subtitleText: "Solder black 26 AWG wire from U1.GND to M1.GND.",
      spokenText: "Solder black 26 A-W-G wire from U1 ground to M1 ground.",
      safetyCallouts: [],
      wordCount: 11,
      defaultDurationSec: 5,
      contentHash: "2".repeat(64),
    },
  ],
};

describe("POST /api/projects/[id]/assembly/narrate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth2Enabled.mockResolvedValue(false);
    mockSessionFromRequest.mockResolvedValue(VALID_SESSION);
    mockPinsOfProject.mockResolvedValue([]);
    mockErcForProject.mockResolvedValue({ ok: true, errors: 0, warnings: 0, infos: 0, findings: [] });
    mockResolveTwinscanUrl.mockResolvedValue(null);
    mockHasLocalEspeakBinary.mockResolvedValue(false);
  });

  it("synthesizes Tier 1 Kokoro audio, decodes WAV loudness/envelope, and caches in Postgres files", async () => {
    queueProjectContextMocks();
    const wavBytes = makeSyntheticWav(0.6, 16000);
    const synthesize = vi.fn().mockResolvedValue({ audio: wavBytes, contentType: "audio/wav" });

    mockGetSpeechSynthesizer.mockResolvedValueOnce({
      configured: true,
      settings: {
        provider: "kokoro",
        baseUrl: "http://kokoro.local:8880/v1",
        model: "kokoro",
        voice: "af_heart",
        speed: 1,
      },
      synth: { synthesize },
    });

    // Step 1: cache miss -> INSERT returns id 301
    // Step 2: cache HIT -> returns id 302 directly without calling synthesize
    mockQ
      .mockResolvedValueOnce([]) // lookup step 1 -> miss
      .mockResolvedValueOnce([{ id: "301" }]) // insert step 1
      .mockResolvedValueOnce([
        {
          id: "302",
          mime: "audio/wav",
          meta: { seconds: 2.1, lufs: -15.4, envelope: [0.2, 0.8, 0.4] },
        },
      ]); // lookup step 2 -> hit

    const res = await POST(
      makePostRequest({ unitId: "main", experienceLevel: "quick", script: TWO_STEP_SCRIPT }),
      makeCtx()
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tier).toBe("tier1_admin_tts");
    expect(body.audioTier).toBe("tier1_admin_tts");
    expect(body.provider).toBe("kokoro");
    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(body.clips).toHaveLength(2);

    expect(body.clips[0]).toMatchObject({
      stepId: "main:prep",
      tier: "tier1_admin_tts",
      fileId: 301,
      audioUrl: "/api/files/301?inline=1",
      mime: "audio/wav",
      seconds: 0.6,
      cached: false,
    });
    expect(typeof body.clips[0].lufs).toBe("number");
    expect(Array.isArray(body.clips[0].envelope)).toBe(true);
    expect(body.clips[0].envelope.length).toBeGreaterThan(0);

    expect(body.clips[1]).toMatchObject({
      stepId: "main:wire:3",
      tier: "tier1_admin_tts",
      fileId: 302,
      audioUrl: "/api/files/302?inline=1",
      seconds: 2.1,
      lufs: -15.4,
      cached: true,
    });
    expect(body.totalDurationSec).toBe(body.timeline.totalDurationSec);
    expect(body.timeline.steps).toHaveLength(2);
  });

  it("falls back cleanly to Tier 2 espeak-ng via Hardware Engine when Tier 1 is unconfigured", async () => {
    queueProjectContextMocks();
    mockGetSpeechSynthesizer.mockResolvedValueOnce({
      configured: false,
      reason: "No voice configured.",
    });
    mockResolveTwinscanUrl.mockResolvedValueOnce("http://twinscan.local:8080");
    const wavBytes = makeSyntheticWav(0.5, 16000);
    mockProxyTwinscanRequest.mockResolvedValue({
      configured: true,
      status: 200,
      body: wavBytes,
      contentType: "audio/wav",
      contentDisposition: null,
    });

    mockQ
      .mockResolvedValueOnce([]) // step 1 cache miss
      .mockResolvedValueOnce([{ id: "401" }]) // step 1 insert
      .mockResolvedValueOnce([]) // step 2 cache miss
      .mockResolvedValueOnce([{ id: "402" }]); // step 2 insert

    const res = await POST(
      makePostRequest({ unitId: "main", experienceLevel: "quick", script: TWO_STEP_SCRIPT }),
      makeCtx()
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tier).toBe("tier2_espeak");
    expect(body.audioTier).toBe("tier2_espeak");
    expect(body.provider).toBe("espeak");
    expect(body.clips[0]).toMatchObject({
      fileId: 401,
      audioUrl: "/api/files/401?inline=1",
      mime: "audio/wav",
      seconds: 0.5,
      cached: false,
    });
    expect(body.clips[1].fileId).toBe(402);
  });

  it("returns clean Tier 3 offline captions+chimes manifest when no server TTS or espeak is available", async () => {
    queueProjectContextMocks();
    mockGetSpeechSynthesizer.mockResolvedValueOnce({
      configured: false,
      reason: "No voice is set up, so narration is off. Choose a provider in Admin, Voice.",
    });

    const res = await POST(
      makePostRequest({ unitId: "main", experienceLevel: "quick", script: TWO_STEP_SCRIPT }),
      makeCtx()
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tier).toBe("tier3_captions_chimes");
    expect(body.audioTier).toBe("tier3_captions_chimes");
    expect(body.provider).toBe("browser");
    expect(body.notice).toContain("captions");
    expect(body.clips).toHaveLength(2);
    expect(body.clips[0]).toMatchObject({
      stepId: "main:prep",
      tier: "tier3_captions_chimes",
      fileId: null,
      audioUrl: null,
      mime: null,
      lufs: null,
      cached: false,
    });
    expect(body.clips[0].seconds).toBeGreaterThan(0);
    expect(body.totalDurationSec).toBeGreaterThan(0);
  });

  it("rejects unauthenticated requests with 401 and unknown unitId with 404", async () => {
    mockSessionFromRequest.mockResolvedValueOnce(null);
    const unauth = await POST(makePostRequest({ unitId: "main" }), makeCtx());
    expect(unauth.status).toBe(401);

    queueProjectContextMocks();
    const unknownUnit = await POST(makePostRequest({ unitId: "Z" }), makeCtx());
    expect(unknownUnit.status).toBe(404);
  });
});
