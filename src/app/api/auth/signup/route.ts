import { NextResponse } from "next/server";
import { emptySchoolState } from "@/lib/domain/engine";
import { DEFAULT_UGANDA_STYLE_SCALE } from "@/lib/domain/grading";
import { createId, nowIso } from "@/lib/domain/ids";
import { withStore } from "@/lib/server/file-store";
import { hashPassword } from "@/lib/server/passwords";
import { createSession } from "@/lib/server/session";

export async function POST(request: Request) {
  const body = await request.json();
  const email = String(body.email ?? "").toLowerCase().trim();
  const password = String(body.password ?? "");
  const fullName = String(body.fullName ?? "").trim();
  const schoolName = String(body.schoolName ?? "").trim();
  if (!email || !password || !fullName || !schoolName) {
    return NextResponse.json({ error: "All onboarding fields are required." }, { status: 400 });
  }
  if (password.length < 10) {
    return NextResponse.json({ error: "Use a password of at least 10 characters." }, { status: 400 });
  }

  const result = await withStore(async (store) => {
    if (store.users.some((user) => user.email === email)) {
      return { error: "An account with this email already exists." };
    }
    const user = {
      id: createId("usr"),
      email,
      fullName,
      passwordHash: await hashPassword(password),
      createdAt: nowIso(),
    };
    const schoolId = createId("sch");
    const yearId = createId("year");
    const termId = createId("term");
    const branchId = createId("brn");
    store.users.push(user);
    store.schools[schoolId] = emptySchoolState({
      school: {
        id: schoolId,
        name: schoolName,
        shortName: String(body.shortName ?? schoolName.slice(0, 6)).toUpperCase(),
        timezone: "Africa/Kampala",
        currency: "UGX",
        brandColor: "#0f766e",
        academicYearId: yearId,
        termId,
        timetableConfig: { days: ["mon", "tue", "wed", "thu", "fri"], lessonDurationMinutes: 40 },
        numbering: {
          student: { prefix: "SMS", useBranchShortcode: true, useYear: true, padding: 4, next: 1 },
          teacher: { prefix: "TCH", useBranchShortcode: true, useYear: true, padding: 4, next: 1 },
        },
        createdAt: nowIso(),
        version: 1,
      },
      users: [user],
      memberships: [
        { id: createId("mem"), schoolId, userId: user.id, role: "owner", active: true, createdAt: nowIso() },
      ],
      // Every school starts with one campus so branch-scoped features work
      // immediately; further branches are added by the owner.
      branches: [
        {
          id: branchId,
          schoolId,
          name: "Main Campus",
          shortcode: String(body.shortName ?? schoolName.slice(0, 6)).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "MAIN",
          isMain: true,
          active: true,
          createdAt: nowIso(),
        },
      ],
      educationLevels: [
        // Pre-primary sits before Primary 1 in the Ugandan system; its code is
        // checked longest-first so "PP1" classes resolve to it, not to Primary.
        { id: createId("lvl"), schoolId, name: "Pre-primary", code: "PP", order: 0, active: true },
        { id: createId("lvl"), schoolId, name: "Primary", code: "P", order: 1, active: true },
        { id: createId("lvl"), schoolId, name: "Ordinary Level", code: "O", order: 2, active: true },
        { id: createId("lvl"), schoolId, name: "Advanced Level", code: "A", order: 3, active: true },
      ],
      academicYears: [
        { id: yearId, schoolId, name: "2026", startsOn: "2026-02-02", endsOn: "2026-12-04", isCurrent: true },
      ],
      terms: [
        {
          id: termId,
          schoolId,
          academicYearId: yearId,
          name: "Term 1",
          startsOn: "2026-02-02",
          endsOn: "2026-05-08",
          isCurrent: true,
        },
        // Ugandan schools run three terms; the other two are suggested up
        // front and stay fully editable like any other term.
        {
          id: createId("term"),
          schoolId,
          academicYearId: yearId,
          name: "Term 2",
          startsOn: "2026-05-18",
          endsOn: "2026-08-14",
          isCurrent: false,
        },
        {
          id: createId("term"),
          schoolId,
          academicYearId: yearId,
          name: "Term 3",
          startsOn: "2026-09-07",
          endsOn: "2026-12-04",
          isCurrent: false,
        },
      ],
      gradingScales: [{ id: createId("grd"), schoolId, ...DEFAULT_UGANDA_STYLE_SCALE }],
    });
    return { userId: user.id, schoolId };
  });

  if ("error" in result && result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  await createSession(result.userId!, result.schoolId!);
  return NextResponse.json({ ok: true });
}
