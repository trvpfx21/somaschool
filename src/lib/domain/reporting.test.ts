import { describe, expect, it } from "vitest";
import {
  classSummary,
  dashboardMetrics,
  financeSummary,
  gradeDistribution,
  studentAggregate,
  subjectPerformance,
} from "./reporting";
import { apply, fixture } from "./test-support";
import type { ConflictItem } from "./types";

/**
 * Builds an approved assessment (scores 80/70), one attendance day and two
 * payments (one verified, one awaiting verification) on top of the seed state.
 */
function prepare() {
  const { state: base, actor, record } = fixture();
  const owner = actor("owner");
  const teacher = actor("teacher");
  const dos = actor("dos");
  const bursar = actor("bursar");
  const cashier = actor("cashier");
  const p7 = base.classes.find((item) => item.name === "P.7")!;
  const math = base.subjects.find((item) => item.code === "MATH")!;
  const eng = base.subjects.find((item) => item.code === "ENG")!;
  const students = base.enrollments.filter((item) => item.classId === p7.id).map((item) => item.studentId);

  let state = apply(
    base,
    owner,
    record(owner, "assessment.create", {
      name: "Mid-term exam",
      assessmentType: "exam",
      classId: p7.id,
      subjectId: math.id,
      maxMarks: 100,
      weight: 1,
    }),
  );
  const assessmentId = state.assessments[0].id;
  state = apply(
    state,
    owner,
    record(owner, "marks.saveDraft", {
      assessmentId,
      scores: [
        { studentId: students[0], score: 80 },
        { studentId: students[1], score: 70 },
      ],
    }),
  );
  state = apply(state, owner, record(owner, "marks.transition", { assessmentId, toStatus: "submitted" }));
  state = apply(state, dos, record(dos, "marks.transition", { assessmentId, toStatus: "approved" }));

  state = apply(
    state,
    teacher,
    record(teacher, "attendance.save", {
      classId: p7.id,
      date: "2026-06-01",
      records: [
        { studentId: students[0], status: "present" },
        { studentId: students[1], status: "absent" },
      ],
    }),
  );

  const recorded = apply(
    state,
    cashier,
    record(cashier, "payment.record", { studentId: students[0], amount: 100000, idempotencyKey: "report-1" }),
  );
  state = apply(recorded, bursar, record(bursar, "payment.verify", { paymentId: recorded.payments[0].id }));
  state = apply(
    state,
    cashier,
    record(cashier, "payment.record", { studentId: students[1], amount: 50000, idempotencyKey: "report-2" }),
  );

  return { state, actor, record, p7, math, eng, students, assessmentId };
}

describe("subject performance", () => {
  it("averages approved assessments per subject and grades them", () => {
    const { state, p7 } = prepare();
    const rows = subjectPerformance(state, p7.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      subject: "Mathematics",
      assessments: 1,
      marks: 2,
      percent: 75,
      grade: "D2",
    });
    expect(rows.some((row) => row.subject === "English")).toBe(false);
  });
});

describe("grade distribution", () => {
  it("counts graded marks of approved assessments only", () => {
    const { state } = prepare();
    expect(gradeDistribution(state)).toEqual([
      { label: "D1", count: 1 },
      { label: "D2", count: 0 },
      { label: "C3", count: 1 },
      { label: "C4", count: 0 },
      { label: "C5", count: 0 },
      { label: "C6", count: 0 },
      { label: "P7", count: 0 },
      { label: "P8", count: 0 },
      { label: "F9", count: 0 },
    ]);
  });
});

describe("class summary", () => {
  it("rolls up enrolment, average and attendance per class", () => {
    const { state } = prepare();
    const rows = classSummary(state);
    const p7Row = rows.find((row) => row.className === "P.7")!;
    expect(p7Row).toMatchObject({ enrolled: 2, percent: 75, attendanceRate: 50 });
    const p6Row = rows.find((row) => row.className === "P.6")!;
    expect(p6Row).toMatchObject({ enrolled: 1, percent: null, attendanceRate: null });
  });
});

describe("student report card", () => {
  it("aggregates per-subject results for one student", () => {
    const { state, students } = prepare();
    const card = studentAggregate(state, students[0]);
    expect(card.student).toBe("John Ssebunya");

    const mathRow = card.subjects.find((item) => item.subject === "Mathematics")!;
    expect(mathRow).toMatchObject({ percent: 80, grade: "D1", remark: "Distinction" });
    const englishRow = card.subjects.find((item) => item.subject === "English")!;
    expect(englishRow).toMatchObject({ percent: null, grade: "—" });

    expect(card.overall).toBe(80);
    expect(card.overallGrade).toBe("D1");
  });
});

describe("finance summary", () => {
  it("separates billed, collected, pending and outstanding", () => {
    const { state } = prepare();
    expect(financeSummary(state)).toEqual({
      billed: 500000,
      collected: 100000,
      pending: 50000,
      outstanding: 400000,
    });
  });
});

describe("dashboard metrics", () => {
  it("summarises the dashboard for the owner and the teacher", () => {
    const { state, actor } = prepare();

    const ownerView = dashboardMetrics(state, actor("owner"));
    expect(ownerView).toEqual({
      students: 3,
      staff: 6,
      pendingMarks: 0,
      draftMarks: 0,
      outstandingFees: 400000,
      awaitingVerification: 1,
      conflicts: 0,
    });

    const teacherView = dashboardMetrics(state, actor("teacher"));
    expect(teacherView.students).toBe(2);
    expect(teacherView.staff).toBe(6);
    expect(teacherView.outstandingFees).toBe(400000);
  });

  it("counts unresolved conflicts", () => {
    const { state, actor } = prepare();
    const raised: ConflictItem = {
      id: "cnf_rpt",
      schoolId: state.school.id,
      entityType: "mark",
      entityId: "mrk_x",
      mutationId: "mut_rpt",
      message: "Edited elsewhere",
      resolved: false,
      createdAt: state.school.createdAt,
    };
    expect(dashboardMetrics({ ...state, conflicts: [raised] }, actor("owner")).conflicts).toBe(1);
    expect(dashboardMetrics({ ...state, conflicts: [{ ...raised, resolved: true }] }, actor("owner")).conflicts).toBe(0);
  });
});
