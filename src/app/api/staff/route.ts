import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { applyMutation } from "@/lib/domain/engine";
import { createId } from "@/lib/domain/ids";
import { canManageStaff, canManageTeachers, DOS_PROVISIONABLE_ROLES } from "@/lib/domain/permissions";
import type { MutationRecord, Role } from "@/lib/domain/types";
import { mergeUsers, withStore } from "@/lib/server/file-store";
import { hashPassword } from "@/lib/server/passwords";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";

export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json();
  const email = String(body.email ?? "").toLowerCase().trim();
  const role = body.role as Role;
  if (!email || !role) {
    return NextResponse.json({ error: "Name, email and role are required." }, { status: 400 });
  }
  // The owner provisions every role; a Director of Studies provisions teaching
  // staff only. Enforced here and again inside the mutation engine.
  const allowed =
    canManageStaff(actor.role) || (canManageTeachers(actor.role) && DOS_PROVISIONABLE_ROLES.includes(role));
  if (!allowed) {
    return NextResponse.json(
      { error: canManageTeachers(actor.role) ? "You can only create teacher accounts." : "Only the school owner can create staff accounts." },
      { status: 403 },
    );
  }
  const temporaryPassword = randomBytes(9).toString("base64url");

  const result = await withStore(async (store) => {
    const state = store.schools[actor.schoolId];
    const existing = store.users.find((item) => item.email === email);
    const belongsElsewhere = Boolean(existing && !state.users.some((item) => item.id === existing!.id));

    const mutation: MutationRecord = {
      id: createId("mut"),
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      type: "staff.invite",
      payload: {
        email,
        fullName: body.fullName,
        role,
        // An account that already exists elsewhere keeps its own password —
        // this school's owner must not silently reset a foreign credential.
        passwordHash: belongsElsewhere ? undefined : await hashPassword(temporaryPassword),
        branchId: body.branchId || undefined,
      },
      createdAt: new Date().toISOString(),
      status: "syncing",
      requiresOnline: true,
    };

    // Reuse an existing account with the same email instead of creating a
    // duplicate record that the login lookup could never resolve
    // deterministically. The state is copied so a rejected invite persists
    // nothing.
    const seeded =
      belongsElsewhere && existing ? { ...state, users: [...state.users, existing] } : state;
    const applied = applyMutation(seeded, actor, mutation);
    if (!applied.ok) return applied;
    store.schools[actor.schoolId] = applied.state;
    store.users = mergeUsers(store.users, applied.state.users);
    return {
      ok: true as const,
      existingAccount: belongsElsewhere,
      state: publicState(applied.state, actor),
    };
  });

  if (!("ok" in result) || !result.ok) {
    return NextResponse.json({ error: "message" in result ? result.message : "Unable to create staff." }, { status: 400 });
  }
  if (result.existingAccount) {
    return NextResponse.json({
      ok: true,
      temporaryPassword: null,
      notice: "This person already has a SomaSchool account — it was added to this school and its current password still applies.",
      state: result.state,
    });
  }
  return NextResponse.json({
    ok: true,
    temporaryPassword,
    notice: "Share this password securely. It is shown only once.",
    state: result.state,
  });
}
