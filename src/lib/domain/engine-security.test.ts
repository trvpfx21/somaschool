import { describe, expect, it } from "vitest";
import { publicState } from "@/lib/server/public-state";
import { applyMutation, emptySchoolState } from "./engine";
import { apply, applyDenied, fixture } from "./test-support";
import type { SchoolState } from "./types";

describe("legacy persisted state", () => {
  // Stores written before a feature shipped lack its collections entirely —
  // this mirrors the real `.data/authoritative-store.json` schools from before
  // branches existed. Loading must normalize, or `/api/state` throws a 500 and
  // the client renders an old snapshot that crashes feature screens.
  it("normalizes a pre-branches store so the server projection works", () => {
    const { state } = fixture();
    const legacy = JSON.parse(JSON.stringify(state)) as Partial<SchoolState>;
    delete legacy.branches;
    delete legacy.departments;
    delete legacy.combinations;
    delete legacy.staffProfiles;
    delete legacy.periods;
    delete legacy.rooms;
    delete legacy.timetableVersions;
    delete legacy.timetableLessons;
    delete legacy.educationLevels;

    const migrated = emptySchoolState(legacy as SchoolState);
    expect(migrated.branches).toEqual([]);
    expect(migrated.staffProfiles).toEqual([]);
    // Existing data survives the migration untouched.
    expect(migrated.students).toHaveLength(state.students.length);
    expect(migrated.school.id).toBe(state.school.id);

    const owner = { userId: state.users[0].id, schoolId: state.school.id, role: "owner" as const, email: state.users[0].email, fullName: state.users[0].fullName };
    const snapshot = publicState(migrated, owner);
    expect(snapshot.branches).toEqual([]);
    expect(snapshot.students).toHaveLength(state.students.length);
  });
});

describe("school isolation", () => {
  it("rejects actors whose school does not match the state", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const outsider = { ...owner, schoolId: "sch_someone_else" };
    const denial = applyDenied(
      state,
      outsider,
      record(owner, "school.update", { name: "Hijacked School" }),
      "school_mismatch",
    );
    expect(denial.code).toBe("school_mismatch");
    expect(state.school.name).toBe("Demonstration Primary School");
  });
});

describe("idempotency", () => {
  it("applies each mutation id at most once", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const mutation = record(owner, "school.update", { name: "Renamed School" });

    const first = applyMutation(state, owner, mutation);
    if (!first.ok) throw new Error(first.message);
    expect(first.state.school.name).toBe("Renamed School");

    const replay = applyMutation(first.state, owner, mutation);
    if (!replay.ok) throw new Error(replay.message);
    expect(replay.warning).toBe("Already processed");
    expect(replay.state.school.version).toBe(first.state.school.version);
    expect(replay.state.processedMutationIds).toContain(mutation.id);
  });
});

describe("registration permissions", () => {
  it("lets the secretary register students and blocks teachers", () => {
    const { state, actor, record } = fixture();
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const teacher = actor("teacher");
    applyDenied(
      state,
      teacher,
      record(teacher, "student.create", { admissionNumber: "DPS/2026/900", firstName: "T", lastName: "Ch" }),
    );

    const secretary = actor("secretary");
    const next = apply(
      state,
      secretary,
      record(secretary, "student.create", {
        admissionNumber: "DPS/2026/900",
        firstName: "Alice",
        lastName: "Atuhaire",
        classId: p6.id,
      }),
    );
    expect(next.students).toHaveLength(4);
    expect(next.enrollments).toHaveLength(4);
    const created = next.students.find((item) => item.admissionNumber === "DPS/2026/900");
    expect(created?.currentEnrollmentId).toBeDefined();

    applyDenied(
      next,
      secretary,
      record(secretary, "student.create", { admissionNumber: "DPS/2026/900", firstName: "Dup", lastName: "Licate" }),
      "duplicate",
    );
  });

  it("auto-assigns the next admission number when none is supplied", () => {
    const { state, actor, record } = fixture();
    const secretary = actor("secretary");
    const first = apply(
      state,
      secretary,
      record(secretary, "student.create", { firstName: "Auto", lastName: "One" }),
    );
    const created = first.students[first.students.length - 1];
    // The demo rule is PREFIX(-BRANCH)-YEAR-0000; this fixture's branch has no
    // shortcode, so it formats as SMS-2026-0004.
    expect(created.admissionNumber).toMatch(/^SMS(-(\w+))?-(\d{4})-(\d{4})$/);
    expect(Number(created.admissionNumber.split("-").at(-1))).toBeGreaterThan(0);

    const second = apply(
      first,
      secretary,
      record(secretary, "student.create", { firstName: "Auto", lastName: "Two" }),
    );
    const next = second.students[second.students.length - 1];
    expect(next.admissionNumber).not.toBe(created.admissionNumber);
    const numbers = second.students.map((item) => item.admissionNumber);
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});

describe("attendance permissions", () => {
  it("restricts entry to assigned classes and permitted roles", () => {
    const { state, actor, record } = fixture();
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const teacher = actor("teacher");

    const allowed = apply(
      state,
      teacher,
      record(teacher, "attendance.save", {
        classId: p7.id,
        date: "2026-06-01",
        records: [{ studentId: state.enrollments[0].studentId, status: "present" }],
      }),
    );
    expect(allowed.attendanceSessions).toHaveLength(1);
    expect(allowed.attendanceRecords).toHaveLength(1);

    applyDenied(
      state,
      teacher,
      record(teacher, "attendance.save", {
        classId: p6.id,
        date: "2026-06-01",
        records: [{ studentId: state.enrollments[2].studentId, status: "present" }],
      }),
    );

    const cashier = actor("cashier");
    applyDenied(state, cashier, record(cashier, "attendance.save", { classId: p7.id, date: "2026-06-01", records: [] }));
  });
});

describe("teacher assignment boundaries", () => {
  it("creates assessments only for the assigned class and subject", () => {
    const { state, actor, record } = fixture();
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const math = state.subjects.find((item) => item.code === "MATH")!;
    const eng = state.subjects.find((item) => item.code === "ENG")!;
    const teacher = actor("teacher");

    const created = apply(
      state,
      teacher,
      record(teacher, "assessment.create", { name: "Math quiz", assessmentType: "quiz", classId: p7.id, subjectId: math.id }),
    );
    expect(created.assessments).toHaveLength(1);
    expect(created.marks).toHaveLength(2);

    applyDenied(state, teacher, record(teacher, "assessment.create", { name: "X", classId: p7.id, subjectId: eng.id }));
    applyDenied(state, teacher, record(teacher, "assessment.create", { name: "X", classId: p6.id, subjectId: math.id }));

    const cashier = actor("cashier");
    applyDenied(state, cashier, record(cashier, "assessment.create", { name: "X", classId: p7.id, subjectId: math.id }));
  });

  it("blocks edits to another teacher's marks", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const math = state.subjects.find((item) => item.code === "MATH")!;
    const created = apply(
      state,
      owner,
      record(owner, "assessment.create", { name: "Owner exam", classId: p7.id, subjectId: math.id }),
    );
    const assessmentId = created.assessments[0].id;
    const studentId = created.enrollments.find((item) => item.classId === p7.id)!.studentId;
    const teacher = actor("teacher");
    applyDenied(
      created,
      teacher,
      record(teacher, "marks.saveDraft", { assessmentId, scores: [{ studentId, score: 55 }] }),
    );
  });
});

describe("marks workflow enforcement", () => {
  it("walks draft → submitted → approved → published with role and online checks", () => {
    const { state, actor, record } = fixture();
    const teacher = actor("teacher");
    const dos = actor("dos");
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const math = state.subjects.find((item) => item.code === "MATH")!;
    const studentIds = state.enrollments.filter((item) => item.classId === p7.id).map((item) => item.studentId);

    let next = apply(
      state,
      teacher,
      record(teacher, "assessment.create", { name: "Term paper", classId: p7.id, subjectId: math.id }),
    );
    const assessmentId = next.assessments[0].id;

    // Submission is blocked while scores are missing.
    applyDenied(next, teacher, record(teacher, "marks.transition", { assessmentId, toStatus: "submitted" }), "invalid");

    next = apply(
      next,
      teacher,
      record(teacher, "marks.saveDraft", {
        assessmentId,
        scores: studentIds.map((id, index) => ({ studentId: id, score: index === 0 ? 80 : 70 })),
      }),
    );
    next = apply(next, teacher, record(teacher, "marks.transition", { assessmentId, toStatus: "submitted" }));
    expect(next.assessments[0].status).toBe("submitted");

    // Teachers can neither approve nor publish.
    applyDenied(next, teacher, record(teacher, "marks.transition", { assessmentId, toStatus: "approved" }));
    applyDenied(next, teacher, record(teacher, "marks.transition", { assessmentId, toStatus: "published" }));

    // DOS approval and publication require a live server connection.
    applyDenied(
      next,
      dos,
      record(dos, "marks.transition", { assessmentId, toStatus: "approved" }, { requiresOnline: false }),
      "online_required",
    );
    next = apply(next, dos, record(dos, "marks.transition", { assessmentId, toStatus: "approved" }));
    applyDenied(
      next,
      dos,
      record(dos, "marks.transition", { assessmentId, toStatus: "published" }, { requiresOnline: false }),
      "online_required",
    );
    next = apply(next, dos, record(dos, "marks.transition", { assessmentId, toStatus: "published" }));
    expect(next.assessments[0].status).toBe("published");

    // Reopening published results requires a stated reason.
    applyDenied(next, dos, record(dos, "marks.transition", { assessmentId, toStatus: "draft" }), "invalid");
    next = apply(
      next,
      dos,
      record(dos, "marks.transition", { assessmentId, toStatus: "draft", reason: "Score dispute rechecked" }),
    );
    expect(next.assessments[0].status).toBe("draft");
    expect(next.resultActions.at(-1)?.reason).toBe("Score dispute rechecked");
  });
});

describe("staff management", () => {
  it("only the owner manages accounts, with reasons and no self-lockout", () => {
    const { state, actor, record } = fixture();
    const headteacher = actor("headteacher");
    applyDenied(state, headteacher, record(headteacher, "staff.invite", { email: "new@somaschool.local", role: "teacher" }));

    const owner = actor("owner");
    const invited = apply(
      state,
      owner,
      record(owner, "staff.invite", {
        email: "new.teacher@somaschool.local",
        fullName: "New Teacher",
        role: "teacher",
        passwordHash: "hash-temp-1",
      }),
    );
    expect(invited.users).toHaveLength(7);
    expect(invited.memberships).toHaveLength(7);
    expect(invited.notifications).toHaveLength(1);
    expect(invited.users.find((item) => item.email === "new.teacher@somaschool.local")?.passwordHash).toBe(
      "hash-temp-1",
    );

    applyDenied(
      invited,
      owner,
      record(owner, "staff.invite", { email: "new.teacher@somaschool.local", role: "teacher" }),
      "duplicate",
    );

    const ownMembership = invited.memberships.find((item) => item.userId === owner.userId)!;
    applyDenied(
      invited,
      owner,
      record(owner, "staff.deactivate", { membershipId: ownMembership.id, reason: "Trying self" }),
      "invalid",
    );

    const invitedUser = invited.users.find((item) => item.email === "new.teacher@somaschool.local")!;
    const invitedMembership = invited.memberships.find((item) => item.userId === invitedUser.id)!;
    applyDenied(invited, owner, record(owner, "staff.deactivate", { membershipId: invitedMembership.id }), "invalid");

    const deactivated = apply(
      invited,
      owner,
      record(owner, "staff.deactivate", { membershipId: invitedMembership.id, reason: "Left the school" }),
    );
    expect(deactivated.memberships.find((item) => item.id === invitedMembership.id)?.active).toBe(false);
    expect(
      deactivated.auditLogs.some((item) => item.action === "staff.deactivate" && item.reason === "Left the school"),
    ).toBe(true);

    const teacher = actor("teacher");
    applyDenied(deactivated, teacher, record(teacher, "staff.deactivate", { membershipId: invitedMembership.id, reason: "x" }));

    // Re-inviting a deactivated member rotates the account to the freshly
    // shown temporary password, so the printed password actually works.
    const reprovisioned = apply(
      deactivated,
      owner,
      record(owner, "staff.invite", {
        email: "new.teacher@somaschool.local",
        fullName: "New Teacher",
        role: "teacher",
        passwordHash: "hash-temp-2",
      }),
    );
    const reprovisionedUser = reprovisioned.users.find(
      (item) => item.email === "new.teacher@somaschool.local",
    )!;
    expect(reprovisionedUser.passwordHash).toBe("hash-temp-2");
    expect(reprovisionedUser.mustChangePassword).toBe(true);
    expect(
      reprovisioned.memberships.filter((item) => item.userId === reprovisionedUser.id && item.active),
    ).toHaveLength(1);
  });

  it("owner restores and removes deactivated memberships", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const headteacher = actor("headteacher");

    const invited = apply(
      state,
      owner,
      record(owner, "staff.invite", {
        email: "cycle.user@somaschool.local",
        fullName: "Cycle User",
        role: "bursar",
        passwordHash: "hash-cycle-1",
      }),
    );
    const user = invited.users.find((item) => item.email === "cycle.user@somaschool.local")!;
    const membership = invited.memberships.find((item) => item.userId === user.id)!;
    const deactivated = apply(
      invited,
      owner,
      record(owner, "staff.deactivate", { membershipId: membership.id, reason: "On leave" }),
    );

    // Reactivation and removal are owner-only.
    applyDenied(
      deactivated,
      headteacher,
      record(headteacher, "staff.reactivate", { membershipId: membership.id }),
    );
    applyDenied(
      deactivated,
      headteacher,
      record(headteacher, "staff.remove", { membershipId: membership.id, reason: "x" }),
    );

    // Removal only works on deactivated memberships, with a reason, never self.
    const activeMembership = deactivated.memberships.find((item) => item.role === "dos")!;
    applyDenied(deactivated, owner, record(owner, "staff.remove", { membershipId: activeMembership.id, reason: "x" }), "invalid");
    applyDenied(deactivated, owner, record(owner, "staff.remove", { membershipId: membership.id }), "invalid");
    const ownMembership = deactivated.memberships.find((item) => item.userId === owner.userId)!;
    applyDenied(deactivated, owner, record(owner, "staff.remove", { membershipId: ownMembership.id, reason: "x" }), "invalid");

    // Reactivation restores access with an audit entry and a notification.
    const restored = apply(deactivated, owner, record(owner, "staff.reactivate", { membershipId: membership.id }));
    expect(restored.memberships.find((item) => item.id === membership.id)?.active).toBe(true);
    expect(restored.auditLogs.at(-1)).toMatchObject({ action: "staff.reactivate" });
    expect(restored.notifications.some((item) => item.userId === user.id && item.title === "Access restored")).toBe(true);
    expect(
      applyMutation(restored, owner, record(owner, "staff.reactivate", { membershipId: membership.id })),
    ).toMatchObject({ ok: true, warning: "Already active" });

    // Deactivate again, then remove: membership gone, account and audit kept.
    const deactivatedAgain = apply(
      restored,
      owner,
      record(owner, "staff.deactivate", { membershipId: membership.id, reason: "Left" }),
    );
    const removed = apply(
      deactivatedAgain,
      owner,
      record(owner, "staff.remove", { membershipId: membership.id, reason: "Left the school" }),
    );
    expect(removed.memberships.some((item) => item.id === membership.id)).toBe(false);
    expect(removed.users.some((item) => item.id === user.id)).toBe(true);
    expect(removed.auditLogs.some((item) => item.action === "staff.remove")).toBe(true);
  });

  it("refuses to create a staff account that has no password", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    applyDenied(
      state,
      owner,
      record(owner, "staff.invite", { email: "nopass@somaschool.local", role: "teacher" }),
      "invalid",
    );
    expect(state.users.some((item) => item.email === "nopass@somaschool.local")).toBe(false);
    expect(state.memberships.some((item) => item.role === "teacher" && item.active)).toBe(true);
  });
});

describe("school settings", () => {
  it("only the owner changes school settings, and it is audited", () => {
    const { state, actor, record } = fixture();
    const headteacher = actor("headteacher");
    applyDenied(state, headteacher, record(headteacher, "school.update", { name: "Renamed" }));

    const owner = actor("owner");
    const next = apply(state, owner, record(owner, "school.update", { name: "SomaSchool Kampala" }));
    expect(next.school.name).toBe("SomaSchool Kampala");
    expect(next.auditLogs.at(-1)?.action).toBe("school.update");
  });
});

describe("role-filtered server projection", () => {
  it("teachers only see their classes, subjects, students and marks", () => {
    const { state, actor, record } = fixture();
    const teacher = actor("teacher");
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const math = state.subjects.find((item) => item.code === "MATH")!;

    let next = apply(
      state,
      teacher,
      record(teacher, "assessment.create", { name: "Class quiz", classId: p7.id, subjectId: math.id }),
    );
    const assessmentId = next.assessments[0].id;
    const studentIds = next.enrollments.filter((item) => item.classId === p7.id).map((item) => item.studentId);
    next = apply(
      next,
      teacher,
      record(teacher, "marks.saveDraft", { assessmentId, scores: studentIds.map((id) => ({ studentId: id, score: 75 })) }),
    );

    const view = publicState(next, teacher);
    expect(view.students).toHaveLength(2);
    expect(view.classes.map((item) => item.name)).toEqual(["P.7"]);
    expect(view.subjects.map((item) => item.code)).toEqual(["MATH"]);
    expect(view.marks).toHaveLength(2);
    expect(view.marks.every((item) => item.teacherUserId === teacher.userId)).toBe(true);
    expect(view.auditLogs).toEqual([]);
    expect(view.payments).toEqual([]);
    expect(view.charges).toEqual([]);
    expect(view.feeStructures).toEqual([]);
  });

  it("cashiers see no marks, assessments or audit logs", () => {
    const { state, actor } = fixture();
    const view = publicState(state, actor("cashier"));
    expect(view.students).toHaveLength(3);
    expect(view.marks).toEqual([]);
    expect(view.assessments).toEqual([]);
    expect(view.resultActions).toEqual([]);
    expect(view.auditLogs).toEqual([]);
    expect(view.payments).toEqual([]);
  });

  it("the bursar sees financial records that teachers cannot", () => {
    const { state, actor } = fixture();
    const teacherView = publicState(state, actor("teacher"));
    expect(teacherView.charges).toEqual([]);
    expect(teacherView.feeStructures).toEqual([]);

    const bursarView = publicState(state, actor("bursar"));
    expect(bursarView.charges).toHaveLength(2);
    expect(bursarView.feeStructures).toHaveLength(1);
    expect(bursarView.students).toHaveLength(3);
  });
});
