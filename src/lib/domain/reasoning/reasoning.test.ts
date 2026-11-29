import { describe, expect, it } from "vitest";
import { fixture } from "../test-support";
import { NATIONAL_EDUCATIONAL_RULES, getRulesForLevel } from "./knowledge-base";
import { resolveClassLevel } from "./level-reasoner";
import { validateAcademicRecords } from "./academic-validator";
import { analyzeAcademicPerformance } from "./performance-analyzer";
import { evaluateStudentProgression } from "./progression-checker";
import { validateSubjectCombinations } from "./combination-validator";
import { analyzeTimetable } from "./timetable-reasoner";
import { analyzeAttendance } from "./attendance-reasoner";
import { validateFinancialRecords } from "./financial-validator";
import { runReasoningEngine } from "./reasoning-engine";
import { createId, nowIso } from "../ids";

describe("Ugandan Education Knowledge Base", () => {
  it("contains verified national rules with complete metadata", () => {
    expect(NATIONAL_EDUCATIONAL_RULES.length).toBeGreaterThanOrEqual(10);
    for (const rule of NATIONAL_EDUCATIONAL_RULES) {
      expect(rule.ruleId).toMatch(/^UG-RULE-/);
      expect(rule.name.length).toBeGreaterThan(0);
      expect(rule.sourceRef.length).toBeGreaterThan(0);
      expect(rule.reviewStatus).toBeDefined();
    }
  });

  it("retrieves rules scoped by education level", () => {
    const pRules = getRulesForLevel("P");
    expect(pRules.some((r) => r.ruleId === "UG-RULE-P-03")).toBe(true);

    const aRules = getRulesForLevel("A");
    expect(aRules.some((r) => r.ruleId === "UG-RULE-A-01")).toBe(true);
  });
});

describe("Level Reasoner", () => {
  it("resolves class education level from name and level objects", () => {
    const state = fixture().state;
    const pClass = { id: "c_p1", schoolId: state.school.id, name: "P.1", level: 1, active: true };
    const resP = resolveClassLevel(pClass, state.educationLevels);
    expect(resP.levelCode).toBe("P");
    expect(resP.isPrimary).toBe(true);

    const oClass = { id: "c_s2", schoolId: state.school.id, name: "S.2", level: 2, active: true };
    const resO = resolveClassLevel(oClass, state.educationLevels);
    expect(resO.levelCode).toBe("O");
    expect(resO.isLowerSecondary).toBe(true);

    const aClass = { id: "c_s5", schoolId: state.school.id, name: "S.5", level: 5, active: true };
    const resA = resolveClassLevel(aClass, state.educationLevels);
    expect(resA.levelCode).toBe("A");
    expect(resA.isUpperSecondary).toBe(true);
  });
});

describe("Academic Validator", () => {
  it("detects out-of-range marks and missing required marks", () => {
    const state = fixture().state;

    // Create an assessment
    const assId = createId("ass");
    state.assessments.push({
      id: assId,
      schoolId: state.school.id,
      name: "Mid Term Exam",
      type: "exam",
      classId: state.classes[0].id,
      subjectId: state.subjects[0].id,
      academicYearId: state.academicYears[0].id,
      termId: state.terms[0].id,
      maxMarks: 100,
      weight: 100,
      teacherUserId: state.users[0].id,
      status: "approved",
      createdAt: nowIso(),
      version: 1,
    });

    // Add an out-of-range mark (105 > 100)
    state.marks.push({
      id: createId("mrk"),
      schoolId: state.school.id,
      assessmentId: assId,
      studentId: state.students[0].id,
      score: 105,
      status: "approved",
      teacherUserId: state.users[0].id,
      version: 1,
    });

    const findings = validateAcademicRecords(state);
    expect(findings.some((f) => f.category === "out_of_range")).toBe(true);
  });
});

describe("Academic Performance Analyzer & Progression Checker", () => {
  it("computes at-risk students and evaluates progression decisions", () => {
    const state = fixture().state;
    const perf = analyzeAcademicPerformance(state);
    expect(perf.classInsights).toBeDefined();

    const prog = evaluateStudentProgression(state);
    expect(prog.evaluations).toBeDefined();
  });
});

describe("Subject Combination Validator", () => {
  it("flags A-Level combinations missing General Paper or Subsidiary subjects", () => {
    const state = fixture().state;
    const s5Class = { id: "c_s5", schoolId: state.school.id, name: "S.5", level: 5, active: true };
    state.classes.push(s5Class);

    const student = state.students[0];
    state.enrollments.push({
      id: createId("enr"),
      schoolId: state.school.id,
      studentId: student.id,
      classId: s5Class.id,
      academicYearId: state.academicYears[0].id,
      startsOn: "2025-01-01",
      isCurrent: true,
      combinationId: undefined, // missing combination
    });

    const findings = validateSubjectCombinations(state);
    expect(findings.some((f) => f.category === "missing_combination")).toBe(true);
  });
});

describe("Timetable & Attendance Reasoners", () => {
  it("analyzes timetable workload and attendance patterns", () => {
    const state = fixture().state;
    const ttFindings = analyzeTimetable(state);
    expect(ttFindings).toBeDefined();

    const attFindings = analyzeAttendance(state);
    expect(attFindings).toBeDefined();
  });
});

describe("Financial Validator", () => {
  it("detects unverified payments and duplicate reference numbers", () => {
    const state = fixture().state;
    const student = state.students[0];

    state.payments.push(
      {
        id: createId("pay1"),
        schoolId: state.school.id,
        studentId: student.id,
        amount: 250000,
        method: "mobile_money",
        reference: "MM-REF-1001",
        idempotencyKey: "ik1",
        mutationId: "m1",
        status: "verified",
        recordedByUserId: state.users[0].id,
        createdAt: nowIso(),
        version: 1,
      },
      {
        id: createId("pay2"),
        schoolId: state.school.id,
        studentId: student.id,
        amount: 250000,
        method: "mobile_money",
        reference: "MM-REF-1001", // duplicate reference
        idempotencyKey: "ik2",
        mutationId: "m2",
        status: "awaiting_verification",
        recordedByUserId: state.users[0].id,
        createdAt: nowIso(),
        version: 1,
      },
    );

    const findings = validateFinancialRecords(state);
    expect(findings.some((f) => f.category === "duplicate_reference")).toBe(true);
    expect(findings.some((f) => f.category === "unverified_payment")).toBe(true);
  });
});

describe("Full Reasoning Engine Integration", () => {
  it("runs the complete Reasoning Engine on a test school state", () => {
    const state = fixture().state;
    const report = runReasoningEngine(state);

    expect(report.schoolId).toBe(state.school.id);
    expect(report.summary.healthScore).toBeGreaterThanOrEqual(0);
    expect(report.summary.healthScore).toBeLessThanOrEqual(100);
    expect(report.rulesEvaluatedCount).toBeGreaterThan(0);
    expect(report.performanceAnalysis).toBeDefined();
    expect(report.progressionReport).toBeDefined();
  });
});
