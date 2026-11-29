import { NextResponse } from "next/server";
import { withStore } from "@/lib/server/file-store";
import { verifyPassword } from "@/lib/server/passwords";
import { createSession } from "@/lib/server/session";

export async function POST(request: Request) {
  const body = await request.json();
  // Staff sign in with their email, students with the username the school
  // issued (usually the admission number). One field accepts either.
  const identifier = String(body.username ?? body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const found = await withStore(async (store) => {
    const user = store.users.find(
      (item) => item.email === identifier || item.username?.toLowerCase() === identifier,
    );
    if (!user) return null;
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) return null;
    const memberships = Object.values(store.schools)
      .flatMap((school) => school.memberships)
      .filter((item) => item.userId === user.id);
    const active = memberships.find((item) => item.active && !item.suspended);
    if (!active) {
      // A suspended student is told plainly why they cannot get in — they are
      // expected to contact the school office. Other suspended accounts keep
      // the neutral answer so an outsider learns nothing from the response.
      const suspendedStudent = memberships.find((item) => item.role === "student" && item.suspended);
      return suspendedStudent ? { suspended: true as const } : null;
    }
    // Shown on the student account screen as "last login".
    user.lastLoginAt = new Date().toISOString();
    return { userId: user.id, schoolId: active.schoolId };
  });
  if (!found) {
    return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
  }
  if ("suspended" in found) {
    return NextResponse.json(
      {
        error:
          "This student account has been suspended. Your records are safe, but you cannot sign in. Please contact the school office.",
        code: "suspended",
      },
      { status: 403 },
    );
  }
  await createSession(found.userId, found.schoolId);
  return NextResponse.json({ ok: true });
}
