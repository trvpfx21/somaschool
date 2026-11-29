import { gradeForScore } from "./grading";
import { studentBalance } from "./finance";
import type {
  Actor,
  Assessment,
  AttendanceRecord,
  Mark,
  Membership,
  Payment,
  GradingScale,
  SchoolClass,
  Student,
  StudentCharge,
  Subject,
  TeachingAssignment,
  Enrollment,
  ConflictItem,
} from "./types";

/**
 * Structural subset of SchoolState needed for metrics. Both the authoritative
 * server state and the role-filtered client projection satisfy this shape.
 */
export interface MetricsSource {
  students: Student[];
  memberships: Membership[];
  assessments: Assessment[];
  charges: StudentCharge[];
  payments: Payment[];
  conflicts: ConflictItem[];
  assignments: TeachingAssignment[];
  enrollments: Enrollment[];
}

export function dashboardMetrics(state: MetricsSource, actor: Actor) {
  const assignedClassIds =
    actor.role === "teacher"
      ? new Set(state.assignments.filter((item) => item.teacherUserId === actor.userId).map((item) => item.classId))
      : null;
  const visibleStudents = state.students.filter((student) => {
    if (student.schoolId !== actor.schoolId) return false;
    if (!assignedClassIds) return true;
    const enrollment = state.enrollments.find(
      (item) => item.id === student.currentEnrollmentId || (item.studentId === student.id && item.isCurrent),
    );
    return enrollment ? assignedClassIds.has(enrollment.classId) : false;
  });
  const outstanding = visibleStudents.reduce(
    (sum, student) => sum + Math.max(0, studentBalance(state.charges, state.payments, student.id)),
    0,
  );
  return {
    students: visibleStudents.length,
    staff: state.memberships.filter((item) => item.active).length,
    pendingMarks: state.assessments.filter((item) => item.status === "submitted").length,
    draftMarks: state.assessments.filter(
      (item) => item.status === "draft" && (actor.role !== "teacher" || item.teacherUserId === actor.userId),
    ).length,
    outstandingFees: outstanding,
    awaitingVerification: state.payments.filter((item) => item.status === "awaiting_verification").length,
    conflicts: state.conflicts.filter((item) => !item.resolved).length,
  };
}

export interface ReportSource extends MetricsSource {
  marks: Mark[];
  attendanceRecords: AttendanceRecord[];
  gradingScales: GradingScale[];
  classes: SchoolClass[];
  subjects: Subject[];
}

const RESULT_STATUSES = ["approved", "published"] as const;

function studentName(students: Student[], studentId: string) {
  const student = students.find((item) => item.id === studentId);
  return student ? `${student.firstName} ${student.lastName}`.trim() : "Unknown student";
}

/** Average percentage per subject over approved/published assessments. */
export function subjectPerformance(state: ReportSource, classId?: string) {
  const scale = state.gradingScales[0];
  const rows = state.subjects.map((subject) => {
    const assessments = state.assessments.filter(
      (item) =>
        item.subjectId === subject.id &&
        (!classId || item.classId === classId) &&
        (RESULT_STATUSES as readonly string[]).includes(item.status),
    );
    const assessmentIds = new Set(assessments.map((item) => item.id));
    const marks = state.marks.filter((item) => assessmentIds.has(item.assessmentId) && item.score !== null);
    const totalWeight = assessments.reduce((sum, item) => sum + item.weight, 0) || 1;
    const weighted = assessments.reduce((sum, assessment) => {
      const assessmentMarks = marks.filter((item) => item.assessmentId === assessment.id);
      if (!assessmentMarks.length) return sum;
      const avg = assessmentMarks.reduce((acc, item) => acc + (item.score ?? 0), 0) / assessmentMarks.length;
      return sum + (avg / assessment.maxMarks) * 100 * assessment.weight;
    }, 0);
    const percent = marks.length ? weighted / totalWeight : null;
    return {
      subjectId: subject.id,
      subject: subject.name,
      assessments: assessments.length,
      marks: marks.length,
      percent,
      grade: percent === null ? "—" : gradeForScore(scale, percent, 100).label,
    };
  });
  return rows.filter((row) => row.assessments > 0);
}

/** Distribution of grades across all scored marks of approved/published assessments. */
export function gradeDistribution(state: ReportSource) {
  const scale = state.gradingScales[0];
  const assessmentIds = new Set(
    state.assessments.filter((item) => (RESULT_STATUSES as readonly string[]).includes(item.status)).map((item) => item.id),
  );
  const counts = new Map<string, number>();
  for (const band of scale?.bands ?? []) counts.set(band.label, 0);
  for (const mark of state.marks) {
    if (!assessmentIds.has(mark.assessmentId) || mark.score === null) continue;
    const assessment = state.assessments.find((item) => item.id === mark.assessmentId);
    if (!assessment) continue;
    const grade = gradeForScore(scale, mark.score, assessment.maxMarks).label;
    counts.set(grade, (counts.get(grade) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, count]) => ({ label, count }));
}

/** Per-class rollup: enrollment count, average percentage, attendance rate. */
export function classSummary(state: ReportSource) {
  return state.classes
    .filter((item) => item.active)
    .map((schoolClass) => {
      const enrolled = state.enrollments.filter((item) => item.classId === schoolClass.id && item.isCurrent);
      const assessmentIds = new Set(
        state.assessments
          .filter((item) => item.classId === schoolClass.id && (RESULT_STATUSES as readonly string[]).includes(item.status))
          .map((item) => item.id),
      );
      const marks = state.marks.filter((item) => assessmentIds.has(item.assessmentId) && item.score !== null);
      let percent: number | null = null;
      if (marks.length) {
        const total = marks.reduce((sum, mark) => {
          const assessment = state.assessments.find((item) => item.id === mark.assessmentId);
          return sum + ((mark.score ?? 0) / (assessment?.maxMarks || 100)) * 100;
        }, 0);
        percent = total / marks.length;
      }
      const studentIds = new Set(enrolled.map((item) => item.studentId));
      const records = state.attendanceRecords.filter((item) => studentIds.has(item.studentId));
      const present = records.filter((item) => item.status === "present" || item.status === "late").length;
      return {
        classId: schoolClass.id,
        className: schoolClass.name,
        enrolled: enrolled.length,
        percent,
        attendanceRate: records.length ? (present / records.length) * 100 : null,
      };
    });
}

/** Per-student, per-subject aggregate for report cards. */
export function studentAggregate(state: ReportSource, studentId: string) {
  const scale = state.gradingScales[0];
  const subjects = state.subjects.map((subject) => {
    const assessments = state.assessments.filter(
      (item) =>
        item.subjectId === subject.id &&
        (RESULT_STATUSES as readonly string[]).includes(item.status) &&
        state.marks.some((mark) => mark.assessmentId === item.id && mark.studentId === studentId && mark.score !== null),
    );
    const totalWeight = assessments.reduce((sum, item) => sum + item.weight, 0);
    let percent: number | null = null;
    if (totalWeight > 0) {
      percent =
        assessments.reduce((sum, assessment) => {
          const mark = state.marks.find((item) => item.assessmentId === assessment.id && item.studentId === studentId);
          return sum + ((mark?.score ?? 0) / assessment.maxMarks) * 100 * assessment.weight;
        }, 0) / totalWeight;
    }
    return {
      subjectId: subject.id,
      subject: subject.name,
      percent,
      grade: percent === null ? "—" : gradeForScore(scale, percent, 100).label,
      remark: percent === null ? "No results" : gradeForScore(scale, percent, 100).remark,
    };
  });
  const scored = subjects.filter((item) => item.percent !== null);
  const overall = scored.length ? scored.reduce((sum, item) => sum + (item.percent ?? 0), 0) / scored.length : null;
  return {
    studentId,
    student: studentName(state.students, studentId),
    subjects,
    overall,
    overallGrade: overall === null ? "—" : gradeForScore(scale, overall, 100).label,
  };
}

/** Outstanding / billed / collected / pending figures. */
export function financeSummary(state: { charges: StudentCharge[]; payments: Payment[]; students: Student[] }) {
  const billed = state.charges.reduce((sum, item) => sum + item.amount, 0);
  const verified = state.payments.filter((item) => item.status === "verified");
  const collected = verified.reduce((sum, item) => sum + item.amount, 0);
  const pending = state.payments
    .filter((item) => item.status === "awaiting_verification" || item.status === "pending_sync")
    .reduce((sum, item) => sum + item.amount, 0);
  const outstanding = state.students.reduce(
    (sum, student) => sum + Math.max(0, studentBalance(state.charges, state.payments, student.id)),
    0,
  );
  return { billed, collected, pending, outstanding };
}

export function csvDownload(filename: string, rows: Record<string, string | number | null>[]) {
  if (typeof document === "undefined") return;
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const escape = (value: string | number | null) => {
    const text = value === null ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [headers.join(","), ...rows.map((row) => headers.map((key) => escape(row[key])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
