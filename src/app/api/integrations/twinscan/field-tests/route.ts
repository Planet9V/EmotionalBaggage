import { NextResponse } from "next/server";
import { z } from "zod";
import { body as readBody, route, sessionOf } from "@/lib/api/route";
import { audit, ITEM_COLS, logEventIn, q, tx, type ItemRow } from "@/lib/db";
import { STORE } from "@/lib/domain/schemas";
import { submitTwinscanFieldTest } from "@/lib/twinscan/client";
import { buildFieldTestAcceptanceItem } from "@/lib/twinscan/fieldTest";
import { resolveSessionWorkspaceId } from "@/lib/twinscan/workspace";
import { demoteBrokenBuilds } from "@/lib/trace/links";

const fieldTestBody = z.object({
  project_id: z.string().trim().min(1).max(128),
  raw_text: z.string().min(1).max(2_000_000),
  fmt: z.enum(["auto", "jsonl", "csv", "json", "kv"]).optional().default("auto"),
  criteria: z.record(z.string(), z.unknown()).optional(),
  shipwright_project_id: z.string().trim().max(128).optional(),
  run_label: z.string().trim().max(160).optional(),
});

/**
 * Evaluates a multi-device field-test telemetry capture against the Hardware Engine
 * (`POST /api/microbit/projects/{project_id}/field-tests`), upserts a Stage 4 `STORE.tests`
 * acceptance-test row for linked concepts, and logs launch-gate evidence into Shipwright's
 * `events` and `audit_log` tables.
 */
export const POST = route(async (req: Request) => {
  const session = sessionOf(req);
  const b = await readBody(req, fieldTestBody);
  const workspaceId = await resolveSessionWorkspaceId(session);

  const result = await submitTwinscanFieldTest(
    {
      project_id: b.project_id,
      raw_text: b.raw_text,
      fmt: b.fmt,
      criteria: b.criteria,
      shipwright_project_id: b.shipwright_project_id,
      run_label: b.run_label,
    },
    {
      workspaceId,
      actor: session.username,
      projectId: b.project_id,
    }
  );

  if (!result.configured) {
    return NextResponse.json(result, { status: 503 });
  }
  if (!result.ok) {
    const status =
      result.status && [400, 401, 403, 404, 409, 422].includes(result.status) ? result.status : 502;
    return NextResponse.json(result, { status });
  }

  const verdict = result.passed ? "PASS" : "FAIL";
  const action = result.passed ? "twinscan.field_test.passed" : "twinscan.field_test.failed";
  const labelPart = b.run_label ? ` "${b.run_label}"` : "";
  const summary = `Field test ${verdict}${labelPart} for ${b.project_id}: ${result.summary} (${result.event_count} events)`;
  const detail = {
    workspace_id: workspaceId,
    twinscan_project_id: b.project_id,
    run_label: b.run_label ?? null,
    passed: result.passed,
    event_count: result.event_count,
    metrics: result.metrics,
    evidence_items: result.evidence_items,
  };

  let shipwrightTestItemId: number | undefined;
  let shipwrightTestKey: string | undefined;

  try {
    const shipwrightId = (b.shipwright_project_id ?? "").trim();
    let linkedConcept = false;
    if (shipwrightId) {
      const rows = await q<{ id: string }>("SELECT id FROM projects WHERE id = $1", [shipwrightId]);
      linkedConcept = rows.length > 0;
    }

    if (linkedConcept) {
      const spec = buildFieldTestAcceptanceItem({
        twinscanProjectId: b.project_id,
        result,
        runLabel: b.run_label,
      });
      const persisted = await tx(async (c) => {
        const existing = await c.query<ItemRow>(
          `SELECT ${ITEM_COLS} FROM items WHERE project_id=$1 AND section=$2 AND data->>'key'=$3 FOR UPDATE`,
          [shipwrightId, STORE.tests, spec.data.key]
        );
        let row: ItemRow;
        if (existing.rows.length > 0) {
          const prev = existing.rows[0];
          const upd = await c.query<ItemRow>(
            `UPDATE items
             SET title=$2, body=$3, data=$4, status=$5, updated_at=now()
             WHERE id=$1
             RETURNING ${ITEM_COLS}`,
            [prev.id, spec.title, spec.body, JSON.stringify(spec.data), spec.status]
          );
          row = upd.rows[0];
          if (prev.status !== spec.status) {
            await demoteBrokenBuilds(c, shipwrightId);
          }
        } else {
          const ins = await c.query<ItemRow>(
            `INSERT INTO items (project_id, section, title, body, data, status, sort)
             VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(sort),0)+1 FROM items WHERE project_id=$1))
             RETURNING ${ITEM_COLS}`,
            [shipwrightId, STORE.tests, spec.title, spec.body, JSON.stringify(spec.data), spec.status]
          );
          row = ins.rows[0];
        }
        await logEventIn(c, shipwrightId, action, summary, {
          ...detail,
          shipwright_test_item_id: Number(row.id),
          shipwright_test_key: spec.data.key,
        });
        return row;
      });
      shipwrightTestItemId = Number(persisted.id);
      shipwrightTestKey = spec.data.key;
    } else {
      await audit({
        actor: session.username,
        projectId: shipwrightId || b.project_id,
        action,
        summary,
        detail,
      });
    }
  } catch (err) {
    console.error("[twinscan.field-tests] Failed to persist field-test evidence:", err);
  }

  return NextResponse.json(
    {
      ...result,
      ...(shipwrightTestItemId !== undefined ? { shipwright_test_item_id: shipwrightTestItemId } : {}),
      ...(shipwrightTestKey ? { shipwright_test_key: shipwrightTestKey } : {}),
    },
    { status: 200 }
  );
});
