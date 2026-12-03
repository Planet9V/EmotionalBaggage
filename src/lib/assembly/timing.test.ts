import { describe, expect, it } from "vitest";
import {
  ASSEMBLY_PHASES,
  buildTimedTimeline,
  computeStepDurationSec,
  estimateSpeechSeconds,
  MIN_STEP_DURATION_SEC,
  phaseAt,
  POST_ROLL_SEC,
  PRE_ROLL_SEC,
  stepAtTime,
  WORDS_PER_SECOND,
} from "./timing";

describe("assembly timing module", () => {
  it("exposes locked pre-roll and post-roll constants", () => {
    expect(PRE_ROLL_SEC).toBe(0.5);
    expect(POST_ROLL_SEC).toBe(0.9);
    expect(WORDS_PER_SECOND).toBeCloseTo(2.3, 2);
  });

  it("computes step duration as max(min, default, audio + preRoll + postRoll)", () => {
    // Audio shorter than default -> default wins
    expect(computeStepDurationSec(5.5, 2.0)).toBe(5.5);
    // Audio + 1.4s longer than default -> audio + 1.4s wins
    expect(computeStepDurationSec(5.0, 6.2)).toBeCloseTo(7.6, 3);
    // Fallback to wordCount / 2.3 + 1.4 when audio is null/missing
    const expectedFromWords = Math.round((23 / 2.3 + 1.4) * 1000) / 1000;
    expect(computeStepDurationSec(4.0, null, 23)).toBe(expectedFromWords);
    // Never drops below MIN_STEP_DURATION_SEC
    expect(computeStepDurationSec(1.0, 0.2)).toBe(MIN_STEP_DURATION_SEC);
    expect(estimateSpeechSeconds(0)).toBe(0);
    expect(estimateSpeechSeconds(-5)).toBe(0);
  });

  it("builds a contiguous, strictly monotonic timeline with zero overlap", () => {
    const timeline = buildTimedTimeline(
      [
        { id: "A:prep", defaultDurationSec: 5.0, wordCount: 20 },
        { id: "A:wire:1", defaultDurationSec: 5.5, wordCount: 15 },
        { id: "A:close", defaultDurationSec: 4.5, wordCount: 10 },
      ],
      { "A:prep": 4.2, "A:wire:1": 7.0 }
    );

    expect(timeline.steps).toHaveLength(3);
    expect(timeline.steps[0].tStart).toBe(0);
    expect(timeline.steps[0].durationSec).toBeCloseTo(5.6, 3); // 4.2 + 1.4
    expect(timeline.steps[1].tStart).toBe(timeline.steps[0].tEnd);
    expect(timeline.steps[1].durationSec).toBeCloseTo(8.4, 3); // 7.0 + 1.4
    expect(timeline.steps[2].tStart).toBe(timeline.steps[1].tEnd);
    // A:close uses wordCount fallback: 10 / 2.3 + 1.4 = 5.748 > 4.5
    expect(timeline.steps[2].durationSec).toBeCloseTo(10 / 2.3 + 1.4, 2);
    expect(timeline.totalDurationSec).toBe(timeline.steps[2].tEnd);

    for (const s of timeline.steps) {
      expect(s.tEnd).toBeGreaterThan(s.tStart);
      expect(s.audioStartSec).toBeCloseTo(s.tStart + PRE_ROLL_SEC, 3);
      expect(s.audioEndSec).toBeCloseTo(s.tEnd - POST_ROLL_SEC, 3);
      expect(s.audioEndSec).toBeGreaterThan(s.audioStartSec);
    }
  });

  it("maps normalized progress u ∈ [0, 1] monotonically across all 5 animation phases", () => {
    expect(phaseAt(-0.5)).toEqual({ phase: "focus", u: 0, localProgress: 0 });
    expect(phaseAt(0.09).phase).toBe("focus");
    expect(phaseAt(0.09).localProgress).toBeCloseTo(0.5, 3);
    expect(phaseAt(0.18).phase).toBe("callout");
    expect(phaseAt(0.25).phase).toBe("callout");
    expect(phaseAt(0.32).phase).toBe("trace");
    expect(phaseAt(0.5).phase).toBe("trace");
    expect(phaseAt(0.68).phase).toBe("join");
    expect(phaseAt(0.78).phase).toBe("join");
    expect(phaseAt(0.88).phase).toBe("verify");
    expect(phaseAt(1.0)).toEqual({ phase: "verify", u: 1, localProgress: 1 });
    expect(phaseAt(1.5)).toEqual({ phase: "verify", u: 1, localProgress: 1 });

    // Monotonic phase index across 101 samples
    let prevIdx = 0;
    for (let i = 0; i <= 100; i++) {
      const snap = phaseAt(i / 100);
      const idx = ASSEMBLY_PHASES.indexOf(snap.phase);
      expect(idx).toBeGreaterThanOrEqual(prevIdx);
      expect(snap.localProgress).toBeGreaterThanOrEqual(0);
      expect(snap.localProgress).toBeLessThanOrEqual(1);
      prevIdx = idx;
    }
  });

  it("resolves active step and phase accurately when scrubbing across the timeline", () => {
    const timeline = buildTimedTimeline(
      [
        { id: "s1", defaultDurationSec: 4 },
        { id: "s2", defaultDurationSec: 6 },
      ],
      [2, 4]
    );

    const atStart = stepAtTime(timeline, 0);
    expect(atStart?.step.stepId).toBe("s1");
    expect(atStart?.u).toBe(0);

    const midSecond = stepAtTime(timeline, 4 + 3);
    expect(midSecond?.step.stepId).toBe("s2");
    expect(midSecond?.u).toBeCloseTo(0.5, 3);
    expect(midSecond?.phase.phase).toBe("trace");

    const atEnd = stepAtTime(timeline, 999);
    expect(atEnd?.step.stepId).toBe("s2");
    expect(atEnd?.u).toBe(1);
    expect(atEnd?.phase.phase).toBe("verify");

    expect(stepAtTime({ steps: [], totalDurationSec: 0 }, 1)).toBeNull();
  });
});
