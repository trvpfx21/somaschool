/**
 * SomaSchool: Subject Selection & Combination Validator
 *
 * Validates O-Level lower secondary subject counts (Revised CBC) and A-Level principal/subsidiary
 * subject combinations against NCDC and UNEB curriculum standards.
 */

import type { Student, SubjectCombination } from "@/lib/domain/types";
import type { ReasoningState } from "./reasoning-engine";
import { resolveClassLevel } from "./level-reasoner";
import { STANDARD_ALEVEL_COMBINATIONS } from "./knowledge-base";

export interface CombinationFinding {
  id: string;
  ruleId: string;
  severity: "error" | "warning" | "info";
  category: "subject_count" | "missing_combination" | "missing_gp" | "missing_subsidiary";
  studentId: string;
  studentName: string;
  className: string;
  combinationCode?: string;
  title: string;
  message: string;
  evidence: Record<string, unknown>;
}

/**
 * Validates subject combinations and registrations across the school
 */
export function validateSubjectCombinations(state: ReasoningState): CombinationFinding[] {
  const findings: CombinationFinding[] = [];

  const activeEnrollments = state.enrollments.filter((e) => e.isCurrent);
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const classMap = new Map(state.classes.map((c) => [c.id, c]));
  const combinationMap = new Map(state.combinations.map((comb) => [comb.id, comb]));
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  for (const enroll of activeEnrollments) {
    const student = studentMap.get(enroll.studentId);
    const schoolClass = classMap.get(enroll.classId);
    if (!student || student.status !== "active" || !schoolClass) continue;

    const levelRes = resolveClassLevel(schoolClass, state.educationLevels);
    const studentName = `${student.firstName} ${student.lastName}`.trim();

    // 1. O-Level Subject Selection Validation (NCDC Revised CBC)
    if (levelRes.isLowerSecondary) {
      const classNameUpper = schoolClass.name.trim().toUpperCase();

      // Find subjects student has marks/assessments for or teaching assignments in that class
      const classAssessments = state.assessments.filter((a) => a.classId === schoolClass.id);
      const studentAssessmentIds = new Set(
        state.marks.filter((m) => m.studentId === student.id && m.score !== null).map((m) => m.assessmentId),
      );

      const assessedSubjectIds = new Set(
        classAssessments.filter((a) => studentAssessmentIds.has(a.id)).map((a) => a.subjectId),
      );

      if (classNameUpper === "S.3" || classNameUpper === "S.4" || classNameUpper === "S3" || classNameUpper === "S4") {
        if (assessedSubjectIds.size > 0 && (assessedSubjectIds.size < 8 || assessedSubjectIds.size > 9)) {
          findings.push({
            id: `comb-olevel-count-${student.id}`,
            ruleId: "UG-RULE-O-02",
            severity: "warning",
            category: "subject_count",
            studentId: student.id,
            studentName,
            className: schoolClass.name,
            title: "Non-Compliant UCE Subject Count",
            message: `Student ${studentName} in ${schoolClass.name} is assessed in ${assessedSubjectIds.size} subjects. Revised CBC UCE curriculum requires 8 or 9 subjects (7 compulsory + 1-2 electives).`,
            evidence: { subjectCount: assessedSubjectIds.size },
          });
        }
      }
    }

    // 2. A-Level Subject Combination Validation (Senior 5 & 6)
    if (levelRes.isUpperSecondary) {
      const combination = enroll.combinationId ? combinationMap.get(enroll.combinationId) : undefined;

      if (!combination) {
        findings.push({
          id: `comb-alevel-missing-${student.id}`,
          ruleId: "UG-RULE-A-01",
          severity: "error",
          category: "missing_combination",
          studentId: student.id,
          studentName,
          className: schoolClass.name,
          title: "Unassigned A-Level Combination",
          message: `A-Level student ${studentName} in ${schoolClass.name} has no registered subject combination (e.g. PCM, PCB, HEG).`,
          evidence: { enrollmentId: enroll.id },
        });
        continue;
      }

      // Check if combination is recognized
      const stdComb = STANDARD_ALEVEL_COMBINATIONS.find(
        (c) => c.code.toLowerCase() === combination.code.trim().toLowerCase(),
      );

      const combinationSubjects = combination.subjectIds
        .map((id) => subjectMap.get(id)?.name)
        .filter((name): name is string => Boolean(name));

      // Validate 3 Principals + GP + 1 Subsidiary
      const hasGP = combinationSubjects.some((s) => s.toLowerCase().includes("general paper") || s.toLowerCase().includes("gp"));
      const hasSubMath = combinationSubjects.some((s) => s.toLowerCase().includes("subsidiary mathematics") || s.toLowerCase().includes("sub math"));
      const hasSubICT = combinationSubjects.some((s) => s.toLowerCase().includes("subsidiary ict") || s.toLowerCase().includes("sub ict") || s.toLowerCase().includes("ict"));
      const hasSubsidiary = hasSubMath || hasSubICT;

      if (!hasGP) {
        findings.push({
          id: `comb-alevel-nogp-${student.id}`,
          ruleId: "UG-RULE-A-01",
          severity: "warning",
          category: "missing_gp",
          studentId: student.id,
          studentName,
          className: schoolClass.name,
          combinationCode: combination.code,
          title: "Missing General Paper (GP)",
          message: `Combination '${combination.code}' for ${studentName} lacks General Paper (GP), which is compulsory for all UACE candidates.`,
          evidence: { registeredSubjects: combinationSubjects },
        });
      }

      if (!hasSubsidiary) {
        findings.push({
          id: `comb-alevel-nosub-${student.id}`,
          ruleId: "UG-RULE-A-01",
          severity: "warning",
          category: "missing_subsidiary",
          studentId: student.id,
          studentName,
          className: schoolClass.name,
          combinationCode: combination.code,
          title: "Missing Subsidiary Subject",
          message: `Combination '${combination.code}' for ${studentName} lacks a compulsory Subsidiary subject (Sub-Maths or Sub-ICT).`,
          evidence: { registeredSubjects: combinationSubjects },
        });
      }
    }
  }

  return findings;
}
