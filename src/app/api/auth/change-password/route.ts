import { NextResponse } from "next/server";
import { createId, nowIso } from "@/lib/domain/ids";
import { withStore } from "@/lib/server/file-store";
import { hashPassword, verifyPassword } from "@/lib/server/passwords";
import { getActor } from "@/lib/server/session";

export async function POST(request: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await request.json();
  const currentPassword = String(body.currentPassword ?? "");
  const newPassword = String(body.newPassword ?? "");
  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: "Your current password and a new password are required." }, { status: 400 });
  }
  if (newPassword.length < 10) {
    return NextResponse.json({ error: "Use a password of at least 10 characters." }, { status: 400 });
  }
  if (currentPassword === newPassword) {
    return NextResponse.json({ error: "Choose a password different from your current one." }, { status: 400 });
  }

  const result = await withStore(async (store) => {
    const user = store.users.find((item) => item.id === actor.userId);
    if (!user) return { error: "Account not found.", status: 404 };
    const verified = await verifyPassword(currentPassword, user.passwordHash);
    if (!verified) return { error: "Your current password is incorrect.", status: 400 };

    const passwordHash = await hashPassword(newPassword);
    // Update the global login index and every school-state copy of the
    // account (one person can belong to several schools).
    for (const account of store.users) {
      if (account.id === user.id) {
        account.passwordHash = passwordHash;
        account.mustChangePassword = false;
      }
    }
    for (const school of Object.values(store.schools)) {
      for (const account of school.users) {
        if (account.id === user.id) {
          account.passwordHash = passwordHash;
          account.mustChangePassword = false;
        }
      }
      if (school.school.id === actor.schoolId) {
        school.auditLogs = [
          ...school.auditLogs,
          {
            id: createId("aud"),
            schoolId: actor.schoolId,
            actorUserId: actor.userId,
            action: "password.change",
            entityType: "user",
            entityId: user.id,
            createdAt: nowIso(),
          },
        ];
      }
    }
    return { ok: true as const };
  });

  if (!("ok" in result)) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true });
}
