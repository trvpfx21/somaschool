import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { applyMutation } from "@/lib/domain/engine";
import { createId } from "@/lib/domain/ids";
import { canManageStudentAccounts } from "@/lib/domain/permissions";
import type { MutationRecord } from "@/lib/domain/types";
import { mergeUsers, withStore } from "@/lib/server/file-store";
import { hashPassword } from "@/lib/server/passwords";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";

/**
 * Student portal accounts
 * -----------------------
 * Passwords never cross the wire in plain text beyond the one-time temporary
 * value the office is shown: it is generated here, hashed here, and shown once.
 * Every branch of this route still goes through `applyMutation`, so the same
 * role checks and audit trail apply as everywhere else.
 */
export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!canManageStudentAccounts(actor.role)) {
    return NextResponse.json(
      { error: "Only the owner, Director of Studies or headteacher can manage student accounts." },
      { status: 403 },
    );
  }
  const body = await request.json();
  const action = String(body.action ?? "create");
  const studentId = String(body.studentId ?? "");
  if (!studentId) return NextResponse.json({ error: "Choose a student." }, { status: 400 });

  const temporaryPassword = action === "create" || action === "reset" ? randomBytes(9).toString("base64url") : null;
  const passwordHash = temporaryPassword ? await hashPassword(temporaryPassword) : undefined;

  const result = await withStore(async (store) => {
    const state = store.schools[actor.schoolId];
    if (!state) return { ok: false as const, message: "School not found." };

    if (action === "create") {
      const username = String(body.username ?? "").trim().toLowerCase();
      // Usernames are resolved globally by the login route, so they must be
      // free across the whole installation — not merely inside this school.
      const clash = store.users.find(
        (item) => item.username?.toLowerCase() === username || item.email === username,
      );
      if (clash) {
        return { ok: false as const, message: "That username is already in use. Try another, e.g. add the year." };
      }
    }

    let type = "";
    if (action === "create") type = "student.account.create";
    else if (action === "reset") type = "student.account.reset";
    else if (action === "suspend") type = "student.account.suspend";
    else if (action === "reactivate") type = "student.account.reactivate";
    else return { ok: false as const, message: "Unknown action." };

    const mutation: MutationRecord = {
      id: createId("mut"),
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      type,
      payload: {
        studentId,
        username: action === "create" ? body.username : undefined,
        passwordHash,
        userId: action === "create" ? createId("usr") : undefined,
        reason: body.reason,
      },
      createdAt: new Date().toISOString(),
      status: "syncing",
      requiresOnline: true,
    };
    const applied = applyMutation(state, actor, mutation);
    if (!applied.ok) return { ok: false as const, message: applied.message };
    store.schools[actor.schoolId] = applied.state;
    store.users = mergeUsers(store.users, applied.state.users);
    return { ok: true as const, state: publicState(applied.state, actor) };
  });

  if (!result.ok) return NextResponse.json({ error: result.message }, { status: 400 });
  return NextResponse.json({
    ok: true,
    state: result.state,
    temporaryPassword,
    notice: temporaryPassword
      ? "Share this temporary password securely. The student must change it at first sign-in, and it will not be shown again."
      : "Account updated.",
  });
}
