import { cookies } from "next/headers";
import { createId } from "@/lib/domain/ids";
import type { Actor } from "@/lib/domain/types";
import { withStore } from "./file-store";

const COOKIE = "somaschool_session";

export async function createSession(userId: string, schoolId: string) {
  const token = createId("ses");
  await withStore((store) => {
    store.sessions.push({ token, userId, schoolId, createdAt: new Date().toISOString() });
  });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 14,
  });
  return token;
}

export async function clearSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await withStore((store) => {
      store.sessions = store.sessions.filter((item) => item.token !== token);
    });
  }
  jar.delete(COOKIE);
}

export async function getActor(): Promise<Actor | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  return withStore((store) => {
    const session = store.sessions.find((item) => item.token === token);
    if (!session) return null;
    const user = store.users.find((item) => item.id === session.userId);
    const school = store.schools[session.schoolId];
    const membership = school?.memberships.find(
      (item) => item.userId === session.userId && item.active && !item.suspended,
    );
    if (!user || !school || !membership) return null;
    return {
      userId: user.id,
      schoolId: school.school.id,
      role: membership.role,
      email: user.email,
      fullName: user.fullName,
      branchIds: membership.branchIds,
      mustChangePassword: Boolean(user.mustChangePassword),
    };
  });
}
