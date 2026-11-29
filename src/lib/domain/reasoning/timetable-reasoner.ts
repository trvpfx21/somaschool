/**
 * SomaSchool: Timetable & Teacher Workload Reasoner
 *
 * Evaluates timetable schedules, teacher period workloads, room capacity limits,
 * and lesson slot clashes using deterministic constraint logic.
 */

import type { ReasoningState } from "./reasoning-engine";
import { validateTimetable, sizeKey } from "@/lib/domain/timetable";

export interface TimetableReasoningFinding {
  id: string;
  ruleId: string;
  severity: "error" | "warning" | "info";
  category: "clash" | "overload" | "capacity" | "missing_period" | "availability";
  title: string;
  message: string;
  teacherUserId?: string;
  classId?: string;
  roomId?: string;
  evidence: Record<string, unknown>;
}

export function analyzeTimetable(
  state: ReasoningState,
  maxWeeklyPeriodsPerTeacher = 28,
): TimetableReasoningFinding[] {
  const findings: TimetableReasoningFinding[] = [];

  const activeVersion = state.timetableVersions.find((v) => v.status === "published") ?? state.timetableVersions[0];
  if (!activeVersion) {
    findings.push({
      id: "tt-find-no-version",
      ruleId: "UG-RULE-TT-01",
      severity: "info",
      category: "missing_period",
      title: "No Timetable Version Configured",
      message: "The school has not created or published a timetable version yet.",
      evidence: {},
    });
    return findings;
  }

  // Calculate class sizes
  const classSizes: Record<string, number> = {};
  for (const enroll of state.enrollments.filter((e) => e.isCurrent)) {
    const key = sizeKey(enroll.classId, enroll.streamId);
    classSizes[key] = (classSizes[key] ?? 0) + 1;
  }

  const lessons = state.timetableLessons.filter((l) => l.versionId === activeVersion.id);

  // 1. Run core timetable validator for clashes
  const conflicts = validateTimetable(lessons, {
    periods: state.periods,
    rooms: state.rooms,
    assignments: state.assignments,
    availability: state.teacherAvailability,
    classSizes,
    days: state.school.timetableConfig?.days,
  });

  for (const conflict of conflicts) {
    const isClash = conflict.code.includes("clash");
    findings.push({
      id: `tt-find-${conflict.code}-${conflict.lessonIds.join("-")}`,
      ruleId: "UG-RULE-TT-01",
      severity: isClash ? "error" : "warning",
      category: isClash ? "clash" : conflict.code === "room_capacity" ? "capacity" : "missing_period",
      title: `Timetable ${conflict.code.replace(/_/g, " ").toUpperCase()}`,
      message: conflict.message,
      evidence: { code: conflict.code, affectedLessonIds: conflict.lessonIds },
    });
  }

  // 2. Teacher Weekly Workload Analysis
  const teacherLessonCounts = new Map<string, number>();
  for (const lesson of lessons) {
    if (lesson.teacherUserId) {
      teacherLessonCounts.set(lesson.teacherUserId, (teacherLessonCounts.get(lesson.teacherUserId) ?? 0) + 1);
    }
  }

  const userMap = new Map(state.users.map((u) => [u.id, u]));

  for (const [teacherId, count] of teacherLessonCounts.entries()) {
    if (count > maxWeeklyPeriodsPerTeacher) {
      const user = userMap.get(teacherId);
      const name = user ? user.fullName : teacherId;
      findings.push({
        id: `tt-find-overload-${teacherId}`,
        ruleId: "UG-RULE-TT-02",
        severity: "warning",
        category: "overload",
        teacherUserId: teacherId,
        title: "Excessive Teacher Workload",
        message: `Teacher ${name} is assigned ${count} lesson periods per week, exceeding the recommended max threshold of ${maxWeeklyPeriodsPerTeacher} periods.`,
        evidence: { assignedPeriods: count, maxThreshold: maxWeeklyPeriodsPerTeacher },
      });
    }
  }

  return findings;
}
