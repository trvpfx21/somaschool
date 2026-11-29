import { NextResponse } from "next/server";
import { publicState } from "@/lib/server/public-state";
import { getActor } from "@/lib/server/session";
import { withStore } from "@/lib/server/file-store";

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const snapshot = await withStore((store) => {
    const state = store.schools[actor.schoolId];
    if (!state) return null;
    return publicState(state, actor);
  });
  if (!snapshot) return NextResponse.json({ error: "School not found." }, { status: 404 });
  return NextResponse.json(snapshot);
}
