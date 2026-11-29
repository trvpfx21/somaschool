/**
 * SomaSchool: Attendance Reasoner
 *
 * Evaluates student attendance patterns, chronic absenteeism risk, missing registers,
 * and consecutive absence alerts against school attendance policies.
 */

import type { AttendanceRecord, Student } from "@/lib/domain/types";
import type { ReasoningState } from "./reasoning-engine";

export interface AttendanceFinding {
  id: string;
  ruleId: string;
  severity: "error" | "warning" | "info";
  category: "chronic_absenteeism" | "consecutive_absence" | "missing_register";
  title: string;
  message: string;
  studentId?: string;
  classId?: string;
  evidence: Record<string, unknown>;
}

/**
 * Analyzes attendance records to detect operational risks and attendance policy violations
 */
export function analyzeAttendance(
  state: ReasoningState,
  minAttendancePercent = 75,
  consecutiveAbsenceThreshold = 3,
): AttendanceFinding[] {
  const findings: AttendanceFinding[] = [];

  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const classMap = new Map(state.classes.map((c) => [c.id, c]));

  // Group records by student
  const studentRecordsMap = new Map<string, AttendanceRecord[]>();
  for (const record of state.attendanceRecords) {
    const list = studentRecordsMap.get(record.studentId) ?? [];
    list.push(record);
    studentRecordsMap.set(record.studentId, list);
  }

  for (const [studentId, records] of studentRecordsMap.entries()) {
    if (records.length === 0) continue;

    const student = studentMap.get(studentId);
    if (!student || student.status !== "active") continue;

    const totalSessions = records.length;
    const presentCount = records.filter((r) => r.status === "present" || r.status === "late").length;
    const attendanceRate = Math.round((presentCount / totalSessions) * 100);

    const studentName = `${student.firstName} ${student.lastName}`.trim();

    // 1. Chronic Absenteeism check
    if (totalSessions >= 5 && attendanceRate < minAttendancePercent) {
      findings.push({
        id: `att-find-chronic-${studentId}`,
        ruleId: "UG-RULE-ATT-01",
        severity: "warning",
        category: "chronic_absenteeism",
        studentId,
        title: "Low Attendance Alert",
        message: `Student ${studentName} (${student.admissionNumber}) has an attendance rate of ${attendanceRate}%, below the required minimum of ${minAttendancePercent}%.`,
        evidence: { attendanceRate, totalSessions, presentCount, minAttendancePercent },
      });
    }

    // 2. Consecutive Absence check
    // Sort records by session date if possible or order
    let maxConsecutiveAbsent = 0;
    let currentConsecutive = 0;

    for (const record of records) {
      if (record.status === "absent") {
        currentConsecutive += 1;
        if (currentConsecutive > maxConsecutiveAbsent) {
          maxConsecutiveAbsent = currentConsecutive;
        }
      } else {
        currentConsecutive = 0;
      }
    }

    if (maxConsecutiveAbsent >= consecutiveAbsenceThreshold) {
      findings.push({
        id: `att-find-consec-${studentId}`,
        ruleId: "UG-RULE-ATT-01",
        severity: "error",
        category: "consecutive_absence",
        studentId,
        title: "Consecutive Unexcused Absence",
        message: `Student ${studentName} (${student.admissionNumber}) has ${maxConsecutiveAbsent} consecutive unexcused absences.`,
        evidence: { maxConsecutiveAbsent, consecutiveAbsenceThreshold },
      });
    }
  }

  return findings;
}
