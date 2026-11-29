/**
 * SomaSchool: Student Progression & Promotion Checker
 *
 * Evaluates student academic progress, national examination candidacy readiness (PLE/UCE/UACE),
 * and promotion criteria against school and national policy guidelines.
 */

import type { SchoolClass, Student } from "@/lib/domain/types";
import type { ReasoningState } from "./reasoning-engine";
import { studentAggregate } from "@/lib/domain/reporting";
import { resolveClassLevel } from "./level-reasoner";
import { PRIMARY_PLE_CORE_SUBJECTS } from "./knowledge-base";

export type ProgressionDecision = "promote" | "repeat" | "conditional_pass" | "national_exam_ready" | "pending_policy";

export interface StudentProgressionEvaluation {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  currentClassId: string;
  currentClassName: string;
  levelCode: string;
  decision: ProgressionDecision;
  overallPercent: number | null;
  passedSubjectCount: number;
  totalSubjectsCount: number;
  summary: string;
  reasons: string[];
  requiresHumanApproval: boolean;
}

export interface ProgressionReport {
  evaluations: StudentProgressionEvaluation[];
  promotableCount: number;
  repeatCount: number;
  conditionalCount: number;
  examReadyCount: number;
  pendingPolicyCount: number;
  missingPolicyWarnings: string[];
}

/**
 * Evaluates student promotion and progression across the school
 */
export function evaluateStudentProgression(
  state: ReasoningState,
  minPassScore = 45,
  minPassSubjectCount = 4,
): ProgressionReport {
  const evaluations: StudentProgressionEvaluation[] = [];
  const missingPolicyWarnings: string[] = [];

  const activeEnrollments = state.enrollments.filter((e) => e.isCurrent);
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const classMap = new Map(state.classes.map((c) => [c.id, c]));

  let promotableCount = 0;
  let repeatCount = 0;
  let conditionalCount = 0;
  let examReadyCount = 0;
  let pendingPolicyCount = 0;

  for (const enroll of activeEnrollments) {
    const student = studentMap.get(enroll.studentId);
    const schoolClass = classMap.get(enroll.classId);

    if (!student || student.status !== "active" || !schoolClass) continue;

    const levelRes = resolveClassLevel(schoolClass, state.educationLevels);
    const agg = studentAggregate(state, student.id);

    const scoredSubjects = agg.subjects.filter((s) => s.percent !== null);
    const passedSubjects = scoredSubjects.filter((s) => (s.percent ?? 0) >= minPassScore);

    const reasons: string[] = [];
    let decision: ProgressionDecision = "pending_policy";

    if (agg.overall === null || scoredSubjects.length === 0) {
      decision = "pending_policy";
      reasons.push("No assessment marks recorded for the current term.");
      pendingPolicyCount += 1;
    } else {
      // Check for National Exam Candidates (P.7, S.4, S.6)
      const classNameUpper = schoolClass.name.trim().toUpperCase();

      if (classNameUpper === "P.7" || classNameUpper === "P7") {
        const missingCore = PRIMARY_PLE_CORE_SUBJECTS.filter(
          (coreSubj) => !scoredSubjects.some((s) => s.subject.toLowerCase().includes(coreSubj.toLowerCase())),
        );

        if (missingCore.length === 0 && agg.overall >= 40) {
          decision = "national_exam_ready";
          reasons.push("Student has complete P.7 core subject records and is ready for PLE candidate registration.");
          examReadyCount += 1;
        } else {
          decision = "conditional_pass";
          reasons.push(`Missing PLE core subject records for: ${missingCore.join(", ")}.`);
          conditionalCount += 1;
        }
      } else if (classNameUpper === "S.4" || classNameUpper === "S4") {
        if (scoredSubjects.length >= 7 && agg.overall >= 40) {
          decision = "national_exam_ready";
          reasons.push("Student meets UCE candidate subject registration requirements under Revised CBC.");
          examReadyCount += 1;
        } else {
          decision = "conditional_pass";
          reasons.push(`Student registered for ${scoredSubjects.length} subjects (min 8 required for UCE).`);
          conditionalCount += 1;
        }
      } else if (classNameUpper === "S.6" || classNameUpper === "S6") {
        if (scoredSubjects.length >= 4 && agg.overall >= 40) {
          decision = "national_exam_ready";
          reasons.push("Student meets UACE candidate requirements (3 Principals + GP/Subsidiary).");
          examReadyCount += 1;
        } else {
          decision = "conditional_pass";
          reasons.push("Incomplete UACE subject records detected.");
          conditionalCount += 1;
        }
      } else {
        // Regular promotion evaluation
        if (agg.overall >= minPassScore && passedSubjects.length >= minPassSubjectCount) {
          decision = "promote";
          reasons.push(`Overall score (${Math.round(agg.overall)}%) and passed subjects (${passedSubjects.length}) meet promotion criteria.`);
          promotableCount += 1;
        } else if (agg.overall >= minPassScore - 5 || passedSubjects.length >= minPassSubjectCount - 1) {
          decision = "conditional_pass";
          reasons.push(`Marginal performance (${Math.round(agg.overall)}%, passed ${passedSubjects.length} subjects). Recommended for probation/conditional promotion.`);
          conditionalCount += 1;
        } else {
          decision = "repeat";
          reasons.push(`Overall score (${Math.round(agg.overall)}%) and passed subjects (${passedSubjects.length}) fall below promotion threshold (${minPassScore}%, min ${minPassSubjectCount} subjects).`);
          repeatCount += 1;
        }
      }
    }

    evaluations.push({
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`.trim(),
      admissionNumber: student.admissionNumber,
      currentClassId: schoolClass.id,
      currentClassName: schoolClass.name,
      levelCode: levelRes.levelCode,
      decision,
      overallPercent: agg.overall !== null ? Math.round(agg.overall * 10) / 10 : null,
      passedSubjectCount: passedSubjects.length,
      totalSubjectsCount: scoredSubjects.length,
      summary: `${decision.toUpperCase()}: ${reasons.join(" ")}`,
      reasons,
      requiresHumanApproval: true,
    });
  }

  if (evaluations.length === 0) {
    missingPolicyWarnings.push("No active student enrollments found to evaluate for promotion.");
  }

  return {
    evaluations,
    promotableCount,
    repeatCount,
    conditionalCount,
    examReadyCount,
    pendingPolicyCount,
    missingPolicyWarnings,
  };
}
