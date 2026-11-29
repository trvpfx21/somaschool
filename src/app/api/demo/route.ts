import { NextResponse } from "next/server";
import { demonstrationState } from "@/lib/domain/seed";
import { withStore } from "@/lib/server/file-store";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";

export async function POST() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (actor.role !== "owner") {
    return NextResponse.json({ error: "Only the owner can load demonstration data." }, { status: 403 });
  }
  const loaded = await withStore((store) => {
    const current = store.schools[actor.schoolId];
    const owner = store.users.find((item) => item.id === actor.userId);
    if (!current || !owner) return null;
    const demo = demonstrationState(owner, `${current.school.name} (demo data)`);
    demo.school.id = current.school.id;
    demo.school.name = current.school.name;
    // Every record built by the demonstration seed carries the seed school's id;
    // this school is a different one. Point each school-scoped collection at the
    // signed-in owner's school so role and branch checks (student portal accounts,
    // library, promotion) resolve the records they are asked to act on.
    for (const [key, value] of Object.entries(demo)) {
      if (!Array.isArray(value)) continue;
      (demo as unknown as Record<string, unknown>)[key] = value.map((item) =>
        item && typeof item === "object" && "schoolId" in item ? { ...item, schoolId: current.school.id } : item,
      );
    }
    // The school's own directory keeps the ids its memberships, teaching
    // assignments and marks were generated with. Swapping in an account from an
    // earlier demonstration load (same shared email, different id) pointed every
    // relationship at a user who was no longer in the directory, so staff names
    // disappeared everywhere: "Unknown" on the Teaching table, "Teacher
    // removed" on the timetable. A login account is only added while that email
    // is still free — an email already taken belongs to the school that loaded
    // the demonstration data first.
    let created = 0;
    let alreadyTaken = 0;
    for (const user of demo.users) {
      const emailTaken = store.users.some((item) => item.email === user.email && item.id !== user.id);
      if (emailTaken) {
        alreadyTaken += 1;
        continue;
      }
      if (!store.users.some((item) => item.id === user.id)) {
        store.users.push(user);
        created += 1;
      }
    }
    store.schools[actor.schoolId] = {
      ...demo,
      school: { ...demo.school, id: current.school.id, name: current.school.name },
    };
    return { snapshot: publicState(store.schools[actor.schoolId], actor), created, alreadyTaken };
  });
  if (!loaded) return NextResponse.json({ error: "School not found." }, { status: 404 });
  const notice = loaded.alreadyTaken
    ? `Demonstration records loaded. ${loaded.created} demonstration staff account(s) were created to share the owner's current password; ${loaded.alreadyTaken} already belong to an earlier demonstration load, so those staff appear in the directory without a sign-in of their own.`
    : "Demonstration records loaded. Demo staff share the owner's current password until they are reset.";
  return NextResponse.json({
    ok: true,
    notice,
    state: loaded.snapshot,
  });
}
