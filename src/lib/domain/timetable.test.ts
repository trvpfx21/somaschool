import { describe, expect, it } from "vitest";
import { classSizesOf } from "./engine";
import { createId, nowIso } from "./ids";
import { generateTimetable, validateTimetable } from "./timetable";
import { apply, applyDenied, fixture } from "./test-support";
import type {
  Period,
  SchoolState,
  TeachingAssignment,
  TimetableLesson,
  TimetableVersion,
  Weekday,
} from "./types";

const schoolId = "sch_tt";

function mkPeriod(
  id: string,
  day: Weekday,
  index: number,
  startsAt: string,
  endsAt: string,
  kind: Period["kind"] = "lesson",
): Period {
  return { id, schoolId, name: id, day, index, startsAt, endsAt, kind };
}

function mkLesson(id: string, over: Partial<TimetableLesson>): TimetableLesson {
  return {
    id,
    schoolId,
    versionId: "ttv_1",
    day: "mon",
    periodId: "prd_1",
    classId: "cls_1",
    subjectId: "sub_1",
    teacherUserId: "usr_1",
    status: "draft",
    updatedAt: nowIso(),
    ...over,
  };
}

function mkAssignment(over: Partial<TeachingAssignment>): TeachingAssignment {
  return {
    id: "asg_1",
    schoolId,
    teacherUserId: "usr_1",
    classId: "cls_1",
    subjectId: "sub_1",
    academicYearId: "year_1",
    status: "active",
    ...over,
  };
}

const periods: Period[] = [
  mkPeriod("prd_1", "mon", 1, "08:00", "08:40"),
  mkPeriod("prd_2", "mon", 2, "08:40", "09:20"),
  mkPeriod("prd_3", "mon", 3, "10:00", "10:20", "break"),
];

describe("validateTimetable", () => {
  it("flags one teacher booked into two lessons at the same time", () => {
    const conflicts = validateTimetable(
      [
        mkLesson("ttl_a", { periodId: "prd_1", classId: "cls_1", subjectId: "sub_1", teacherUserId: "usr_1" }),
        mkLesson("ttl_b", { periodId: "prd_1", classId: "cls_2", subjectId: "sub_2", teacherUserId: "usr_1" }),
      ],
      { periods, rooms: [], assignments: [], availability: [], classSizes: {} },
    );
    expect(conflicts.some((item) => item.code === "teacher_clash")).toBe(true);
    expect(conflicts.some((item) => item.code === "class_clash")).toBe(false);
  });

  it("flags one class given two lessons in the same slot", () => {
    const conflicts = validateTimetable(
      [
        mkLesson("ttl_a", { periodId: "prd_1", subjectId: "sub_1" }),
        mkLesson("ttl_b", { periodId: "prd_1", subjectId: "sub_2" }),
      ],
      { periods, rooms: [], assignments: [], availability: [], classSizes: {} },
    );
    expect(conflicts.some((item) => item.code === "class_clash")).toBe(true);
  });

  it("flags a lesson scheduled into a break", () => {
    const conflicts = validateTimetable([mkLesson("ttl_a", { periodId: "prd_3" })], {
      periods,
      rooms: [],
      assignments: [],
      availability: [],
      classSizes: {},
    });
    expect(conflicts.some((item) => item.code === "non_lesson_period")).toBe(true);
  });

  it("flags a teacher the school marked unavailable for that slot", () => {
    const conflicts = validateTimetable([mkLesson("ttl_a", { periodId: "prd_1", teacherUserId: "usr_9" })], {
      periods,
      rooms: [],
      assignments: [],
      availability: [
        { id: "avl_1", schoolId, userId: "usr_9", day: "mon", periodId: "prd_1", available: false },
      ],
      classSizes: {},
    });
    expect(conflicts.some((item) => item.code === "teacher_unavailable")).toBe(true);
  });

  it("flags a room too small for the class", () => {
    const conflicts = validateTimetable([mkLesson("ttl_a", { periodId: "prd_1", roomId: "rom_1" })], {
      periods,
      rooms: [{ id: "rom_1", schoolId, name: "Hall", capacity: 20, active: true }],
      assignments: [],
      availability: [],
      classSizes: { cls_1: 30 },
    });
    expect(conflicts.some((item) => item.code === "room_capacity")).toBe(true);
  });

  it("flags an assignment scheduled for fewer periods than it needs", () => {
    const conflicts = validateTimetable(
      [mkLesson("ttl_a", { periodId: "prd_1", assignmentId: "asg_1" })], {
      periods,
      rooms: [],
      assignments: [mkAssignment({ periodsPerWeek: 3 })],
      availability: [],
      classSizes: {},
    });
    expect(conflicts.some((item) => item.code === "missing_required_period")).toBe(true);
  });

  it("accepts a timetable that satisfies every constraint", () => {
    const conflicts = validateTimetable(
      [
        mkLesson("ttl_a", {
          periodId: "prd_1",
          classId: "cls_1",
          subjectId: "sub_1",
          teacherUserId: "usr_1",
          assignmentId: "asg_1",
        }),
        mkLesson("ttl_b", {
          periodId: "prd_2",
          classId: "cls_1",
          subjectId: "sub_1",
          teacherUserId: "usr_1",
          assignmentId: "asg_1",
        }),
      ],
      {
        periods,
        rooms: [],
        assignments: [mkAssignment({ periodsPerWeek: 2 })],
        availability: [],
        classSizes: {},
      },
    );
    expect(conflicts).toEqual([]);
  });
});

describe("generateTimetable", () => {
  const weekPeriods: Period[] = [
    mkPeriod("prd_m1", "mon", 1, "08:00", "08:40"),
    mkPeriod("prd_m2", "mon", 2, "08:40", "09:20"),
    mkPeriod("prd_t1", "tue", 1, "08:00", "08:40"),
    mkPeriod("prd_t2", "tue", 2, "08:40", "09:20"),
  ];
  const version: TimetableVersion = {
    id: "ttv_1",
    schoolId,
    academicYearId: "year_1",
    name: "Draft",
    status: "draft",
    createdAt: nowIso(),
  };

  it("places every assignment when there is a free slot for it", () => {
    const assignments = [
      mkAssignment({ id: "asg_1", periodsPerWeek: 2 }),
      mkAssignment({ id: "asg_2", teacherUserId: "usr_2", classId: "cls_2", subjectId: "sub_2", periodsPerWeek: 2 }),
    ];
    const result = generateTimetable({
      schoolId,
      version,
      periods: weekPeriods,
      rooms: [],
      assignments,
      availability: [],
      classSizes: {},
      existing: [],
      days: ["mon", "tue"],
    });
    expect(result.unplaced).toEqual([]);
    expect(result.lessons).toHaveLength(4);
    expect(result.conflicts).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("reports what it could not place when a teacher is blocked all week", () => {
    const result = generateTimetable({
      schoolId,
      version,
      periods: weekPeriods,
      rooms: [],
      assignments: [mkAssignment({ id: "asg_1", teacherUserId: "usr_9", periodsPerWeek: 2 })],
      availability: weekPeriods.map((period, index) => ({
        id: `avl_${index}`,
        schoolId,
        userId: "usr_9",
        day: period.day,
        periodId: period.id,
        available: false,
      })),
      classSizes: {},
      existing: [],
      days: ["mon", "tue"],
    });
    expect(result.lessons).toEqual([]);
    expect(result.unplaced).toHaveLength(1);
    expect(result.unplaced[0]?.placed).toBe(0);
    expect(result.valid).toBe(false);
  });
});

describe("classSizesOf", () => {
  it("counts every enrolment exactly once per key", () => {
    const state = {
      enrollments: [
        { id: "enr_1", classId: "cls_1", streamId: "str_a", isCurrent: true },
        { id: "enr_2", classId: "cls_1", streamId: "str_a", isCurrent: true },
        { id: "enr_3", classId: "cls_1", isCurrent: true },
        { id: "enr_4", classId: "cls_2", isCurrent: true },
        { id: "enr_5", classId: "cls_3", isCurrent: false },
      ],
    } as unknown as SchoolState;
    // The class total counts each student once — no double counting for
    // classes without streams, which used to make rooms look too small.
    expect(classSizesOf(state)).toEqual({ "cls_1:str_a": 2, cls_1: 3, cls_2: 1 });
  });
});

describe("timetable save and publish flow", () => {
  function lessonsFor(
    state: SchoolState,
    versionId: string,
    assignment: TeachingAssignment,
    periodIds: string[],
  ): TimetableLesson[] {
    return periodIds.map((periodId) => {
      const period = state.periods.find((item) => item.id === periodId);
      return {
        id: createId("ttl"),
        schoolId: state.school.id,
        versionId,
        day: period?.day ?? "mon",
        periodId,
        classId: assignment.classId,
        streamId: assignment.streamId,
        subjectId: assignment.subjectId,
        teacherUserId: assignment.teacherUserId,
        assignmentId: assignment.id,
        status: "draft",
        updatedAt: nowIso(),
      };
    });
  }

  it("refuses a clashing draft, accepts a clean one and publishes it", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");

    const withVersion = apply(
      state,
      owner,
      record(owner, "timetable.version.create", {
        academicYearId: state.school.academicYearId,
        termId: state.school.termId,
        name: "Term 1 draft",
      }),
    );
    const version = withVersion.timetableVersions.at(-1);
    expect(version).toBeDefined();
    const assignment = withVersion.assignments[0];
    expect(assignment).toBeDefined();

    // One lesson period on each school day: exactly what the assignment needs.
    const days = withVersion.school.timetableConfig?.days ?? ["mon"];
    const firstLessonPeriod = days
      .map((day) => withVersion.periods.find((item) => item.day === day && item.kind === "lesson"))
      .filter((item): item is Period => Boolean(item))
      .map((item) => item.id);

    // Two lessons for the same class in the same slot: the server must refuse.
    const clashing = lessonsFor(withVersion, version!.id, assignment, [
      firstLessonPeriod[0] as string,
      firstLessonPeriod[0] as string,
    ]).map((lesson, index) => ({ ...lesson, id: `ttl_clash_${index}`, subjectId: assignment.subjectId }));
    const denied = applyDenied(
      withVersion,
      owner,
      record(owner, "timetable.lessons.save", { versionId: version!.id, lessons: clashing }),
      "timetable_conflict",
    );
    expect(denied.message).toMatch(/conflict/i);

    const clean = lessonsFor(withVersion, version!.id, assignment, firstLessonPeriod);
    const saved = apply(
      withVersion,
      owner,
      record(owner, "timetable.lessons.save", { versionId: version!.id, lessons: clean }),
    );
    expect(saved.timetableLessons.filter((item) => item.versionId === version!.id)).toHaveLength(
      firstLessonPeriod.length,
    );

    const published = apply(
      saved,
      owner,
      record(owner, "timetable.version.publish", { versionId: version!.id }),
    );
    const publishedVersion = published.timetableVersions.find((item) => item.id === version!.id);
    expect(publishedVersion?.status).toBe("published");
    expect(
      published.timetableLessons.filter((item) => item.versionId === version!.id && item.status === "published"),
    ).toHaveLength(firstLessonPeriod.length);

    // A published timetable is never overwritten.
    const rejected = applyDenied(
      published,
      owner,
      record(owner, "timetable.lessons.save", { versionId: version!.id, lessons: [] }),
    );
    expect(rejected.message).toMatch(/published/i);
  });

  it("does not let a teacher publish a timetable", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const teacher = actor("teacher");
    const withVersion = apply(
      state,
      owner,
      record(owner, "timetable.version.create", {
        academicYearId: state.school.academicYearId,
        name: "Term 1 draft",
      }),
    );
    const version = withVersion.timetableVersions.at(-1);
    applyDenied(
      withVersion,
      teacher,
      record(teacher, "timetable.version.publish", { versionId: version!.id }),
    );
  });
});
