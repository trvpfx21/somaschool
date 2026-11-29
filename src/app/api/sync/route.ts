import { NextResponse } from "next/server";
import { applyMutation } from "@/lib/domain/engine";
import type { MutationRecord } from "@/lib/domain/types";
import { mergeUsers, withStore } from "@/lib/server/file-store";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";
import { trackConflict } from "@/lib/server/sync-conflicts";

export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json();
  const mutations = (body.mutations ?? []) as MutationRecord[];
  const results = await withStore((store) => {
    // Reassigned after every applied mutation so each item in the batch builds
    // on the previous one's result. Reusing the pre-loop snapshot here once
    // made every mutation except the last write against stale state: their
    // changes were silently dropped while still reporting ok.
    let state = store.schools[actor.schoolId];
    if (!state) return { error: "School not found." as const };
    const outcomes = [];
    for (const mutation of mutations) {
      const sensitive = [
        "marks.transition",
        "payment.verify",
        "payment.reverse",
        "staff.invite",
        "school.update",
        // A roll-over, a grade-policy decision or a portal login change must be
        // applied against live state — never from a queued offline item.
        "progression.apply",
        "year.status",
        "student.account.create",
        "student.account.reset",
        "student.account.suspend",
        "student.account.reactivate",
        "library.status",
        "library.remove",
      ].includes(mutation.type);
      if (sensitive) mutation.requiresOnline = true;
      const result = applyMutation(state, actor, { ...mutation, schoolId: actor.schoolId, actorUserId: actor.userId });
      if (result.ok) {
        state = result.state;
        store.schools[actor.schoolId] = state;
        store.users = mergeUsers(store.users, state.users);
        outcomes.push({ id: mutation.id, ok: true, warning: result.warning });
      } else {
        // Persist only the conflict record raised by the rejected mutation;
        // its partial effects live on a discarded clone and must not be saved.
        if (result.conflictItem) {
          state = { ...state, conflicts: trackConflict(state.conflicts, result.conflictItem) };
          store.schools[actor.schoolId] = state;
        }
        outcomes.push({
          id: mutation.id,
          ok: false,
          code: result.code,
          message: result.message,
          conflict: result.conflict ?? false,
        });
      }
    }
    return {
      outcomes,
      state: publicState(store.schools[actor.schoolId], actor),
    };
  });
  if ("error" in results) {
    return NextResponse.json({ error: results.error }, { status: 404 });
  }
  return NextResponse.json(results);
}
