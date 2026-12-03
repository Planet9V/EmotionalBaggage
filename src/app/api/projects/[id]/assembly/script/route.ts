import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { completeJson } from "@/lib/ai/models";
import { body, HttpError, notFound, route } from "@/lib/api/route";
import { generateAssemblyScript, normalizeForSpeech, validatePolishedScripts } from "@/lib/assembly/script";
import { loadProjectAssemblyContext } from "@/lib/assembly/server";
import {
  assemblyExperienceLevelSchema,
  type AssemblyScript,
  type AssemblyScriptStep,
} from "@/lib/assembly/types";

type Ctx = { params: Promise<{ id: string }> };

const scriptRequestSchema = z.object({
  unitId: z.string().trim().min(1).max(64).optional(),
  experienceLevel: assemblyExperienceLevelSchema.default("beginner"),
  polishWithAi: z.boolean().default(false),
});

const aiPolishResponseSchema = z.object({
  steps: z.array(
    z.object({
      stepId: z.string().min(1),
      subtitleText: z.string().min(1).max(1200),
    })
  ),
});

const MAX_AI_ATTEMPTS = 3;

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function polishStepsWithRetry(baseScript: AssemblyScript): Promise<z.infer<typeof aiPolishResponseSchema>> {
  const system = [
    "You are an expert electronics assembly video narrator polishing step-by-step workshop instructions.",
    "Rewrite each step's subtitleText for clear, friendly, concise spoken flow.",
    "STRICT INVARIANTS (NEVER VIOLATE):",
    "1. Keep the exact same stepId order and count.",
    "2. Keep EVERY part reference (e.g. U1, A-U1, M1, R1), pin name (e.g. U1.GND, 3V3, BAT+, BCLK), wire color, AWG gauge, and mm cut/strip length IDENTICAL.",
    "3. Never invent new pins, components, voltages, or measurements.",
    "4. Keep critical safety guidance intact.",
  ].join("\n");

  const payload = baseScript.steps.map((s) => ({
    stepId: s.stepId,
    title: s.title,
    subtitleText: s.subtitleText,
  }));

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= MAX_AI_ATTEMPTS; attempt++) {
    try {
      const res = await completeJson({
        schema: aiPolishResponseSchema,
        system,
        messages: [
          {
            role: "user",
            content: `Experience level: ${baseScript.experienceLevel}.\nPolish these assembly steps without changing any technical token:\n${JSON.stringify({ steps: payload })}`,
          },
        ],
        temperature: 0.2,
        maxRetries: 0,
        timeoutMs: 30_000,
      });
      return res.object;
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      console.error(`[assembly.script] AI polish attempt ${attempt}/${MAX_AI_ATTEMPTS} failed:`, err);
      // Do not retry non-transient configuration/auth errors (400/401/403/503 unconfigured)
      if (status === 400 || status === 401 || status === 403 || status === 404) {
        break;
      }
      if (attempt < MAX_AI_ATTEMPTS) {
        await sleep(250 * 2 ** (attempt - 1));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI script polishing failed.");
}

/**
 * Generates a deterministic Guided Assembly narration script for a concept unit,
 * with optional AI prose polishing guarded by `validatePolishedScripts()` so no
 * part ref, pin, wire color, AWG gauge, or cut length can ever be altered.
 *
 * @param req Incoming HTTP request with `{ unitId?, experienceLevel?, polishWithAi? }`.
 * @param ctx Route context containing the Shipwright concept `id`.
 * @returns JSON `{ script, polished, polishFallbackReason, polishErrors? }`.
 */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const parsed = await body(req, scriptRequestSchema);
  const ctx = await loadProjectAssemblyContext(id);

  if (!ctx.plan.units.length) {
    throw new HttpError(400, "This concept does not have any hardware units to script yet.");
  }

  const unit = parsed.unitId
    ? ctx.plan.units.find((u) => u.unitId === parsed.unitId)
    : ctx.plan.units[0];
  if (!unit) {
    throw notFound(`Unit ${parsed.unitId}`);
  }

  const baseScript = generateAssemblyScript(unit, parsed.experienceLevel, {
    designFingerprint: ctx.readiness.designFingerprint,
    ercWarnings: ctx.ercWarnings,
  });

  if (!parsed.polishWithAi) {
    return NextResponse.json({
      script: baseScript,
      polished: false,
      polishFallbackReason: null,
    });
  }

  try {
    const aiOut = await polishStepsWithRetry(baseScript);
    const candidateSteps: AssemblyScriptStep[] = aiOut.steps.map((cand, idx) => {
      const base = baseScript.steps[idx];
      const subtitleText = cand.subtitleText.trim();
      const spokenText = normalizeForSpeech(subtitleText);
      return {
        stepId: cand.stepId,
        index: base?.index ?? idx + 1,
        kind: base?.kind ?? "prep",
        title: base?.title ?? cand.stepId,
        subtitleText,
        spokenText,
        safetyCallouts: base?.safetyCallouts ?? [],
        wordCount: countWords(spokenText),
        defaultDurationSec: base?.defaultDurationSec ?? 4,
        contentHash: sha256Hex(`${baseScript.experienceLevel}:${cand.stepId}:${spokenText}`),
      };
    });

    const validation = validatePolishedScripts(baseScript.steps, candidateSteps);
    if (!validation.ok) {
      console.error(
        `[assembly.script] AI polish rejected by validator for ${id}/${unit.unitId}:`,
        validation.errors
      );
      return NextResponse.json({
        script: baseScript,
        polished: false,
        polishFallbackReason:
          "AI polish altered technical details and was rejected; using verified deterministic script.",
        polishErrors: validation.errors,
      });
    }

    const polishedScript: AssemblyScript = {
      ...baseScript,
      steps: candidateSteps,
    };

    return NextResponse.json({
      script: polishedScript,
      polished: true,
      polishFallbackReason: null,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "AI model is unavailable.";
    console.error(`[assembly.script] Falling back to deterministic script for ${id}/${unit.unitId}:`, err);
    return NextResponse.json({
      script: baseScript,
      polished: false,
      polishFallbackReason: `${reason} Using verified deterministic script.`,
    });
  }
});
