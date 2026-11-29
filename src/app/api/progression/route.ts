import { NextResponse } from "next/server";
import { applyMutation } from "@/lib/domain/engine";
import { createId } from "@/lib/domain/ids";
import { canManageProgression } from "@/lib/domain/permissions";
import type { MutationRecord } from "@/lib/domain/types";
import { withStore } from "@/lib/server/file-store";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";

/**
 * End-of-year promotion is applied here rather than through the offline queue:
 * it rewrites the current enrolment of every student in a year, so it must be
 * validated and committed against live state in one step, and the administrator
 * who confirmed the plan must be told immediately if anything was rejected.
 */
export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!canManageProgression(actor.role)) {
    return NextResponse.json({ error: "Only the owner or Director of Studies can run promotion." }, { status: 403 });
  }
  const body = await request.json();

  const result = await withStore((store) => {
    const state = store.schools[actor.schoolId];
    if (!state) return { ok: false as const, message: "School not found." };
    const mutation: MutationRecord = {
      id: createId("mut"),
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      type: "progression.apply",
      payload: {
        fromYearId: body.fromYearId,
        toYearId: body.toYearId,
        decisions: body.decisions ?? [],
        allowUnresolved: body.allowUnresolved === true,
        closeFromYear: body.closeFromYear === true,
        setToYearCurrent: body.setToYearCurrent === true,
        note: body.note,
      },
      createdAt: new Date().toISOString(),
      status: "syncing",
      requiresOnline: true,
    };
    const applied = applyMutation(state, actor, mutation);
    if (!applied.ok) return { ok: false as const, message: applied.message };
    store.schools[actor.schoolId] = applied.state;
    return { ok: true as const, state: publicState(applied.state, actor) };
  });

  if (!result.ok) return NextResponse.json({ error: result.message }, { status: 400 });
  return NextResponse.json({ ok: true, state: result.state });
}
