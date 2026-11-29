/**
 * SomaSchool: Academic Performance Analyzer
 *
 * Computes deterministic student, subject, and class performance analytics, grade distributions,
 * term trends, and identifies students requiring academic support.
 */

import type { Assessment, Mark, Student } from "@/lib/domain/types";
import type { ReasoningState } from "./reasoning-engine";
import { studentAggregate, subjectPerformance } from "@/lib/domain/reporting";
import { resolveClassLevel } from "./level-reasoner";

export interface AtRiskStudent {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  className: string;
  riskLevel: "high" | "medium" | "low";
  overallPercentage: number | null;
  failedSubjectsCount: number;
  failingSubjects: string[];
  reasons: string[];
  suggestedInterventions: string[];
}

export interface ClassPerformanceInsight {
  classId: string;
  className: string;
  levelCode: string;
  enrolledStudents: number;
  averagePercentage: number | null;
  highestSubject: { name: string; average: number } | null;
  lowestSubject: { name: string; average: number } | null;
  passRatePercentage: number | null;
}

export interface AcademicPerformanceAnalysis {
  classInsights: ClassPerformanceInsight[];
  atRiskStudents: AtRiskStudent[];
  totalAssessedStudents: number;
  overallSchoolAverage: number | null;
}

/**
 * Performs deterministic academic performance analysis across the school
 */
export function analyzeAcademicPerformance(state: ReasoningState): AcademicPerformanceAnalysis {
  const atRiskStudents: AtRiskStudent[] = [];
  const classInsights: ClassPerformanceInsight[] = [];

  const activeEnrollments = state.enrollments.filter((item) => item.isCurrent);
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const classMap = new Map(state.classes.map((c) => [c.id, c]));

  let totalScoredStudents = 0;
  let runningSchoolPercentSum = 0;

  // 1. Analyze per-class metrics
  for (const schoolClass of state.classes.filter((c) => c.active)) {
    const classEnrollments = activeEnrollments.filter((e) => e.classId === schoolClass.id);
    if (classEnrollments.length === 0) continue;

    const subjectsPerf = subjectPerformance(state, schoolClass.id);
    let highestSubject: { name: string; average: number } | null = null;
    let lowestSubject: { name: string; average: number } | null = null;

    let validSubjCount = 0;
    let totalClassSubjPercent = 0;

    for (const perf of subjectsPerf) {
      if (perf.percent !== null) {
        validSubjCount += 1;
        totalClassSubjPercent += perf.percent;
        if (!highestSubject || perf.percent > highestSubject.average) {
          highestSubject = { name: perf.subject, average: Math.round(perf.percent * 10) / 10 };
        }
        if (!lowestSubject || perf.percent < lowestSubject.average) {
          lowestSubject = { name: perf.subject, average: Math.round(perf.percent * 10) / 10 };
        }
      }
    }

    const classAverage = validSubjCount > 0 ? totalClassSubjPercent / validSubjCount : null;
    const levelRes = resolveClassLevel(schoolClass, state.educationLevels);

    // Compute pass rate (% of students with overall >= 50% or passing core subjects)
    let passedStudentsCount = 0;
    let assessedCount = 0;

    for (const enroll of classEnrollments) {
      const student = studentMap.get(enroll.studentId);
      if (!student || student.status !== "active") continue;

      const agg = studentAggregate(state, student.id);
      if (agg.overall !== null) {
        assessedCount += 1;
        totalScoredStudents += 1;
        runningSchoolPercentSum += agg.overall;

        if (agg.overall >= 50) {
          passedStudentsCount += 1;
        }

        // Check for at-risk conditions
        const failingSubjectsList = agg.subjects
          .filter((s) => s.percent !== null && s.percent < 40)
          .map((s) => s.subject);

        const reasons: string[] = [];
        const interventions: string[] = [];

        if (agg.overall < 40) {
          reasons.push(`Overall percentage (${Math.round(agg.overall)}%) is below the 40% threshold.`);
          interventions.push("Arrange comprehensive academic remedial program.");
        }

        if (failingSubjectsList.length >= 2) {
          reasons.push(`Failing ${failingSubjectsList.length} subjects: ${failingSubjectsList.join(", ")}.`);
          interventions.push(`Provide subject-specific tutoring in ${failingSubjectsList.slice(0, 2).join(" & ")}.`);
        }

        if (reasons.length > 0) {
          const riskLevel = agg.overall < 35 || failingSubjectsList.length >= 3 ? "high" : "medium";
          atRiskStudents.push({
            studentId: student.id,
            studentName: `${student.firstName} ${student.lastName}`.trim(),
            admissionNumber: student.admissionNumber,
            className: schoolClass.name,
            riskLevel,
            overallPercentage: Math.round(agg.overall * 10) / 10,
            failedSubjectsCount: failingSubjectsList.length,
            failingSubjects: failingSubjectsList,
            reasons,
            suggestedInterventions: interventions,
          });
        }
      }
    }

    classInsights.push({
      classId: schoolClass.id,
      className: schoolClass.name,
      levelCode: levelRes.levelCode,
      enrolledStudents: classEnrollments.length,
      averagePercentage: classAverage !== null ? Math.round(classAverage * 10) / 10 : null,
      highestSubject,
      lowestSubject,
      passRatePercentage: assessedCount > 0 ? Math.round((passedStudentsCount / assessedCount) * 100) : null,
    });
  }

  const overallSchoolAverage = totalScoredStudents > 0 ? Math.round((runningSchoolPercentSum / totalScoredStudents) * 10) / 10 : null;

  return {
    classInsights,
    atRiskStudents,
    totalAssessedStudents: totalScoredStudents,
    overallSchoolAverage,
  };
}
