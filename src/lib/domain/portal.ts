import { gradeForScore } from "./grading";
import type { Assessment, GradingScale, Mark, SchoolState, SchoolClass, Stream, Subject, Term, AcademicYear } from "./types";

/**
 * Read-only helpers for the student portal. The client already receives only
 * published assessments and published marks (see `publicState`), but these
 * functions still check the status themselves: a display helper must never be
 * the only thing standing between a draft mark and a student.
 */

interface PortalSource {
  assessments: Assessment[];
  marks: Mark[];
  subjects: Subject[];
  academicYears: AcademicYear[];
  terms: Term[];
  gradingScales: GradingScale[];
  classes: SchoolClass[];
  streams: Stream[];
}

export interface PublishedResultRow {
  assessmentId: string;
  name: string;
  type: Assessment["type"];
  subject: string;
  className: string;
  score: number;
  maxMarks: number;
  percent: number;
  grade: string;
  remark: string;
  termId: string;
  academicYearId: string;
}

export function publishedResultRows(state: PortalSource, studentId: string): PublishedResultRow[] {
  const scale = state.gradingScales[0];
  return state.assessments
    .filter((assessment) => assessment.status === "published")
    .flatMap((assessment) => {
      const mark = state.marks.find(
        (item) => item.assessmentId === assessment.id && item.studentId === studentId && item.status === "published",
      );
      if (!mark || mark.score === null) return [];
      const graded = gradeForScore(scale, mark.score, assessment.maxMarks);
      return [
        {
          assessmentId: assessment.id,
          name: assessment.name,
          type: assessment.type,
          subject: state.subjects.find((item) => item.id === assessment.subjectId)?.name ?? "Subject",
          className: state.classes.find((item) => item.id === assessment.classId)?.name ?? "",
          score: mark.score,
          maxMarks: assessment.maxMarks,
          percent: Math.round(((mark.score / assessment.maxMarks) * 100 + Number.EPSILON) * 100) / 100,
          grade: graded.label,
          remark: graded.remark,
          termId: assessment.termId,
          academicYearId: assessment.academicYearId,
        },
      ];
    });
}

export interface ResultGroup {
  key: string;
  academicYearId: string;
  yearName: string;
  termId: string;
  termName: string;
  rows: PublishedResultRow[];
  percent: number | null;
  grade: string;
  remark: string;
}

/** Results grouped the way a report card reads: one table per year and term. */
export function resultGroups(state: PortalSource, studentId: string): ResultGroup[] {
  const scale = state.gradingScales[0];
  const rows = publishedResultRows(state, studentId);
  const groups = new Map<string, ResultGroup>();
  for (const row of rows) {
    const key = `${row.academicYearId}:${row.termId}`;
    const existing = groups.get(key);
    const yearName = state.academicYears.find((item) => item.id === row.academicYearId)?.name ?? "Academic year";
    const termName = state.terms.find((item) => item.id === row.termId)?.name ?? "Term";
    if (existing) existing.rows.push(row);
    else {
      groups.set(key, {
        key,
        academicYearId: row.academicYearId,
        yearName,
        termId: row.termId,
        termName,
        rows: [row],
        percent: null,
        grade: "—",
        remark: "",
      });
    }
  }
  return [...groups.values()]
    .map((group) => {
      const percent = group.rows.length
        ? group.rows.reduce((sum, row) => sum + row.percent, 0) / group.rows.length
        : null;
      const graded = percent === null ? null : gradeForScore(scale, percent, 100);
      return {
        ...group,
        rows: group.rows.sort((a, b) => a.subject.localeCompare(b.subject)),
        percent: percent === null ? null : Math.round(percent * 100) / 100,
        grade: graded?.label ?? "—",
        remark: graded?.remark ?? "",
      };
    })
    .sort((a, b) => {
      const yearA = state.academicYears.find((item) => item.id === a.academicYearId)?.startsOn ?? "";
      const yearB = state.academicYears.find((item) => item.id === b.academicYearId)?.startsOn ?? "";
      if (yearA !== yearB) return yearB.localeCompare(yearA);
      return a.termName.localeCompare(b.termName);
    });
}

export interface SubjectSummary {
  subject: string;
  assessments: number;
  percent: number | null;
  grade: string;
  remark: string;
  teacher?: string;
}

export function subjectSummaries(state: PortalSource & { assignments: { classId: string; subjectId: string; teacherUserId: string }[]; users: { id: string; fullName?: string; email?: string }[] }, studentId: string, classId?: string): SubjectSummary[] {
  const scale = state.gradingScales[0];
  const rows = publishedResultRows(state, studentId);
  return state.subjects.map((subject) => {
    const mine = rows.filter((row) => row.subject === subject.name);
    const percent = mine.length ? mine.reduce((sum, row) => sum + row.percent, 0) / mine.length : null;
    const graded = percent === null ? null : gradeForScore(scale, percent, 100);
    const assignment = classId
      ? state.assignments.find((item) => item.classId === classId && item.subjectId === subject.id)
      : undefined;
    const teacher = assignment ? state.users.find((item) => item.id === assignment.teacherUserId) : undefined;
    return {
      subject: subject.name,
      assessments: mine.length,
      percent: percent === null ? null : Math.round(percent * 100) / 100,
      grade: graded?.label ?? "—",
      remark: graded?.remark ?? "No results yet",
      teacher: teacher?.fullName || teacher?.email,
    };
  });
}

/** The student's current class and stream, resolved once for the portal. */
export function portalPlacement(state: Pick<SchoolState, "students" | "enrollments" | "classes" | "streams" | "academicYears" | "branches">, userId: string) {
  const student = state.students.find((item) => item.userId === userId);
  if (!student) return null;
  const enrollment =
    state.enrollments.find((item) => item.id === student.currentEnrollmentId) ??
    state.enrollments.find((item) => item.studentId === student.id && item.isCurrent);
  const schoolClass = enrollment ? state.classes.find((item) => item.id === enrollment.classId) : undefined;
  const stream = enrollment?.streamId ? state.streams.find((item) => item.id === enrollment.streamId) : undefined;
  const year = enrollment ? state.academicYears.find((item) => item.id === enrollment.academicYearId) : undefined;
  const branch = enrollment?.branchId ? state.branches.find((item) => item.id === enrollment.branchId) : undefined;
  return { student, enrollment, schoolClass, stream, year, branch };
}
