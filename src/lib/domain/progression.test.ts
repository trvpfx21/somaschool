import { describe, expect, it } from "vitest";
import { applyMutation } from "./engine";
import { nextClassFor, progressionGroups } from "./progression";
import { apply, applyDenied, fixture } from "./test-support";
import type { Actor, SchoolClass, SchoolState, Student } from "./types";

const NEXT_YEAR = "year_test_next";

/** A second academic year with its first term, as the office would create it. */
function addNextYear(state: SchoolState) {
  state.academicYears.push({
    id: NEXT_YEAR,
    schoolId: state.school.id,
    name: "Next year",
    startsOn: "2027-02-01",
    endsOn: "2027-12-03",
    isCurrent: false,
    status: "open",
  });
  state.terms.push({
    id: "term_test_next",
    schoolId: state.school.id,
    academicYearId: NEXT_YEAR,
    name: "Term 1",
    startsOn: "2027-02-01",
    endsOn: "2027-05-01",
    isCurrent: false,
  });
  return NEXT_YEAR;
}

function addClass(state: SchoolState, name: string, level: number, levelId?: string): SchoolClass {
  const schoolClass: SchoolClass = {
    id: `cls_test_${name.replace(/\W/g, "")}`,
    schoolId: state.school.id,
    name,
    level,
    levelId: levelId ?? state.educationLevels[0]?.id,
    branchId: state.branches[0]?.id,
    active: true,
  };
  state.classes.push(schoolClass);
  return schoolClass;
}

function placeStudent(state: SchoolState, classId: string, streamId?: string): Student {
  const student: Student = {
    id: `stu_test_${state.students.length + 1}`,
    schoolId: state.school.id,
    admissionNumber: `SMS-TEST-000${state.students.length + 1}`,
    firstName: "Test",
    lastName: `Pupil${state.students.length + 1}`,
    status: "active",
    branchId: state.branches[0]?.id,
    createdAt: "2026-02-01T00:00:00.000Z",
    version: 1,
  };
  const enrollmentId = `enr_test_${student.id}`;
  student.currentEnrollmentId = enrollmentId;
  state.students.push(student);
  state.enrollments.push({
    id: enrollmentId,
    schoolId: state.school.id,
    studentId: student.id,
    classId,
    streamId,
    academicYearId: state.academicYears[0].id,
    termId: state.terms[0]?.id,
    branchId: state.branches[0]?.id,
    startsOn: "2026-02-01",
    isCurrent: true,
  });
  return student;
}

function rollOver(
  state: SchoolState,
  actor: Actor,
  record: ReturnType<typeof fixture>["record"],
  decisions: { studentId: string; kind: string; toClassId?: string; toStreamId?: string }[],
  extra: Record<string, unknown> = {},
) {
  return applyMutation(
    state,
    actor,
    record(actor, "progression.apply", {
      fromYearId: state.academicYears[0].id,
      toYearId: NEXT_YEAR,
      decisions,
      allowUnresolved: true,
      ...extra,
    }),
  );
}

describe("promotion defaults per Ugandan cycle", () => {
  it("moves P.6 to P.7 and treats P.7 as the end of the primary cycle", () => {
    const { state } = fixture();
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    expect(state.classes).toHaveLength(2);
    expect(p7.level).toBe(7);

    const groups = progressionGroups(state, state.academicYears[0].id);
    const p6Row = groups.find((group) => group.classId === p6.id)!.rows[0];
    const p7Row = groups.find((group) => group.classId === p7.id)!.rows[0];
    expect(p6Row.suggestedKind).toBe("promote");
    expect(p6Row.nextClass?.id).toBe(p7.id);
    expect(p7Row.suggestedKind).toBe("complete");
    expect(p7Row.nextClass).toBeUndefined();
  });

  it("does not promote a school's own P.2 into nothing when P.3 exists, and completes S.4/S.6", () => {
    const { state } = fixture();
    const ordinary = state.educationLevels.find((item) => item.name === "Ordinary Level")!;
    const advanced = state.educationLevels.find((item) => item.name === "Advanced Level")!;
    const p2 = addClass(state, "P.2", 2);
    const p3 = addClass(state, "P.3", 3);
    const s4 = addClass(state, "S.4", 4, ordinary.id);
    const s5 = addClass(state, "S.5", 5, advanced.id);
    const s6 = addClass(state, "S.6", 6, advanced.id);

    expect(nextClassFor(state, p2.id)?.id).toBe(p3.id);
    expect(nextClassFor(state, s4.id)).toBeUndefined();
    expect(nextClassFor(state, s5.id)?.id).toBe(s6.id);
    expect(nextClassFor(state, s6.id)).toBeUndefined();
  });
});

describe("end-of-year promotion", () => {
  it("P.6 → P.7 keeps the previous placement and starts a new one", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const p6Enrollment = state.enrollments.find((entry) => entry.classId === p6.id)!;
    const student = state.students.find((item) => item.id === p6Enrollment.studentId)!;
    const dos = actor("dos");

    const result = rollOver(state, dos, record, [{ studentId: student.id, kind: "promote", toClassId: p7.id }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const placements = result.state.enrollments.filter((item) => item.studentId === student.id);
    expect(placements).toHaveLength(2);
    const previous = placements.find((item) => item.academicYearId === state.academicYears[0].id)!;
    const current = placements.find((item) => item.academicYearId === NEXT_YEAR)!;
    expect(previous.isCurrent).toBe(false);
    expect(previous.endsOn).toBe(state.academicYears[0].endsOn);
    expect(current.classId).toBe(p7.id);
    expect(current.isCurrent).toBe(true);
    expect(result.state.students.find((item) => item.id === student.id)!.currentEnrollmentId).toBe(current.id);
    const recorded = result.state.promotionDecisions.filter((item) => item.studentId === student.id);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ kind: "promote", status: "applied", toClassId: p7.id });
  });

  it("repeating a class keeps the student in the same class in the new year", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const p2 = addClass(state, "P.2", 2);
    const student = placeStudent(state, p2.id);
    const dos = actor("dos");

    const result = rollOver(state, dos, record, [{ studentId: student.id, kind: "repeat", toClassId: p2.id }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const current = result.state.enrollments.find(
      (item) => item.studentId === student.id && item.academicYearId === NEXT_YEAR,
    );
    expect(current?.classId).toBe(p2.id);
    expect(result.state.students.find((item) => item.id === student.id)!.status).toBe("active");
  });

  it("completing P.7 graduates the student and adds no new placement", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const student = state.students.find((item) => item.status === "active" && item.id === state.students[0].id)!;
    const before = state.enrollments.filter((item) => item.studentId === student.id).length;
    const dos = actor("dos");

    const result = rollOver(state, dos, record, [{ studentId: student.id, kind: "complete" }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.students.find((item) => item.id === student.id)!.status).toBe("graduated");
    expect(result.state.enrollments.filter((item) => item.studentId === student.id)).toHaveLength(before);
    expect(result.state.enrollments.filter((item) => item.studentId === student.id).every((item) => !item.isCurrent)).toBe(true);
  });

  it("carries a stream with the same name into the promoted class", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const eastInP7 = state.streams.find((item) => item.classId === p7.id)!;
    state.streams.push({ id: "str_test_east_p6", schoolId: state.school.id, classId: p6.id, name: "East", active: true });
    const student = placeStudent(state, p6.id, "str_test_east_p6");
    const dos = actor("dos");

    const result = rollOver(state, dos, record, [
      { studentId: student.id, kind: "promote", toClassId: p7.id, toStreamId: eastInP7.id },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const current = result.state.enrollments.find(
      (item) => item.studentId === student.id && item.academicYearId === NEXT_YEAR,
    );
    expect(current?.streamId).toBe(eastInP7.id);
  });

  it("refuses to run while a student has no decision, then keeps them in class when authorized", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const dos = actor("dos");

    const blocked = applyMutation(
      state,
      dos,
      record(dos, "progression.apply", {
        fromYearId: state.academicYears[0].id,
        toYearId: NEXT_YEAR,
        decisions: [],
      }),
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toContain("no progression decision");

    const allowed = applyMutation(
      state,
      dos,
      record(dos, "progression.apply", {
        fromYearId: state.academicYears[0].id,
        toYearId: NEXT_YEAR,
        decisions: [],
        allowUnresolved: true,
      }),
    );
    expect(allowed.ok).toBe(true);
    if (!allowed.ok) return;
    // Everyone stays for another year in the same class, recorded with a note.
    expect(allowed.state.promotionDecisions.every((item) => item.kind === "repeat")).toBe(true);
    expect(allowed.state.promotionDecisions[0].note).toContain("No decision");
  });

  it("does not promote the same student twice for one year", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const p6 = state.classes.find((item) => item.name === "P.6")!;
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const p6Enrollment = state.enrollments.find((entry) => entry.classId === p6.id)!;
    const student = state.students.find((item) => item.id === p6Enrollment.studentId)!;
    const dos = actor("dos");
    const decision = [{ studentId: student.id, kind: "promote", toClassId: p7.id }];

    const first = rollOver(state, dos, record, decision);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.students.find((item) => item.id === student.id)?.status).toBe("active");

    const second = rollOver(first.state, dos, record, decision);
    expect(second.ok).toBe(false);

    // A second run with no decisions left must not write a no-op promotion.
    const empty = rollOver(first.state, dos, record, []);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.message).toContain("already has a promotion decision");

    // A student recorded as already promoted is refused outright, even if the
    // year still holds their old placement.
    state.promotionDecisions.push({
      id: "prg_test_applied",
      schoolId: state.school.id,
      studentId: student.id,
      fromYearId: state.academicYears[0].id,
      kind: "promote",
      status: "applied",
      createdAt: "2026-11-01T00:00:00.000Z",
    });
    const third = rollOver(state, dos, record, decision);
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.message).toContain("already been applied");
  });

  it("keeps marks and results untouched across a roll-over", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const p7 = state.classes.find((item) => item.name === "P.7")!;
    const student = state.students[0];
    state.assessments.push({
      id: "asm_test",
      schoolId: state.school.id,
      name: "End of term",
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
    });
    const mark = {
      id: "mrk_test",
      schoolId: state.school.id,
      assessmentId: "asm_test",
      studentId: student.id,
      score: 82,
      status: "published" as const,
      teacherUserId: actor("teacher").userId,
      version: 1,
    };
    state.marks.push(mark);
    const dos = actor("dos");

    const result = rollOver(state, dos, record, [{ studentId: student.id, kind: "complete" }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.marks.find((item) => item.id === mark.id)).toMatchObject({ score: 82, status: "published" });
    expect(result.state.assessments.find((item) => item.id === "asm_test")).toBeTruthy();
    expect(result.state.students.find((item) => item.id === student.id)!.status).toBe("graduated");
  });

  it("only lets the owner or DOS run promotion", () => {
    const { state, actor, record } = fixture();
    addNextYear(state);
    const bursar = actor("bursar");
    const result = applyMutation(state, bursar, record(bursar, "progression.apply", { fromYearId: "", toYearId: "" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).not.toBe("invalid");
  });
});

describe("academic year lifecycle", () => {
  it("closes, archives and reopens a year, and refuses to archive the current year", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const yearId = state.academicYears[0].id;

    const archivedTooEarly = applyMutation(state, dos, record(dos, "year.status", { yearId, status: "archived" }));
    expect(archivedTooEarly.ok).toBe(false);

    const closed = apply(state, dos, record(dos, "year.status", { yearId, status: "closed" }));
    expect(closed.academicYears[0].status).toBe("closed");
    expect(closed.academicYears[0].closedAt).toBeTruthy();

    // Still current, so it may not disappear from the pickers yet.
    const archivedCurrent = applyMutation(closed, dos, record(dos, "year.status", { yearId, status: "archived" }));
    expect(archivedCurrent.ok).toBe(false);

    const notCurrent = {
      ...closed,
      academicYears: closed.academicYears.map((item) => ({ ...item, isCurrent: false })),
    };
    const archived = apply(notCurrent, dos, record(dos, "year.status", { yearId, status: "archived" }));
    expect(archived.academicYears[0].status).toBe("archived");

    const reopened = apply(archived, dos, record(dos, "year.status", { yearId, status: "open" }));
    expect(reopened.academicYears[0].status).toBe("open");
  });

  it("keeps a year's lifecycle when its dates are edited", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const yearId = state.academicYears[0].id;
    const closed = apply(state, dos, record(dos, "year.status", { yearId, status: "closed" }));
    const edited = apply(
      closed,
      dos,
      record(dos, "academic.upsert", {
        kind: "year",
        id: yearId,
        name: "2026 (revised)",
        startsOn: "2026-02-02",
        endsOn: "2026-12-04",
        isCurrent: true,
      }),
    );
    expect(edited.academicYears[0].name).toBe("2026 (revised)");
    expect(edited.academicYears[0].status).toBe("closed");
  });

  it("rejects an archive while a draft promotion plan exists", () => {
    const { state, actor, record } = fixture();
    const dos = actor("dos");
    const yearId = state.academicYears[0].id;
    state.promotionDecisions.push({
      id: "prg_test",
      schoolId: state.school.id,
      studentId: state.students[0].id,
      fromYearId: yearId,
      kind: "promote",
      status: "draft",
      createdAt: "2026-11-01T00:00:00.000Z",
    });
    const closed = apply(state, dos, record(dos, "year.status", { yearId, status: "closed" }));
    applyDenied(closed, dos, record(dos, "year.status", { yearId, status: "archived" }), "invalid");
  });
});
