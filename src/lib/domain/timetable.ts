import { createId, nowIso } from "./ids";
import type {
  Period,
  Room,
  TeacherAvailability,
  TeachingAssignment,
  TimetableLesson,
  TimetableVersion,
  Weekday,
} from "./types";
import { WEEKDAYS } from "./types";

/**
 * Timetable validation and generation.
 *
 * Every claim this module makes is checked: `validateTimetable` is the single
 * source of truth for "is this timetable legal", it runs in the browser before
 * a draft is offered and again on the server before anything is saved, and the
 * generator only reports success when a full validation pass comes back clean.
 */

export type ConflictCode =
  | "teacher_clash"
  | "class_clash"
  | "stream_clash"
  | "room_clash"
  | "non_lesson_period"
  | "teacher_unavailable"
  | "inactive_assignment"
  | "missing_assignment"
  | "branch_mismatch"
  | "duration_mismatch"
  | "room_capacity"
  | "room_inactive"
  | "unknown_period"
  | "missing_required_period";

export interface TimetableConflict {
  code: ConflictCode;
  message: string;
  lessonIds: string[];
}

export interface TimetableContext {
  periods: Period[];
  rooms: Room[];
  assignments: TeachingAssignment[];
  availability: TeacherAvailability[];
  /** Enrolment counts keyed by `classId` or `classId:streamId`. */
  classSizes: Record<string, number>;
  lessonDurationMinutes?: number;
  days?: Weekday[];
  branchId?: string;
}

export interface UnplacedAssignment {
  assignmentId: string;
  teacherUserId: string;
  classId: string;
  streamId?: string;
  subjectId: string;
  placed: number;
  wanted: number;
}

export interface GenerationResult {
  lessons: TimetableLesson[];
  conflicts: TimetableConflict[];
  unplaced: UnplacedAssignment[];
  /** True only when a full validation pass returned no conflicts. */
  valid: boolean;
}

export function sizeKey(classId: string, streamId?: string): string {
  return streamId ? `${classId}:${streamId}` : classId;
}

function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(":").map((part) => Number(part));
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return Number.NaN;
  return hours * 60 + minutes;
}

export function periodDurationMinutes(period: Period): number {
  return minutesOfDay(period.endsAt) - minutesOfDay(period.startsAt);
}

function label(ctx: TimetableContext, lesson: TimetableLesson): string {
  const period = ctx.periods.find((item) => item.id === lesson.periodId);
  const assignment = ctx.assignments.find((item) => item.id === lesson.assignmentId);
  const subject = assignment?.subjectId ?? lesson.subjectId;
  return `${lesson.day.toUpperCase()} ${period?.name ?? "period"} (${subject})`;
}

/**
 * Full constraint check. Returns every violation found — never a partial or
 * optimistic answer.
 */
export function validateTimetable(lessons: TimetableLesson[], ctx: TimetableContext): TimetableConflict[] {
  const conflicts: TimetableConflict[] = [];
  const push = (code: ConflictCode, message: string, lessonIds: string[]) =>
    conflicts.push({ code, message, lessonIds });

  const periodById = new Map(ctx.periods.map((item) => [item.id, item]));
  const roomById = new Map(ctx.rooms.map((item) => [item.id, item]));
  const assignmentById = new Map(ctx.assignments.map((item) => [item.id, item]));
  const allowedDays = new Set(ctx.days?.length ? ctx.days : WEEKDAYS);
  const seen = new Set<string>();

  for (const lesson of lessons) {
    const key = `${lesson.day}|${lesson.periodId}|${lesson.classId}|${lesson.streamId ?? ""}|${lesson.subjectId}`;
    if (seen.has(key)) {
      push("class_clash", `${label(ctx, lesson)} is scheduled twice for the same class.`, [lesson.id]);
    }
    seen.add(key);

    const period = periodById.get(lesson.periodId);
    if (!period) {
      push("unknown_period", `${label(ctx, lesson)} uses a period that no longer exists.`, [lesson.id]);
      continue;
    }
    if (!allowedDays.has(period.day) || period.day !== lesson.day) {
      push("branch_mismatch", `${label(ctx, lesson)} is placed on a day the school does not run.`, [lesson.id]);
    }
    if (period.kind !== "lesson") {
      push("non_lesson_period", `${label(ctx, lesson)} is scheduled during ${period.name}.`, [lesson.id]);
    }
    if (ctx.lessonDurationMinutes && periodDurationMinutes(period) !== ctx.lessonDurationMinutes) {
      push(
        "duration_mismatch",
        `${period.name} is ${periodDurationMinutes(period)} minutes but a lesson period is configured as ${ctx.lessonDurationMinutes} minutes.`,
        [lesson.id],
      );
    }
    if (ctx.branchId && period.branchId && period.branchId !== ctx.branchId) {
      push("branch_mismatch", `${label(ctx, lesson)} uses a period belonging to another branch.`, [lesson.id]);
    }

    const assignment = lesson.assignmentId ? assignmentById.get(lesson.assignmentId) : undefined;
    if (lesson.assignmentId && !assignment) {
      push("missing_assignment", `${label(ctx, lesson)} references an assignment that no longer exists.`, [lesson.id]);
    } else if (assignment && assignment.status && assignment.status !== "active") {
      push("inactive_assignment", `${label(ctx, lesson)} uses an assignment that has been ${assignment.status}.`, [lesson.id]);
    } else if (assignment && assignment.classId !== lesson.classId) {
      push("missing_assignment", `${label(ctx, lesson)} does not match its assignment's class.`, [lesson.id]);
    } else if (assignment && assignment.subjectId !== lesson.subjectId) {
      push("missing_assignment", `${label(ctx, lesson)} does not match its assignment's subject.`, [lesson.id]);
    }

    if (ctx.branchId && lesson.branchId && lesson.branchId !== ctx.branchId) {
      push("branch_mismatch", `${label(ctx, lesson)} belongs to another branch.`, [lesson.id]);
    }

    if (lesson.roomId) {
      const room = roomById.get(lesson.roomId);
      if (!room) {
        push("room_clash", `${label(ctx, lesson)} uses a room that no longer exists.`, [lesson.id]);
      } else {
        if (!room.active) push("room_inactive", `${label(ctx, lesson)} uses an inactive room.`, [lesson.id]);
        if (room.branchId && ctx.branchId && room.branchId !== ctx.branchId) {
          push("branch_mismatch", `${label(ctx, lesson)} uses a room belonging to another branch.`, [lesson.id]);
        }
        const size = ctx.classSizes[sizeKey(lesson.classId, lesson.streamId)];
        if (room.capacity && size && size > room.capacity) {
          push(
            "room_capacity",
            `${label(ctx, lesson)} needs ${size} seats but room ${room.name} holds ${room.capacity}.`,
            [lesson.id],
          );
        }
      }
    }

    const blocked = ctx.availability.find(
      (item) => item.userId === lesson.teacherUserId && item.day === lesson.day && item.periodId === lesson.periodId,
    );
    if (blocked && !blocked.available) {
      push("teacher_unavailable", `${label(ctx, lesson)} is scheduled outside the teacher's availability.`, [lesson.id]);
    }
  }

  // Pairwise clashes.
  for (let i = 0; i < lessons.length; i += 1) {
    for (let j = i + 1; j < lessons.length; j += 1) {
      const a = lessons[i];
      const b = lessons[j];
      if (a.day !== b.day || a.periodId !== b.periodId) continue;
      if (a.teacherUserId && a.teacherUserId === b.teacherUserId) {
        push("teacher_clash", `A teacher is scheduled for two lessons at the same time.`, [a.id, b.id]);
      }
      if (a.classId === b.classId && (a.streamId ?? "") === (b.streamId ?? "")) {
        push("class_clash", `A class is assigned two lessons simultaneously.`, [a.id, b.id]);
      }
      if (a.roomId && a.roomId === b.roomId) {
        push("room_clash", `A room is double-booked.`, [a.id, b.id]);
      }
    }
  }

  // Required periods per assignment.
  const byAssignment = new Map<string, TimetableLesson[]>();
  for (const lesson of lessons) {
    if (!lesson.assignmentId) continue;
    byAssignment.set(lesson.assignmentId, [...(byAssignment.get(lesson.assignmentId) ?? []), lesson]);
  }
  for (const assignment of ctx.assignments) {
    const wanted = assignment.periodsPerWeek ?? 0;
    if (wanted <= 0) continue;
    const placed = byAssignment.get(assignment.id)?.length ?? 0;
    if (placed < wanted) {
      push(
        "missing_required_period",
        `${assignment.subjectId} in ${assignment.classId} needs ${wanted} periods a week but only ${placed} are scheduled.`,
        (byAssignment.get(assignment.id) ?? []).map((item) => item.id),
      );
    }
  }

  return conflicts;
}

export interface GenerateRequest {
  schoolId: string;
  version: TimetableVersion;
  periods: Period[];
  rooms: Room[];
  assignments: TeachingAssignment[];
  availability: TeacherAvailability[];
  classSizes: Record<string, number>;
  /** Lessons already in the version (locked ones are preserved verbatim). */
  existing: TimetableLesson[];
  lessonDurationMinutes?: number;
  days?: Weekday[];
  branchId?: string;
}

/**
 * Greedy, deterministic generator: assignments are placed in a stable order
 * into the first slot that satisfies every constraint. Anything it cannot
 * place is reported in `unplaced` with the reason implied by the context — the
 * result is then fully re-validated, so `valid` is never an assumption.
 */
export function generateTimetable(request: GenerateRequest): GenerationResult {
  const { version, periods, rooms, assignments, availability, classSizes } = request;
  const days = request.days?.length ? [...request.days] : [...WEEKDAYS];
  const dayOrder = new Map<Weekday, number>(WEEKDAYS.map((day, index) => [day, index]));

  const lessonPeriods = periods
    .filter((period) => period.kind === "lesson" && days.includes(period.day))
    .filter((period) => !period.branchId || !request.branchId || period.branchId === request.branchId)
    .sort((a, b) => {
      const dayDelta = (dayOrder.get(a.day) ?? 99) - (dayOrder.get(b.day) ?? 99);
      return dayDelta !== 0 ? dayDelta : a.index - b.index;
    });

  const kept = request.existing.filter((lesson) => lesson.status === "locked");
  const lessons: TimetableLesson[] = [...kept];

  const busyTeacher = new Set(kept.map((item) => `${item.day}|${item.periodId}|${item.teacherUserId}`));
  const busyClass = new Set(kept.map((item) => `${item.day}|${item.periodId}|${sizeKey(item.classId, item.streamId)}`));
  const busyRoom = new Set(kept.map((item) => (item.roomId ? `${item.day}|${item.periodId}|${item.roomId}` : "")));

  const blocked = new Set(
    availability.filter((item) => !item.available).map((item) => `${item.day}|${item.periodId}|${item.userId}`),
  );

  const eligible = assignments
    .filter((item) => !item.status || item.status === "active")
    .filter((item) => !request.branchId || !item.branchId || item.branchId === request.branchId)
    .sort((a, b) => {
      const classDelta = a.classId.localeCompare(b.classId);
      if (classDelta !== 0) return classDelta;
      const wantedDelta = (b.periodsPerWeek ?? 0) - (a.periodsPerWeek ?? 0);
      return wantedDelta !== 0 ? wantedDelta : a.id.localeCompare(b.id);
    });

  const placedCount = new Map<string, number>();
  const unplaced: UnplacedAssignment[] = [];

  for (const assignment of eligible) {
    const wanted = assignment.periodsPerWeek ?? Number.MAX_SAFE_INTEGER;
    const freeSlots = lessonPeriods.filter((period) => {
      if (busyTeacher.has(`${period.day}|${period.id}|${assignment.teacherUserId}`)) return false;
      if (busyClass.has(`${period.day}|${period.id}|${sizeKey(assignment.classId, assignment.streamId)}`)) return false;
      if (blocked.has(`${period.day}|${period.id}|${assignment.teacherUserId}`)) return false;
      if (assignment.streamId) {
        // A stream's lessons occupy the whole class slot, so siblings cannot clash.
        if (busyClass.has(`${period.day}|${period.id}|${assignment.classId}`)) return false;
      }
      return true;
    });

    let placed = 0;
    for (const period of freeSlots) {
      if (placed >= wanted) break;
      const size = classSizes[sizeKey(assignment.classId, assignment.streamId)];
      const room = rooms.find(
        (item) =>
          item.active &&
          (!item.branchId || !request.branchId || item.branchId === request.branchId) &&
          (!item.capacity || !size || size <= item.capacity) &&
          !busyRoom.has(`${period.day}|${period.id}|${item.id}`),
      );
      const lesson: TimetableLesson = {
        id: createId("ttl"),
        schoolId: request.schoolId,
        versionId: version.id,
        branchId: request.branchId ?? assignment.branchId,
        day: period.day,
        periodId: period.id,
        classId: assignment.classId,
        streamId: assignment.streamId,
        subjectId: assignment.subjectId,
        teacherUserId: assignment.teacherUserId,
        assignmentId: assignment.id,
        roomId: room?.id,
        status: "draft",
        updatedAt: nowIso(),
      };
      lessons.push(lesson);
      busyTeacher.add(`${period.day}|${period.id}|${assignment.teacherUserId}`);
      busyClass.add(`${period.day}|${period.id}|${sizeKey(assignment.classId, assignment.streamId)}`);
      if (assignment.streamId) busyClass.add(`${period.day}|${period.id}|${assignment.classId}`);
      if (room) busyRoom.add(`${period.day}|${period.id}|${room.id}`);
      placed += 1;
    }

    placedCount.set(assignment.id, (placedCount.get(assignment.id) ?? 0) + placed);
    if (placed < wanted) {
      unplaced.push({
        assignmentId: assignment.id,
        teacherUserId: assignment.teacherUserId,
        classId: assignment.classId,
        streamId: assignment.streamId,
        subjectId: assignment.subjectId,
        placed,
        wanted: wanted === Number.MAX_SAFE_INTEGER ? placed : wanted,
      });
    }
  }

  const conflicts = validateTimetable(lessons, {
    periods,
    rooms,
    assignments,
    availability,
    classSizes,
    lessonDurationMinutes: request.lessonDurationMinutes,
    days,
    branchId: request.branchId,
  });

  return { lessons, conflicts, unplaced, valid: conflicts.length === 0 };
}

/** Which lessons would still be filled if only unlocked slots were regenerated. */
export function regenerateUnlocked(
  lessons: TimetableLesson[],
  keepLocked: boolean,
): { keep: TimetableLesson[]; replace: TimetableLesson[] } {
  return {
    keep: keepLocked ? lessons.filter((item) => item.status === "locked") : [],
    replace: keepLocked ? lessons.filter((item) => item.status !== "locked") : lessons,
  };
}
