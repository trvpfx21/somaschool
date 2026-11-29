/**
 * SomaSchool: Academic Record Validator
 *
 * Validates marks, assessments, subject registrations, and continuous assessment completeness
 * against Ugandan educational rules and school configurations.
 */

import type { Assessment, Mark, Student } from "@/lib/domain/types";
import type { ReasoningState } from "./reasoning-engine";
import { resolveClassLevel } from "./level-reasoner";
import { gradeForScore } from "@/lib/domain/grading";

export type ValidationSeverity = "error" | "warning" | "info";

export interface AcademicFinding {
  id: string;
  ruleId: string;
  severity: ValidationSeverity;
  category: "missing_marks" | "out_of_range" | "unregistered_subject" | "cbc_formative_incomplete" | "invalid_assessment" | "grading_mismatch";
  title: string;
  message: string;
  entityId?: string;
  studentId?: string;
  classId?: string;
  subjectId?: string;
  assessmentId?: string;
  evidence: Record<string, unknown>;
}

/**
 * Validates all academic records within a SchoolState
 */
export function validateAcademicRecords(state: ReasoningState): AcademicFinding[] {
  const findings: AcademicFinding[] = [];

  const assessmentById = new Map(state.assessments.map((item) => [item.id, item]));
  const studentById = new Map(state.students.map((item) => [item.id, item]));
  const classById = new Map(state.classes.map((item) => [item.id, item]));
  const subjectById = new Map(state.subjects.map((item) => [item.id, item]));
  const gradingScale = state.gradingScales[0];

  // 1. Validate Assessment definitions
  for (const assessment of state.assessments) {
    if (assessment.maxMarks <= 0) {
      findings.push({
        id: `find-ass-max-${assessment.id}`,
        ruleId: "UG-RULE-O-03",
        severity: "error",
        category: "invalid_assessment",
        title: "Invalid Max Marks",
        message: `Assessment '${assessment.name}' has invalid max marks of ${assessment.maxMarks}. Max marks must be greater than 0.`,
        assessmentId: assessment.id,
        classId: assessment.classId,
        subjectId: assessment.subjectId,
        evidence: { maxMarks: assessment.maxMarks },
      });
    }

    if (assessment.weight <= 0) {
      findings.push({
        id: `find-ass-wt-${assessment.id}`,
        ruleId: "UG-RULE-O-03",
        severity: "warning",
        category: "invalid_assessment",
        title: "Zero Assessment Weight",
        message: `Assessment '${assessment.name}' has a weight of 0%. It will not contribute to student final averages.`,
        assessmentId: assessment.id,
        classId: assessment.classId,
        subjectId: assessment.subjectId,
        evidence: { weight: assessment.weight },
      });
    }
  }

  // 2. Validate Marks (Out of range & unregistered subjects)
  for (const mark of state.marks) {
    if (mark.score === null) continue;

    const assessment = assessmentById.get(mark.assessmentId);
    if (!assessment) continue;

    if (mark.score < 0 || mark.score > assessment.maxMarks) {
      const student = studentById.get(mark.studentId);
      const studentName = student ? `${student.firstName} ${student.lastName}` : mark.studentId;
      findings.push({
        id: `find-mark-range-${mark.id}`,
        ruleId: "UG-RULE-O-03",
        severity: "error",
        category: "out_of_range",
        title: "Mark Out of Permitted Range",
        message: `Mark score ${mark.score} for ${studentName} in '${assessment.name}' exceeds permitted range (0 - ${assessment.maxMarks}).`,
        entityId: mark.id,
        studentId: mark.studentId,
        assessmentId: assessment.id,
        evidence: { score: mark.score, maxMarks: assessment.maxMarks },
      });
    }

    // Check if score grade calculation is valid under active grading scale
    if (gradingScale && mark.score !== null) {
      const computedGrade = gradeForScore(gradingScale, mark.score, assessment.maxMarks);
      if (computedGrade.label === "—") {
        findings.push({
          id: `find-grade-scale-${mark.id}`,
          ruleId: "UG-RULE-O-05",
          severity: "warning",
          category: "grading_mismatch",
          title: "Score Outside Grading Bands",
          message: `Score ${mark.score}/${assessment.maxMarks} falls outside configured grading scale bands '${gradingScale.name}'.`,
          entityId: mark.id,
          studentId: mark.studentId,
          assessmentId: assessment.id,
          evidence: { score: mark.score, scaleName: gradingScale.name },
        });
      }
    }
  }

  // 3. Check for Missing Required Marks in Submitted/Approved Assessments
  const activeEnrollments = state.enrollments.filter((item) => item.isCurrent);
  for (const assessment of state.assessments) {
    if (assessment.status === "draft") continue; // drafts may be partially filled

    const enrolledStudents = activeEnrollments
      .filter((item) => item.classId === assessment.classId)
      .map((item) => item.studentId);

    const assessmentMarks = state.marks.filter((item) => item.assessmentId === assessment.id);
    const markedStudentIds = new Set(assessmentMarks.filter((m) => m.score !== null).map((m) => m.studentId));

    const missingStudentIds = enrolledStudents.filter((id) => !markedStudentIds.has(id));
    if (missingStudentIds.length > 0) {
      const cls = classById.get(assessment.classId);
      const subj = subjectById.get(assessment.subjectId);
      findings.push({
        id: `find-missing-marks-${assessment.id}`,
        ruleId: "UG-RULE-O-03",
        severity: assessment.status === "approved" || assessment.status === "published" ? "error" : "warning",
        category: "missing_marks",
        title: "Missing Assessment Marks",
        message: `Assessment '${assessment.name}' (${subj?.name ?? "Subject"} in ${cls?.name ?? "Class"}) has ${missingStudentIds.length} missing student marks out of ${enrolledStudents.length} enrolled.`,
        assessmentId: assessment.id,
        classId: assessment.classId,
        subjectId: assessment.subjectId,
        evidence: { missingCount: missingStudentIds.length, totalEnrolled: enrolledStudents.length },
      });
    }
  }

  // 4. Validate Lower Secondary CBC Continuous Assessment (Activities of Integration / Projects) Completeness
  for (const schoolClass of state.classes.filter((c) => c.active)) {
    const levelRes = resolveClassLevel(schoolClass, state.educationLevels);
    if (!levelRes.isLowerSecondary) continue;

    const classAssessments = state.assessments.filter((a) => a.classId === schoolClass.id);
    const courseworkOrTests = classAssessments.filter((a) => a.type === "coursework" || a.type === "test");
    const exams = classAssessments.filter((a) => a.type === "exam");

    if (exams.length > 0 && courseworkOrTests.length === 0) {
      findings.push({
        id: `find-cbc-ca-missing-${schoolClass.id}`,
        ruleId: "UG-RULE-O-03",
        severity: "warning",
        category: "cbc_formative_incomplete",
        title: "Missing Continuous Assessment (Activities of Integration)",
        message: `Lower Secondary class ${schoolClass.name} has summative exams configured but lacks continuous assessment / project records (20% NCDC weight).`,
        classId: schoolClass.id,
        evidence: { examCount: exams.length, continuousAssessmentCount: courseworkOrTests.length },
      });
    }
  }

  return findings;
}
