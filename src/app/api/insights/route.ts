import { NextResponse } from "next/server";
import { getActor } from "@/lib/server/session";

/**
 * Server-side bridge to the Python API.
 *
 * The browser never talks to the Python service directly: this route keeps the
 * actor check, passes only the actor's own school id, and degrades to a clear
 * "unavailable" answer when the Python service is not running.
 */
const PY_API = process.env.PY_API_URL ?? "http://127.0.0.1:8000";

export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const year = new Date().getFullYear();
  try {
    const [summaryResponse, calendarResponse] = await Promise.all([
      fetch(`${PY_API}/api/py/schools/${encodeURIComponent(actor.schoolId)}/summary`, {
        signal: AbortSignal.timeout(2500),
        cache: "no-store",
      }),
      fetch(`${PY_API}/api/py/uganda/calendar/${year}`, {
        signal: AbortSignal.timeout(2500),
        cache: "no-store",
      }),
    ]);
    if (!summaryResponse.ok) {
      return NextResponse.json({ available: false, reason: "no-school" });
    }
    const summary = await summaryResponse.json();
    const calendar = calendarResponse.ok ? await calendarResponse.json() : { year, terms: [] };
    return NextResponse.json({ available: true, summary, calendar });
  } catch {
    return NextResponse.json({ available: false, reason: "offline" });
  }
}
