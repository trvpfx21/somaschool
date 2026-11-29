import { educationLevelFor, sortedClasses } from "./classes";
import type {
  AcademicYear,
  AcademicYearStatus,
  Enrollment,
  ProgressionKind,
  SchoolClass,
  SchoolState,
  Student,
} from "./types";

/**
 * Ugandan academic progression
 * ----------------------------
 * Promotion is never automatic. This module only works out what the *possible*
 * answers are for each student (the next class in their own education level, or
 * the end of a cycle) and validates a plan an authorized administrator has
 * confirmed. Historical enrolments and results are never touched here — a
 * roll-over adds a new enrolment and leaves every previous one in place.
 */

export const PROGRESSION_KINDS: { value: ProgressionKind; label: string; hint: string }[] = [
  { value: "promote", label: "Promote to the next class", hint: "Creates a new class placement in the new year." },
  { value: "repeat", label: "Repeat the current class", hint: "Same class in the new year; previous year is kept." },
  { value: "complete", label: "Completed a cycle", hint: "P.7, S.4 or S.6 — the student finishes school." },
  { value: "transfer", label: "Transfer to another school", hint: "Recorded as transferred; history is preserved." },
  { value: "withdraw", label: "Withdraw / discontinue", hint: "Recorded as inactive; history is preserved." },
];

export function progressionKindLabel(kind: ProgressionKind): string {
  return PROGRESSION_KINDS.find((item) => item.value === kind)?.label ?? kind;
}

export function academicYearStatusOf(year: AcademicYear): AcademicYearStatus {
  return year.status ?? "open";
}

export function academicYearStatusLabel(year: AcademicYear): string {
  const status = academicYearStatusOf(year);
  if (year.isCurrent) return status === "open" ? "Current" : `Current · ${status}`;
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function currentEnrollmentFor(state: Pick<SchoolState, "enrollments">, student: Student): Enrollment | undefined {
  return (
    state.enrollments.find((item) => item.id === student.currentEnrollmentId) ??
    state.enrollments.find((item) => item.studentId === student.id && item.isCurrent)
  );
}

/**
 * The class a student moves into when promoted: the next class of their own
 * education level. P.7 has no successor inside Primary (the cycle is complete),
 * S.4 none inside O-Level, S.6 none inside A-Level. A school that renamed or
 * added classes simply gets its own ordering, because everything is derived from
 * the class records it configured.
 */
export function nextClassFor(state: Pick<SchoolState, "classes" | "educationLevels">, classId: string): SchoolClass | undefined {
  const current = state.classes.find((item) => item.id === classId);
  if (!current) return undefined;
  const level = educationLevelFor(current, state.educationLevels);
  const peers = sortedClasses(
    state.classes.filter(
      (item) =>
        item.active &&
        (level ? educationLevelFor(item, state.educationLevels)?.id === level.id : !educationLevelFor(item, state.educationLevels)),
    ),
    state.educationLevels,
  );
  const index = peers.findIndex((item) => item.id === current.id);
  if (index === -1) return undefined;
  const next = peers[index + 1];
  if (!next || next.level <= current.level) return undefined;
  return next;
}

/** "Primary", "Ordinary Level", … — used in "Completed the Primary cycle". */
export function cycleLabelFor(state: Pick<SchoolState, "classes" | "educationLevels">, classId: string): string {
  const current = state.classes.find((item) => item.id === classId);
  if (!current) return "school";
  return educationLevelFor(current, state.educationLevels)?.name ?? "school";
}

/** The class a "promote" decision points at by default, or undefined when the
 * student is at the end of their cycle (where the sensible default is
 * "complete"). */
export function suggestedPromotionTarget(
  state: Pick<SchoolState, "classes" | "educationLevels">,
  classId: string | undefined,
): SchoolClass | undefined {
  if (!classId) return undefined;
  return nextClassFor(state, classId);
}

export function defaultProgressionKind(
  state: Pick<SchoolState, "classes" | "educationLevels">,
  classId: string | undefined,
): ProgressionKind {
  return suggestedPromotionTarget(state, classId) ? "promote" : "complete";
}

export interface ProgressionRow {
  student: Student;
  enrollment: Enrollment;
  className: string;
  streamName?: string;
  /** Class the promotion would move the student into (undefined at cycle end). */
  nextClass?: SchoolClass;
  nextStreamId?: string;
  suggestedKind: ProgressionKind;
  /** True when a roll-over has already been applied to this student for this
   * year — they must not be promoted a second time. */
  alreadyApplied: boolean;
  /** Existing recorded decision for this student, when one exists. */
  recorded?: {
    kind: ProgressionKind;
    toClassId?: string;
    toStreamId?: string;
    note?: string;
  };
}

export interface ProgressionGroup {
  classId: string;
  className: string;
  rows: ProgressionRow[];
}

/**
 * Every student enrolled in `fromYearId`, grouped by their class, with the
 * decision the school would make by default. Students already recorded as
 * graduated/transferred are left out — there is nothing left to decide.
 */
export function progressionGroups(
  state: Pick<
    SchoolState,
    "students" | "enrollments" | "classes" | "streams" | "educationLevels" | "promotionDecisions"
  >,
  fromYearId: string,
): ProgressionGroup[] {
  const groups = new Map<string, ProgressionGroup>();
  const orderedClasses = sortedClasses(state.classes, state.educationLevels);
  for (const student of state.students) {
    if (student.status !== "active") continue;
    const enrollment =
      state.enrollments.find(
        (item) => item.studentId === student.id && item.academicYearId === fromYearId && item.isCurrent,
      ) ?? state.enrollments.find((item) => item.id === student.currentEnrollmentId && item.academicYearId === fromYearId);
    if (!enrollment) continue;
    const schoolClass = state.classes.find((item) => item.id === enrollment.classId);
    if (!schoolClass) continue;
    const stream = enrollment.streamId ? state.streams.find((item) => item.id === enrollment.streamId) : undefined;
    const nextClass = nextClassFor(state, schoolClass.id);
    const recorded = state.promotionDecisions.find(
      (item) => item.studentId === student.id && item.fromYearId === fromYearId && item.status !== "cancelled",
    );
    const row: ProgressionRow = {
      student,
      enrollment,
      alreadyApplied: recorded?.status === "applied",
      className: schoolClass.name,
      streamName: stream?.name,
      nextClass,
      nextStreamId: stream && nextClass ? streamMatchFor(state, nextClass.id, stream.name) : undefined,
      suggestedKind: nextClass ? "promote" : "complete",
      recorded: recorded
        ? {
            kind: recorded.kind,
            toClassId: recorded.toClassId,
            toStreamId: recorded.toStreamId,
            note: recorded.note,
          }
        : undefined,
    };
    const key = schoolClass.id;
    const existing = groups.get(key);
    if (existing) existing.rows.push(row);
    else groups.set(key, { classId: schoolClass.id, className: schoolClass.name, rows: [row] });
  }
  const order = new Map(orderedClasses.map((item, index) => [item.id, index]));
  return [...groups.values()]
    .map((group) => ({
      ...group,
      rows: group.rows.sort((a, b) =>
        `${a.student.lastName}${a.student.firstName}`.localeCompare(`${b.student.lastName}${b.student.firstName}`),
      ),
    }))
    .sort((a, b) => (order.get(a.classId) ?? 99) - (order.get(b.classId) ?? 99));
}

/** A stream with the same name in the destination class, so P.3 "East" becomes
 * P.4 "East" when that stream exists. */
function streamMatchFor(state: Pick<SchoolState, "streams">, classId: string, streamName: string): string | undefined {
  return state.streams.find(
    (item) => item.classId === classId && item.name.trim().toLowerCase() === streamName.trim().toLowerCase(),
  )?.id;
}

export interface ProgressionDecisionInput {
  studentId: string;
  kind: ProgressionKind;
  toClassId?: string;
  toStreamId?: string;
  note?: string;
}

export interface ProgressionValidation {
  errors: string[];
  unresolved: string[];
}

/**
 * Validates a whole roll-over before anything is written. The caller (the
 * engine) turns any error into a rejection, so a half-applied promotion can
 * never be saved.
 */
export function validateProgression(input: {
  state: Pick<
    SchoolState,
    "students" | "enrollments" | "classes" | "streams" | "educationLevels" | "academicYears" | "promotionDecisions"
  >;
  fromYearId: string;
  toYearId: string;
  decisions: ProgressionDecisionInput[];
  allowUnresolved?: boolean;
}): ProgressionValidation {
  const errors: string[] = [];
  const unresolved: string[] = [];
  const { state, fromYearId, toYearId, decisions } = input;
  const fromYear = state.academicYears.find((item) => item.id === fromYearId);
  const toYear = state.academicYears.find((item) => item.id === toYearId);
  if (!fromYear) errors.push("The academic year being closed was not found.");
  if (!toYear) errors.push("The academic year that follows was not found.");
  if (fromYear && toYear && fromYear.id === toYear.id) {
    errors.push("A roll-over needs a different destination academic year.");
  }
  if (fromYear && toYear && toYear.startsOn < fromYear.startsOn) {
    errors.push("The destination year starts before the year being closed.");
  }

  const groups = progressionGroups(state, fromYearId);
  // Already-rolled-over students are not waiting for a decision.
  const expected = new Set(
    groups.flatMap((group) => group.rows.filter((row) => !row.alreadyApplied).map((row) => row.student.id)),
  );
  // Nothing left to roll over: every active student already has an applied
  // decision for this year, or none were enrolled. Accepting an empty plan would
  // write a no-op promotion, close the year again and add an empty audit entry.
  if (expected.size === 0) {
    errors.push("Every student in that year already has a promotion decision for it.");
  }

  const seen = new Set<string>();
  for (const decision of decisions) {
    const alreadyApplied = state.promotionDecisions.some(
      (item) => item.studentId === decision.studentId && item.fromYearId === fromYearId && item.status === "applied",
    );
    if (alreadyApplied) {
      errors.push("Promotion has already been applied to one of the selected students for this year.");
      continue;
    }
    if (!expected.has(decision.studentId)) {
      errors.push("A decision refers to a student who is not enrolled in that year.");
      continue;
    }
    if (seen.has(decision.studentId)) {
      errors.push("The same student has more than one decision.");
      continue;
    }
    seen.add(decision.studentId);
    if (!PROGRESSION_KINDS.some((item) => item.value === decision.kind)) {
      errors.push("One of the decisions is not a valid progression choice.");
      continue;
    }
    if (decision.kind === "promote" || decision.kind === "repeat") {
      const target = state.classes.find((item) => item.id === decision.toClassId);
      if (!target) {
        errors.push("Every promotion and repetition needs a destination class.");
        continue;
      }
      if (!target.active) errors.push(`The destination class "${target.name}" is inactive.`);
      if (decision.kind === "promote") {
        const row = groups
          .flatMap((group) => group.rows)
          .find((item) => item.student.id === decision.studentId);
        if (row && row.enrollment.classId === target.id && !nextClassFor(state, row.enrollment.classId)) {
          errors.push("A student at the end of a cycle cannot be promoted inside it — mark them as completed instead.");
        }
      }
      if (decision.toStreamId) {
        const stream = state.streams.find((item) => item.id === decision.toStreamId);
        if (!stream || stream.classId !== target.id) {
          errors.push("A selected stream does not belong to its destination class.");
        }
      }
    }
  }
  for (const studentId of expected) {
    if (!seen.has(studentId)) unresolved.push(studentId);
  }
  if (unresolved.length && !input.allowUnresolved) {
    errors.push(
      `${unresolved.length} student(s) have no progression decision. Decide for every student, or confirm that unresolved students should stay in their current class.`,
    );
  }
  return { errors, unresolved };
}
