import { emptySchoolState } from "./engine";
import { DEFAULT_UGANDA_STYLE_SCALE } from "./grading";
import { createId, nowIso } from "./ids";
import type { Period, SchoolState, UserAccount, Weekday } from "./types";

const TIMETABLE_DAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri"];
const LESSON_MINUTES = 40;

/** Mon–Fri teaching periods with a mid-morning break and lunch. */
function demonstrationPeriods(schoolId: string, branchId: string): Period[] {
  const slots: { name: string; startsAt: string; endsAt: string; kind: Period["kind"] }[] = [
    { name: "Period 1", startsAt: "08:00", endsAt: "08:40", kind: "lesson" },
    { name: "Period 2", startsAt: "08:40", endsAt: "09:20", kind: "lesson" },
    { name: "Period 3", startsAt: "09:20", endsAt: "10:00", kind: "lesson" },
    { name: "Break", startsAt: "10:00", endsAt: "10:20", kind: "break" },
    { name: "Period 4", startsAt: "10:20", endsAt: "11:00", kind: "lesson" },
    { name: "Period 5", startsAt: "11:00", endsAt: "11:40", kind: "lesson" },
    { name: "Lunch", startsAt: "11:40", endsAt: "12:20", kind: "lunch" },
    { name: "Period 6", startsAt: "12:20", endsAt: "13:00", kind: "lesson" },
  ];
  const periods: Period[] = [];
  for (const day of TIMETABLE_DAYS) {
    slots.forEach((slot, index) => {
      periods.push({
        id: createId("prd"),
        schoolId,
        branchId,
        name: slot.name,
        day,
        index: index + 1,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        kind: slot.kind,
      });
    });
  }
  return periods;
}

export function demonstrationState(owner: UserAccount, schoolName = "Demonstration Primary School"): SchoolState {
  const schoolId = createId("sch");
  const yearId = createId("year");
  const termId = createId("term");
  const branchId = createId("brn");
  const p7 = createId("cls");
  const p6 = createId("cls");
  const streamA = createId("str");
  const math = createId("sub");
  const eng = createId("sub");
  const primaryLevel = createId("lvl");
  const mthDept = createId("dpt");
  const langDept = createId("dpt");
  const teacher = {
    id: createId("usr"),
    email: "teacher.demo@somaschool.local",
    fullName: "Amina Nalwoga",
    passwordHash: owner.passwordHash,
    createdAt: nowIso(),
    mustChangePassword: true,
  };
  const dos = {
    id: createId("usr"),
    email: "dos.demo@somaschool.local",
    fullName: "Joseph Okello",
    passwordHash: owner.passwordHash,
    createdAt: nowIso(),
    mustChangePassword: true,
  };
  const bursar = {
    id: createId("usr"),
    email: "bursar.demo@somaschool.local",
    fullName: "Grace Atim",
    passwordHash: owner.passwordHash,
    createdAt: nowIso(),
    mustChangePassword: true,
  };
  const cashier = {
    id: createId("usr"),
    email: "cashier.demo@somaschool.local",
    fullName: "Peter Mukasa",
    passwordHash: owner.passwordHash,
    createdAt: nowIso(),
    mustChangePassword: true,
  };
  const secretary = {
    id: createId("usr"),
    email: "secretary.demo@somaschool.local",
    fullName: "Sarah Namutebi",
    passwordHash: owner.passwordHash,
    createdAt: nowIso(),
    mustChangePassword: true,
  };
  const student1 = createId("stu");
  const student2 = createId("stu");
  const student3 = createId("stu");

  return emptySchoolState({
    school: {
      id: schoolId,
      name: schoolName,
      shortName: "DPS",
      timezone: "Africa/Kampala",
      currency: "UGX",
      brandColor: "#0f766e",
      academicYearId: yearId,
      termId,
      district: "Kampala",
      timetableConfig: { days: [...TIMETABLE_DAYS], lessonDurationMinutes: LESSON_MINUTES },
      numbering: {
        student: { prefix: "SMS", useBranchShortcode: true, useYear: true, padding: 4, next: 4 },
        teacher: { prefix: "TCH", useBranchShortcode: true, useYear: true, padding: 4, next: 2 },
      },
      createdAt: nowIso(),
      version: 1,
    },
    users: [owner, teacher, dos, bursar, cashier, secretary],
    memberships: [
      { id: createId("mem"), schoolId, userId: owner.id, role: "owner", active: true, createdAt: nowIso() },
      { id: createId("mem"), schoolId, userId: teacher.id, role: "teacher", active: true, createdAt: nowIso() },
      { id: createId("mem"), schoolId, userId: dos.id, role: "dos", active: true, createdAt: nowIso() },
      { id: createId("mem"), schoolId, userId: bursar.id, role: "bursar", active: true, createdAt: nowIso() },
      { id: createId("mem"), schoolId, userId: cashier.id, role: "cashier", active: true, createdAt: nowIso() },
      { id: createId("mem"), schoolId, userId: secretary.id, role: "secretary", active: true, createdAt: nowIso() },
    ],
    branches: [
      {
        id: branchId,
        schoolId,
        name: "Main Campus",
        shortcode: "MAIN",
        address: "Plot 1, Kampala Road",
        isMain: true,
        active: true,
        createdAt: nowIso(),
      },
    ],
    educationLevels: [
      { id: primaryLevel, schoolId, name: "Primary", code: "P", order: 1, active: true },
      { id: createId("lvl"), schoolId, name: "Ordinary Level", code: "O", order: 2, active: true },
      { id: createId("lvl"), schoolId, name: "Advanced Level", code: "A", order: 3, active: true },
    ],
    departments: [
      {
        id: mthDept,
        schoolId,
        name: "Mathematics",
        code: "MTH",
        branchId,
        levelId: primaryLevel,
        active: true,
        createdAt: nowIso(),
      },
      {
        id: langDept,
        schoolId,
        name: "Languages",
        code: "LAN",
        branchId,
        levelId: primaryLevel,
        active: true,
        createdAt: nowIso(),
      },
    ],
    staffProfiles: [
      {
        id: createId("spf"),
        schoolId,
        userId: teacher.id,
        employeeNumber: "TCH-MAIN-2026-0001",
        departmentId: mthDept,
        title: "Class teacher",
        joinedOn: "2026-02-02",
        createdAt: nowIso(),
      },
    ],
    academicYears: [
      { id: yearId, schoolId, name: "2026", startsOn: "2026-02-01", endsOn: "2026-12-04", isCurrent: true },
    ],
    terms: [
      { id: termId, schoolId, academicYearId: yearId, name: "Term 1", startsOn: "2026-02-01", endsOn: "2026-05-01", isCurrent: true },
    ],
    classes: [
      { id: p7, schoolId, name: "P.7", level: 7, levelId: primaryLevel, branchId, active: true },
      { id: p6, schoolId, name: "P.6", level: 6, levelId: primaryLevel, branchId, active: true },
    ],
    streams: [{ id: streamA, schoolId, classId: p7, name: "East", active: true }],
    subjects: [
      { id: math, schoolId, name: "Mathematics", code: "MATH", departmentId: mthDept, levelIds: [primaryLevel], active: true },
      { id: eng, schoolId, name: "English", code: "ENG", departmentId: langDept, levelIds: [primaryLevel], active: true },
    ],
    assignments: [
      {
        id: createId("asg"),
        schoolId,
        teacherUserId: teacher.id,
        classId: p7,
        streamId: streamA,
        subjectId: math,
        academicYearId: yearId,
        termId,
        branchId,
        departmentId: mthDept,
        status: "active",
        periodsPerWeek: 5,
        startsOn: "2026-02-01",
      },
    ],
    students: [
      { id: student1, schoolId, admissionNumber: "SMS-MAIN-2026-0001", firstName: "John", lastName: "Ssebunya", status: "active", branchId, createdAt: nowIso(), version: 1 },
      { id: student2, schoolId, admissionNumber: "SMS-MAIN-2026-0002", firstName: "Mary", lastName: "Akello", status: "active", branchId, createdAt: nowIso(), version: 1 },
      { id: student3, schoolId, admissionNumber: "SMS-MAIN-2026-0003", firstName: "David", lastName: "Tumusiime", status: "active", branchId, createdAt: nowIso(), version: 1 },
    ],
    enrollments: [
      { id: createId("enr"), schoolId, studentId: student1, classId: p7, streamId: streamA, academicYearId: yearId, termId, branchId, startsOn: "2026-02-01", isCurrent: true },
      { id: createId("enr"), schoolId, studentId: student2, classId: p7, streamId: streamA, academicYearId: yearId, termId, branchId, startsOn: "2026-02-01", isCurrent: true },
      { id: createId("enr"), schoolId, studentId: student3, classId: p6, academicYearId: yearId, termId, branchId, startsOn: "2026-02-01", isCurrent: true },
    ],
    gradingScales: [{ id: createId("grd"), schoolId, ...DEFAULT_UGANDA_STYLE_SCALE }],
    periods: demonstrationPeriods(schoolId, branchId),
    rooms: [
      { id: createId("rom"), schoolId, branchId, name: "Room A", capacity: 45, active: true },
      { id: createId("rom"), schoolId, branchId, name: "Room B", capacity: 35, active: true },
    ],
    feeStructures: [
      { id: createId("fee"), schoolId, name: "Term 1 tuition", classId: p7, academicYearId: yearId, termId, amount: 250000, active: true },
    ],
    charges: [
      { id: createId("chg"), schoolId, studentId: student1, feeStructureId: "demo", amount: 250000, description: "Term 1 tuition", createdAt: nowIso() },
      { id: createId("chg"), schoolId, studentId: student2, feeStructureId: "demo", amount: 250000, description: "Term 1 tuition", createdAt: nowIso() },
    ],
  });
}

export { TIMETABLE_DAYS, LESSON_MINUTES };
