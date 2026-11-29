import { describe, expect, it } from "vitest";
import { publicState } from "@/lib/server/public-state";
import { applyMutation } from "./engine";
import { libraryForStaff, libraryForStudent, resourceVisibleToStudent } from "./library";
import { apply, applyDenied, fixture } from "./test-support";
import type { Actor, LibraryResource, SchoolState, Student } from "./types";

function upload(state: SchoolState, actor: Actor, record: ReturnType<typeof fixture>["record"], classIds: string[], extra: Record<string, unknown> = {}) {
  return applyMutation(
    state,
    actor,
    record(actor, "library.create", {
      id: `lib_${Math.random().toString(36).slice(2)}`,
      title: "Fractions revision notes",
      category: "notes",
      classIds,
      subjectId: state.subjects[0].id,
      topic: "Fractions",
      fileName: "fractions.pdf",
      contentType: "application/pdf",
      byteSize: 1024,
      storageKey: `lib_${Math.random().toString(36).slice(2)}.pdf`,
      ...extra,
    }),
  );
}

function createStudentAccount(
  state: SchoolState,
  actor: Actor,
  record: ReturnType<typeof fixture>["record"],
  student: Student,
  username = "sms.test.0001",
) {
  const next = apply(
    state,
    actor,
    record(actor, "student.account.create", { studentId: student.id, username, passwordHash: "salt:hash" }),
  );
  const user = next.users.find((item) => item.id === next.students.find((entry) => entry.id === student.id)!.userId)!;
  const membership = next.memberships.find((item) => item.userId === user.id)!;
  const actorForStudent: Actor = {
    userId: user.id,
    schoolId: next.school.id,
    role: "student",
    email: user.email,
    fullName: user.fullName,
    branchIds: membership.branchIds,
  };
  return { state: next, user, studentActor: actorForStudent };
}

describe("digital library uploads", () => {
  it("publishes academic leadership uploads immediately and queues teacher uploads for review", () => {
    const { state, actor, record } = fixture();
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const dos = actor("dos");
    const teacher = actor("teacher");

    const byDos = upload(state, dos, record, [p7.id]);
    expect(byDos.ok).toBe(true);
    if (!byDos.ok) return;
    const dosResource = byDos.state.libraryResources[0];
    expect(dosResource.status).toBe("published");
    expect(dosResource.uploadedByUserId).toBe(dos.userId);

    const byTeacher = upload(byDos.state, teacher, record, [p7.id]);
    expect(byTeacher.ok).toBe(true);
    if (!byTeacher.ok) return;
    const teacherResource = byTeacher.state.libraryResources.find((item) => item.uploadedByUserId === teacher.userId)!;
    expect(teacherResource.status).toBe("pending");
  });

  it("rejects uploads for classes and subjects the teacher does not teach", () => {
    const { state, actor, record } = fixture();
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const teacher = actor("teacher");
    const denied = upload(state, teacher, record, [p6.id]);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.message).toContain("classes you teach");
  });

  it("enforces file type and size limits", () => {
    const { state, actor, record } = fixture();
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const dos = actor("dos");

    const wrongType = upload(state, dos, record, [p7.id], { contentType: "text/html" });
    expect(wrongType.ok).toBe(false);

    const tooBig = upload(state, dos, record, [p7.id], { byteSize: 40 * 1024 * 1024 });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.message).toContain("MB");
  });

  it("lets only academic leadership publish, and keeps a teacher's own upload editable", () => {
    const { state, actor, record } = fixture();
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const dos = actor("dos");
    const teacher = actor("teacher");
    const uploaded = upload(state, teacher, record, [p7.id]);
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    const resource = uploaded.state.libraryResources[0];

    const teacherPublish = applyMutation(
      uploaded.state,
      teacher,
      record(teacher, "library.status", { resourceId: resource.id, status: "published" }),
    );
    expect(teacherPublish.ok).toBe(false);

    const published = apply(
      uploaded.state,
      dos,
      record(dos, "library.status", { resourceId: resource.id, status: "published" }),
    );
    expect(published.libraryResources[0].status).toBe("published");
    expect(published.libraryResources[0].reviewedByUserId).toBe(dos.userId);

    const removedByOtherTeacher = applyMutation(
      published,
      actor("bursar"),
      record(actor("bursar"), "library.remove", { resourceId: resource.id }),
    );
    expect(removedByOtherTeacher.ok).toBe(false);

    const removed = apply(published, dos, record(dos, "library.remove", { resourceId: resource.id }));
    expect(removed.libraryResources).toHaveLength(0);
  });
});

describe("student library access", () => {
  it("shows a student only published material for their own class", () => {
    const { state, actor, record } = fixture();
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const dos = actor("dos");
    const p7Student = state.students.find(
      (item) => state.enrollments.find((entry) => entry.studentId === item.id && entry.isCurrent)!.classId === p7.id,
    )!;

    const first = upload(state, dos, record, [p7.id]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = upload(first.state, dos, record, [p6.id], { title: "P.6-only notes" });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const third = upload(second.state, actor("teacher"), record, [p7.id], { title: "Unreviewed draft" });
    expect(third.ok).toBe(true);
    if (!third.ok) return;

    const { state: withAccount, studentActor } = createStudentAccount(third.state, dos, record, p7Student);
    const snapshot = publicState(withAccount, studentActor);

    expect(snapshot.students).toHaveLength(1);
    expect(snapshot.students[0].id).toBe(p7Student.id);
    expect(snapshot.libraryResources.map((item) => item.title)).toEqual(["Fractions revision notes"]);
    expect(snapshot.libraryResources.every((item) => item.status === "published")).toBe(true);
    // No staff-only collections leak into the portal snapshot.
    expect(snapshot.auditLogs).toHaveLength(0);
    expect(snapshot.payments).toHaveLength(0);
    expect(snapshot.charges).toHaveLength(0);
    expect(snapshot.memberships).toHaveLength(1);
    expect(snapshot.studentAccount?.username).toBe("sms.test.0001");
  });

  it("removes a document from the portal when it is unpublished", () => {
    const { state, actor, record } = fixture();
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const dos = actor("dos");
    const uploaded = upload(state, dos, record, [p7.id]);
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    const resource = uploaded.state.libraryResources[0];
    const student = state.students[0];

    expect(resourceVisibleToStudent(uploaded.state, student, resource)).toBe(true);

    const unpublished = apply(uploaded.state, dos, record(dos, "library.status", { resourceId: resource.id, status: "unpublished" }));
    const refreshed = unpublished.libraryResources[0] as LibraryResource;
    expect(resourceVisibleToStudent(unpublished, student, refreshed)).toBe(false);
    expect(libraryForStudent(unpublished, student)).toHaveLength(0);
  });

  it("gives a teacher the library for their own classes plus their uploads", () => {
    const { state, actor, record } = fixture();
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const dos = actor("dos");
    const teacher = actor("teacher");
    const p7Resource = upload(state, dos, record, [p7.id]);
    if (!p7Resource.ok) throw new Error("upload failed");
    const p6Resource = upload(p7Resource.state, dos, record, [p6.id]);
    if (!p6Resource.ok) throw new Error("upload failed");

    const visibleToTeacher = libraryForStaff(p6Resource.state, teacher).map((item) => item.id);
    expect(visibleToTeacher).toContain(p7Resource.state.libraryResources[0].id);
    expect(visibleToTeacher).not.toContain(p6Resource.state.libraryResources[1].id);
  });
});

describe("student account lifecycle", () => {
  it("creates a username login, forces a password change and blocks duplicates", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const student = state.students[0];
    const { state: created, user } = createStudentAccount(state, dos, record, student);

    expect(user.username).toBe("sms.test.0001");
    expect(user.mustChangePassword).toBe(true);
    expect(created.students[0].userId).toBe(user.id);
    const membership = created.memberships.find((item) => item.userId === user.id)!;
    expect(membership.role).toBe("student");

    const duplicate = applyMutation(
      created,
      dos,
      record(dos, "student.account.create", {
        studentId: created.students[1].id,
        username: "SMS.TEST.0001",
        passwordHash: "salt:hash",
      }),
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.message).toContain("already in use");
  });

  it("suspends without deleting records, and reactivates", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const student = state.students[0];
    const { state: created, user } = createStudentAccount(state, dos, record, student);

    const suspended = apply(
      created,
      dos,
      record(dos, "student.account.suspend", { studentId: student.id, reason: "Family requested a pause" }),
    );
    expect(suspended.memberships.find((item) => item.userId === user.id)!.suspended).toBe(true);
    expect(suspended.students.find((item) => item.id === student.id)!.status).toBe("active");
    expect(suspended.enrollments.filter((item) => item.studentId === student.id)).toHaveLength(1);

    const reactivated = apply(created, dos, record(dos, "student.account.reactivate", { studentId: student.id }));
    expect(reactivated.memberships.find((item) => item.userId === user.id)!.suspended).toBeFalsy();
  });

  it("requires a reason to suspend and blocks teachers from account management", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const student = state.students[0];
    const { state: created } = createStudentAccount(state, dos, record, student);

    const noReason = applyMutation(created, dos, record(dos, "student.account.suspend", { studentId: student.id }));
    expect(noReason.ok).toBe(false);

    applyDenied(created, actor("teacher"), record(actor("teacher"), "student.account.reset", { studentId: student.id, passwordHash: "x:y" }));
  });

  it("marks a reset password as temporary again", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const student = state.students[0];
    const { state: created, user } = createStudentAccount(state, dos, record, student);
    const cleared = {
      ...created,
      users: created.users.map((item) => (item.id === user.id ? { ...item, mustChangePassword: false } : item)),
    };
    const reset = apply(
      cleared,
      dos,
      record(dos, "student.account.reset", { studentId: student.id, passwordHash: "new:hash" }),
    );
    const after = reset.users.find((item) => item.id === user.id)!;
    expect(after.mustChangePassword).toBe(true);
    expect(after.passwordHash).toBe("new:hash");
  });
});

describe("student results visibility", () => {
  it("sends only published assessments and marks, and never another student's", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const student = state.students[0];
    const other = state.students[1];

    state.assessments.push(
      {
        id: "asm_published",
        schoolId: state.school.id,
        name: "Published exam",
        type: "exam",
        classId: p7.id,
        subjectId: state.subjects[0].id,
        academicYearId: state.academicYears[0].id,
        termId: state.terms[0].id,
        maxMarks: 100,
        weight: 1,
        teacherUserId: actor("teacher").userId,
        status: "published",
        createdAt: "2026-04-01T00:00:00.000Z",
        version: 1,
      },
      {
        id: "asm_draft",
        schoolId: state.school.id,
        name: "Draft exam",
        type: "test",
        classId: p7.id,
        subjectId: state.subjects[0].id,
        academicYearId: state.academicYears[0].id,
        termId: state.terms[0].id,
        maxMarks: 100,
        weight: 1,
        teacherUserId: actor("teacher").userId,
        status: "draft",
        createdAt: "2026-04-01T00:00:00.000Z",
        version: 1,
      },
    );
    const base = { schoolId: state.school.id, teacherUserId: actor("teacher").userId, version: 1 };
    state.marks.push(
      { ...base, id: "mrk_pub", assessmentId: "asm_published", studentId: student.id, score: 78, status: "published" },
      { ...base, id: "mrk_draft", assessmentId: "asm_draft", studentId: student.id, score: 90, status: "draft" },
      { ...base, id: "mrk_other", assessmentId: "asm_published", studentId: other.id, score: 65, status: "published" },
    );

    const { state: withAccount, studentActor } = createStudentAccount(state, dos, record, student);
    const snapshot = publicState(withAccount, studentActor);

    expect(snapshot.assessments.map((item) => item.id)).toEqual(["asm_published"]);
    expect(snapshot.marks.map((item) => item.id)).toEqual(["mrk_pub"]);
    expect(snapshot.students).toHaveLength(1);
    expect(snapshot.students[0].id).toBe(student.id);
  });
});
