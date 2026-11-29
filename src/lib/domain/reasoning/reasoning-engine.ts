/**
 * SomaSchool: Deterministic Education Reasoning Engine Orchestrator
 *
 * Coordinates all sub-reasoners (academic, progression, combinations, timetable, attendance, finance)
 * and generates a unified, categorized ReasoningReport for school decision-making.
 */

import type {
  AcademicYear,
  Assessment,
  AttendanceRecord,
  AttendanceSession,
  AuditLog,
  Branch,
  CashSession,
  ConflictItem,
  Department,
  EducationLevel,
  Enrollment,
  Expense,
  FeeStructure,
  GradingScale,
  Guardian,
  Mark,
  Membership,
  NotificationItem,
  Payment,
  Period,
  Receipt,
  ResultAction,
  Room,
  School,
  SchoolClass,
  StaffProfile,
  Stream,
  Student,
  StudentCharge,
  Subject,
  SubjectCombination,
  TeacherAvailability,
  TeachingAssignment,
  Term,
  TimetableLesson,
  TimetableVersion,
} from "@/lib/domain/types";
import type { AcademicFinding } from "./academic-validator";
import { validateAcademicRecords } from "./academic-validator";
import type { AcademicPerformanceAnalysis } from "./performance-analyzer";
import { analyzeAcademicPerformance } from "./performance-analyzer";
import type { ProgressionReport } from "./progression-checker";
import { evaluateStudentProgression } from "./progression-checker";
import type { CombinationFinding } from "./combination-validator";
import { validateSubjectCombinations } from "./combination-validator";
import type { TimetableReasoningFinding } from "./timetable-reasoner";
import { analyzeTimetable } from "./timetable-reasoner";
import type { AttendanceFinding } from "./attendance-reasoner";
import { analyzeAttendance } from "./attendance-reasoner";
import type { FinancialFinding } from "./financial-validator";
import { validateFinancialRecords } from "./financial-validator";
import type { EducationalRule } from "./knowledge-base";
import { NATIONAL_EDUCATIONAL_RULES } from "./knowledge-base";

export interface ReasoningState {
  school: School;
  users: Array<{ id: string; email: string; fullName: string }>;
  memberships: Membership[];
  branches: Branch[];
  staffProfiles: StaffProfile[];
  educationLevels: EducationLevel[];
  departments: Department[];
  combinations: SubjectCombination[];
  students: Student[];
  guardians: Guardian[];
  academicYears: AcademicYear[];
  terms: Term[];
  classes: SchoolClass[];
  streams: Stream[];
  subjects: Subject[];
  assignments: TeachingAssignment[];
  enrollments: Enrollment[];
  attendanceSessions: AttendanceSession[];
  attendanceRecords: AttendanceRecord[];
  gradingScales: GradingScale[];
  assessments: Assessment[];
  marks: Mark[];
  resultActions: ResultAction[];
  feeStructures: FeeStructure[];
  charges: StudentCharge[];
  payments: Payment[];
  receipts: Receipt[];
  expenses: Expense[];
  cashSessions: CashSession[];
  periods: Period[];
  rooms: Room[];
  teacherAvailability: TeacherAvailability[];
  timetableVersions: TimetableVersion[];
  timetableLessons: TimetableLesson[];
  auditLogs: AuditLog[];
  notifications: NotificationItem[];
  conflicts: ConflictItem[];
}

export interface ReasoningFindingItem {
  id: string;
  ruleId: string;
  ruleName?: string;
  sourceRef?: string;
  severity: "error" | "warning" | "info";
  domain: "academic" | "progression" | "combination" | "timetable" | "attendance" | "finance";
  title: string;
  message: string;
  entityId?: string;
  studentId?: string;
  classId?: string;
  subjectId?: string;
  assessmentId?: string;
  evidence: Record<string, unknown>;
}

export interface ReasoningEngineOptions {
  minAttendancePercent?: number;
  consecutiveAbsenceThreshold?: number;
  maxWeeklyPeriodsPerTeacher?: number;
  minPassScore?: number;
  minPassSubjectCount?: number;
}

export interface ReasoningReport {
  timestamp: string;
  schoolId: string;
  schoolName: string;
  findings: ReasoningFindingItem[];
  summary: {
    totalFindings: number;
    errorsCount: number;
    warningsCount: number;
    infoCount: number;
    healthScore: number; // 0 - 100
  };
  performanceAnalysis: AcademicPerformanceAnalysis;
  progressionReport: ProgressionReport;
  rulesEvaluatedCount: number;
}

/**
 * Runs the deterministic SomaSchool Ugandan Education Reasoning Engine
 */
export function runReasoningEngine(
  state: ReasoningState,
  options: ReasoningEngineOptions = {},
): ReasoningReport {
  const {
    minAttendancePercent = 75,
    consecutiveAbsenceThreshold = 3,
    maxWeeklyPeriodsPerTeacher = 28,
    minPassScore = 45,
    minPassSubjectCount = 4,
  } = options;

  const ruleMap = new Map<string, EducationalRule>(
    NATIONAL_EDUCATIONAL_RULES.map((r) => [r.ruleId, r]),
  );

  const findingsList: ReasoningFindingItem[] = [];

  // Helper to append finding with rule context
  const addFinding = (
    finding: {
      id: string;
      ruleId: string;
      severity: "error" | "warning" | "info";
      title: string;
      message: string;
      entityId?: string;
      studentId?: string;
      classId?: string;
      subjectId?: string;
      assessmentId?: string;
      evidence: Record<string, unknown>;
    },
    domain: ReasoningFindingItem["domain"],
  ) => {
    const rule = ruleMap.get(finding.ruleId);
    findingsList.push({
      ...finding,
      domain,
      ruleName: rule?.name,
      sourceRef: rule?.sourceRef,
    });
  };

  // 1. Run Academic Validator
  const academicFindings = validateAcademicRecords(state);
  for (const f of academicFindings) addFinding(f, "academic");

  // 2. Run Academic Performance Analyzer
  const performanceAnalysis = analyzeAcademicPerformance(state);

  // 3. Run Student Progression & Promotion Checker
  const progressionReport = evaluateStudentProgression(state, minPassScore, minPassSubjectCount);

  // 4. Run Subject Selection & Combination Validator
  const combinationFindings = validateSubjectCombinations(state);
  for (const f of combinationFindings) addFinding(f, "combination");

  // 5. Run Timetable & Workload Reasoner
  const timetableFindings = analyzeTimetable(state, maxWeeklyPeriodsPerTeacher);
  for (const f of timetableFindings) addFinding(f, "timetable");

  // 6. Run Attendance Reasoner
  const attendanceFindings = analyzeAttendance(state, minAttendancePercent, consecutiveAbsenceThreshold);
  for (const f of attendanceFindings) addFinding(f, "attendance");

  // 7. Run Financial & Administrative Validator
  const financialFindings = validateFinancialRecords(state);
  for (const f of financialFindings) addFinding(f, "finance");

  // Calculate Summary & Health Score
  const errorsCount = findingsList.filter((f) => f.severity === "error").length;
  const warningsCount = findingsList.filter((f) => f.severity === "warning").length;
  const infoCount = findingsList.filter((f) => f.severity === "info").length;

  // Health Score: 100 minus penalty (10 per error, 3 per warning)
  const penalty = errorsCount * 10 + warningsCount * 3;
  const healthScore = Math.max(0, Math.min(100, 100 - penalty));

  return {
    timestamp: new Date().toISOString(),
    schoolId: state.school.id,
    schoolName: state.school.name,
    findings: findingsList,
    summary: {
      totalFindings: findingsList.length,
      errorsCount,
      warningsCount,
      infoCount,
      healthScore,
    },
    performanceAnalysis,
    progressionReport,
    rulesEvaluatedCount: NATIONAL_EDUCATIONAL_RULES.length,
  };
}
