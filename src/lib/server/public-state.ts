import { branchScope } from "@/lib/domain/branch";
import { libraryForStaff, libraryForStudent } from "@/lib/domain/library";
import type { Actor, SchoolState } from "@/lib/domain/types";
import { storageBackend } from "./store";

/**
 * The ONLY shape a browser is ever given. Everything a role must not see is
 * removed here, on the server, before the response is built — hiding a column
 * in the UI is never treated as access control.
 *
 *  1. Role filtering: teachers see their own classes, cashiers their own
 *     collections, a student sees only themselves.
 *  2. Branch scoping: a member limited to `branchIds` never receives records,
 *     classes, staff or timetable entries belonging to another branch, while a
 *     school-wide member still receives everything, unduplicated.
 *  3. Published-only results: a student's marks are sent only when the
 *     assessment itself is published, so a draft or submitted mark can never be
 *     read from the portal even by inspecting the network response.
 */

/** The portal's own account panel: identity fields the student may see about
 * their login (never the hash). */
export interface StudentAccountSummary {
  username: string;
  email: string;
  status: "active" | "suspended";
  createdAt: string;
  lastLoginAt?: string;
  mustChangePassword: boolean;
}

function staffState(state: SchoolState, actor: Actor) {
  const scope = branchScope(actor);
  const inBranch = (branchId?: string) => !scope || !branchId || scope.includes(branchId);

  const branches = state.branches.filter((item) => inBranch(item.id));

  const memberships = state.memberships.filter((item) => {
    if (!scope) return true;
    if (item.userId === actor.userId) return true;
    if (!item.branchIds || item.branchIds.length === 0) return true;
    return item.branchIds.some((id) => scope.includes(id));
  });
  const memberIds = new Set(memberships.map((item) => item.userId));
  memberIds.add(actor.userId);

  const assigned = state.assignments.filter(
    (item) => item.teacherUserId === actor.userId && inBranch(item.branchId),
  );
  const teacherClassIds = new Set(assigned.map((item) => item.classId));
  const teacherSubjectIds = new Set(assigned.map((item) => item.subjectId));

  const classes = state.classes.filter(
    (item) => inBranch(item.branchId) && (actor.role !== "teacher" || teacherClassIds.has(item.id)),
  );
  const classIds = new Set(classes.map((item) => item.id));
  const streams = state.streams.filter((item) => classIds.has(item.classId));

  const students = state.students.filter((student) => {
    if (!inBranch(student.branchId)) return false;
    if (actor.role !== "teacher") return true;
    const enrollment = state.enrollments.find(
      (item) => item.id === student.currentEnrollmentId || (item.studentId === student.id && item.isCurrent),
    );
    return enrollment ? teacherClassIds.has(enrollment.classId) : false;
  });
  const studentIds = new Set(students.map((item) => item.id));

  const enrollments = state.enrollments.filter(
    (item) => classIds.has(item.classId) && studentIds.has(item.studentId),
  );

  const subjects =
    actor.role === "teacher"
      ? state.subjects.filter((item) => teacherSubjectIds.has(item.id))
      : state.subjects;

  const assignments = actor.role === "teacher" ? assigned : state.assignments.filter((item) => inBranch(item.branchId));

  const attendanceSessions = state.attendanceSessions.filter(
    (item) => classIds.has(item.classId) && (actor.role !== "teacher" || teacherClassIds.has(item.classId)),
  );
  const attendanceSessionIds = new Set(attendanceSessions.map((item) => item.id));
  const attendanceRecords = state.attendanceRecords.filter((item) => attendanceSessionIds.has(item.sessionId));

  const assessments = state.assessments.filter((item) => {
    if (!classIds.has(item.classId)) return false;
    if (actor.role === "cashier") return false;
    if (actor.role === "teacher") return item.teacherUserId === actor.userId;
    return true;
  });
  const assessmentIds = new Set(assessments.map((item) => item.id));

  const marks = state.marks.filter((mark) => {
    if (!assessmentIds.has(mark.assessmentId)) return false;
    if (actor.role === "teacher") return mark.teacherUserId === actor.userId;
    if (actor.role === "cashier") return false;
    return true;
  });

  const guardians =
    actor.role === "teacher"
      ? state.guardians.filter((item) => item.studentIds.some((id) => studentIds.has(id)))
      : state.guardians;

  const paymentVisible = (payment: { studentId: string; recordedByUserId: string }) => {
    if (!studentIds.has(payment.studentId)) return false;
    if (actor.role === "cashier") return payment.recordedByUserId === actor.userId;
    return ["bursar", "owner", "headteacher"].includes(actor.role);
  };
  const payments = state.payments.filter(paymentVisible);
  const paymentIds = new Set(payments.map((item) => item.id));

  const charges = ["bursar", "owner", "cashier", "headteacher", "secretary"].includes(actor.role)
    ? state.charges.filter((item) => studentIds.has(item.studentId))
    : [];
  const feeStructures = ["bursar", "owner", "cashier", "headteacher"].includes(actor.role)
    ? state.feeStructures
    : [];

  const periods = state.periods.filter((item) => inBranch(item.branchId));
  const rooms = state.rooms.filter((item) => inBranch(item.branchId));
  const timetableVersions = state.timetableVersions.filter((item) => inBranch(item.branchId));
  const timetableVersionIds = new Set(timetableVersions.map((item) => item.id));
  const timetableLessons = state.timetableLessons.filter((item) => timetableVersionIds.has(item.versionId));

  const teacherAvailability =
    actor.role === "teacher"
      ? state.teacherAvailability.filter((item) => item.userId === actor.userId)
      : state.teacherAvailability;

  const staffProfiles = state.staffProfiles.filter((item) => memberIds.has(item.userId));

  // Login metadata (username, last sign-in) is shown only to the people who
  // administer accounts; everyone else gets names and nothing more.
  const canSeeAccountMeta = ["owner", "dos", "headteacher"].includes(actor.role);

  return {
    school: state.school,
    actor,
    // Only identities the role actually interacts with — no school-wide email
    // harvest for roles that never need a staff directory.
    users: state.users
      .filter((user) => memberIds.has(user.id))
      .map((user) => ({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        username: canSeeAccountMeta ? user.username : undefined,
        lastLoginAt: canSeeAccountMeta ? user.lastLoginAt : undefined,
        accountCreatedAt: canSeeAccountMeta ? user.createdAt : undefined,
        mustChangePassword: canSeeAccountMeta ? Boolean(user.mustChangePassword) : undefined,
      })),
    memberships,
    branches,
    staffProfiles,
    educationLevels: state.educationLevels,
    departments: state.departments.filter((item) => inBranch(item.branchId)),
    combinations: state.combinations,
    appearance: state.appearance.filter((item) => item.userId === actor.userId),
    students,
    guardians,
    academicYears: state.academicYears,
    terms: state.terms,
    classes,
    streams,
    subjects,
    assignments,
    enrollments,
    attendanceSessions,
    attendanceRecords,
    gradingScales: state.gradingScales,
    assessments,
    marks,
    resultActions: actor.role === "cashier" ? [] : state.resultActions.filter((item) => assessmentIds.has(item.assessmentId)),
    feeStructures,
    charges,
    payments,
    receipts: payments.length
      ? state.receipts.filter((item) => paymentIds.has(item.paymentId))
      : [],
    expenses: ["bursar", "owner"].includes(actor.role) ? state.expenses : [],
    cashSessions:
      actor.role === "cashier"
        ? state.cashSessions.filter((item) => item.cashierUserId === actor.userId)
        : ["bursar", "owner"].includes(actor.role)
          ? state.cashSessions
          : [],
    periods,
    rooms,
    teacherAvailability,
    timetableVersions,
    timetableLessons,
    // A teacher keeps the library material for their own classes plus their own
    // uploads; nobody outside academic leadership receives the review queue.
    libraryResources: libraryForStaff(state, actor).filter((item) => inBranch(item.branchId)),
    promotionDecisions: ["owner", "dos", "headteacher"].includes(actor.role)
      ? state.promotionDecisions.filter((item) => studentIds.has(item.studentId))
      : [],
    announcements: state.announcements.filter(
      (item) => item.active && (["owner", "dos", "headteacher"].includes(actor.role) || item.audience !== "students"),
    ),
    studentAccount: null as StudentAccountSummary | null,
    auditLogs: ["owner", "headteacher", "dos", "bursar"].includes(actor.role) ? state.auditLogs : [],
    notifications: state.notifications.filter((item) => item.userId === actor.userId),
    conflicts: state.conflicts.filter((item) => !item.resolved),
    backend: storageBackendLabel(),
    powersyncConfigured: Boolean(process.env.NEXT_PUBLIC_POWERSYNC_URL),
  };
}

/** Human-readable storage label for the settings and health screens. */
function storageBackendLabel() {
  const kind = storageBackend();
  if (kind === "cloudflare-d1") return "cloudflare-d1";
  if (kind === "postgres") return "postgres";
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) return "supabase";
  return "development-file-store";
}

/**
 * Student portal snapshot. Derived from the same shape as staff so the client
 * never has to branch on the shape of state, then cut down to the logged-in
 * student: their own record, their own enrolments/marks/attendance, the classes
 * and subjects they are taught, and library material their class may read.
 */
function studentState(state: SchoolState, actor: Actor) {
  const shape = staffState(state, actor);
  const student = state.students.find((item) => item.userId === actor.userId && item.schoolId === actor.schoolId);
  const membership = state.memberships.find(
    (item) => item.userId === actor.userId && item.schoolId === actor.schoolId && item.role === "student",
  );
  const user = state.users.find((item) => item.id === actor.userId);
  const account: StudentAccountSummary | null = user
    ? {
        username: user.username ?? user.email,
        email: user.email,
        status: membership?.suspended ? "suspended" : "active",
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
        mustChangePassword: Boolean(user.mustChangePassword),
      }
    : null;

  if (!student) {
    return {
      ...shape,
      students: [],
      guardians: [],
      enrollments: [],
      classes: [],
      streams: [],
      subjects: [],
      assignments: [],
      attendanceSessions: [],
      attendanceRecords: [],
      assessments: [],
      marks: [],
      users: shape.users.filter((item) => item.id === actor.userId),
      memberships: membership ? [membership] : [],
      libraryResources: [],
      promotionDecisions: [],
      announcements: state.announcements.filter((item) => item.active && item.audience !== "staff"),
      studentAccount: account,
      feeStructures: [],
      charges: [],
      payments: [],
      receipts: [],
      expenses: [],
      cashSessions: [],
      timetableVersions: [],
      timetableLessons: [],
      departments: [],
      auditLogs: [],
      conflicts: [],
      resultActions: [],
    };
  }

  const enrollments = state.enrollments.filter((item) => item.studentId === student.id);
  const current = enrollments.find((item) => item.isCurrent) ?? enrollments.find((item) => item.id === student.currentEnrollmentId);
  const historyClassIds = new Set(enrollments.map((item) => item.classId));
  const classes = state.classes.filter((item) => historyClassIds.has(item.id));
  const streams = state.streams.filter((item) => historyClassIds.has(item.classId));

  // Subjects follow the student's own class placements. A-level combinations
  // add the subsidiary subjects the student registered for.
  const assignments = state.assignments.filter((item) => historyClassIds.has(item.classId));
  const subjectIds = new Set<string>([
    ...assignments.map((item) => item.subjectId),
    ...(current?.combinationId
      ? (state.combinations.find((item) => item.id === current.combinationId)?.subjectIds ?? [])
      : []),
  ]);
  const subjects = state.subjects.filter((item) => subjectIds.has(item.id));

  // Published results only. Both the assessment and its marks must be
  // published: an approved-but-unpublished mark is still staff-only.
  const assessments = state.assessments.filter(
    (item) => historyClassIds.has(item.classId) && item.status === "published",
  );
  const assessmentIds = new Set(assessments.map((item) => item.id));
  const marks = state.marks.filter(
    (item) => item.studentId === student.id && assessmentIds.has(item.assessmentId) && item.status === "published",
  );

  const attendanceRecords = state.attendanceRecords.filter((item) => item.studentId === student.id);
  const attendanceSessionIds = new Set(attendanceRecords.map((item) => item.sessionId));
  const attendanceSessions = state.attendanceSessions.filter((item) => attendanceSessionIds.has(item.id));

  const classIds = new Set(classes.map((item) => item.id));
  const periods = state.periods.filter((item) => !current?.branchId || !item.branchId || item.branchId === current.branchId);
  const rooms = state.rooms.filter((item) => !current?.branchId || !item.branchId || item.branchId === current.branchId);
  const timetableVersions = state.timetableVersions.filter(
    (item) => item.status === "published" && (!current?.branchId || !item.branchId || item.branchId === current.branchId),
  );
  const timetableVersionIds = new Set(timetableVersions.map((item) => item.id));
  const timetableLessons = state.timetableLessons.filter(
    (item) => timetableVersionIds.has(item.versionId) && classIds.has(item.classId),
  );

  const libraryResources = libraryForStudent(state, student);
  const visibleUserIds = new Set<string>([actor.userId]);
  for (const item of assignments) visibleUserIds.add(item.teacherUserId);
  for (const item of libraryResources) visibleUserIds.add(item.uploadedByUserId);

  return {
    ...shape,
    actor,
    branches: current?.branchId ? state.branches.filter((item) => item.id === current.branchId) : [],
    students: [student],
    guardians: state.guardians.filter((item) => item.studentIds.includes(student.id)),
    enrollments,
    classes,
    streams,
    subjects,
    assignments,
    assessments,
    marks,
    attendanceRecords,
    attendanceSessions,
    periods,
    rooms,
    timetableVersions,
    timetableLessons,
    users: shape.users.filter((item) => visibleUserIds.has(item.id)),
    memberships: membership ? [membership] : [],
    staffProfiles: state.staffProfiles.filter((item) => visibleUserIds.has(item.userId)),
    libraryResources,
    // Promotion records are the student's own academic history.
    promotionDecisions: state.promotionDecisions.filter(
      (item) => item.studentId === student.id && item.status === "applied",
    ),
    announcements: state.announcements.filter(
      (item) => item.active && (item.audience === "all" || item.audience === "students"),
    ),
    studentAccount: account,
    feeStructures: [],
    charges: [],
    payments: [],
    receipts: [],
    expenses: [],
    cashSessions: [],
    departments: [],
    auditLogs: [],
    conflicts: [],
    resultActions: [],
  };
}

export function publicState(state: SchoolState, actor: Actor): ClientState {
  if (actor.role === "student") return studentState(state, actor);
  return staffState(state, actor);
}

export type ClientState = ReturnType<typeof staffState>;
