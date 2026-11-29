import type { ClientState } from "@/lib/server/public-state";

/**
 * Branch view (client side)
 * -------------------------
 * The server already refuses to send records from a branch the actor is not
 * authorized for. This is the *presentation* half: once a user with access to
 * several branches picks one, every page in the app sees only that branch —
 * dashboards, reports, tables and exports alike — without each screen having
 * to re-implement filtering. Choosing "All branches" shows the school-wide
 * view exactly as before.
 *
 * The same rule as server access control is used: a record with no branch is a
 * school-level record and belongs to the view.
 */
export function filterStateToBranch<T extends ClientState>(state: T, branchId: string | null): T {
  if (!branchId || !state.branches.length) return state;

  const has = (value?: string) => !value || value === branchId;

  const memberships = state.memberships.filter(
    (item) => item.userId === state.actor.userId || !item.branchIds?.length || item.branchIds.includes(branchId),
  );
  const memberIds = new Set(memberships.map((item) => item.userId));
  memberIds.add(state.actor.userId);

  const classes = state.classes.filter((item) => has(item.branchId));
  const classIds = new Set(classes.map((item) => item.id));
  const streams = state.streams.filter((item) => classIds.has(item.classId));

  const students = state.students.filter((item) => has(item.branchId));
  const studentIds = new Set(students.map((item) => item.id));

  const enrollments = state.enrollments.filter(
    (item) => classIds.has(item.classId) && studentIds.has(item.studentId),
  );
  const assignments = state.assignments.filter((item) => has(item.branchId) || classIds.has(item.classId));
  const teacherClassIds = new Set(
    assignments.filter((item) => item.teacherUserId === state.actor.userId).map((item) => item.classId),
  );

  const attendanceSessions = state.attendanceSessions.filter(
    (item) => classIds.has(item.classId) && (state.actor.role !== "teacher" || teacherClassIds.has(item.classId)),
  );
  const sessionIds = new Set(attendanceSessions.map((item) => item.id));
  const attendanceRecords = state.attendanceRecords.filter((item) => sessionIds.has(item.sessionId));

  const assessments = state.assessments.filter((item) => classIds.has(item.classId));
  const assessmentIds = new Set(assessments.map((item) => item.id));
  const marks = state.marks.filter(
    (item) => assessmentIds.has(item.assessmentId) && (!item.studentId || studentIds.has(item.studentId)),
  );

  const payments = state.payments.filter((item) => studentIds.has(item.studentId));
  const paymentIds = new Set(payments.map((item) => item.id));
  const charges = state.charges.filter((item) => studentIds.has(item.studentId));
  const feeStructures = state.feeStructures.filter((item) => !item.classId || classIds.has(item.classId));

  const departments = state.departments.filter((item) => has(item.branchId));
  const periods = state.periods.filter((item) => has(item.branchId));
  const rooms = state.rooms.filter((item) => has(item.branchId));
  const timetableVersions = state.timetableVersions.filter((item) => has(item.branchId));
  const versionIds = new Set(timetableVersions.map((item) => item.id));
  const timetableLessons = state.timetableLessons.filter((item) => versionIds.has(item.versionId));

  return {
    ...state,
    memberships,
    users: state.users.filter((item) => memberIds.has(item.id)),
    classes,
    streams,
    students,
    guardians: state.guardians.filter((item) => item.studentIds.some((id) => studentIds.has(id))),
    enrollments,
    assignments,
    attendanceSessions,
    attendanceRecords,
    assessments,
    marks,
    resultActions: state.resultActions.filter((item) => assessmentIds.has(item.assessmentId)),
    payments,
    receipts: state.receipts.filter((item) => paymentIds.has(item.paymentId)),
    charges,
    feeStructures,
    staffProfiles: state.staffProfiles.filter((item) => memberIds.has(item.userId)),
    departments,
    periods,
    rooms,
    timetableVersions,
    timetableLessons,
    libraryResources: state.libraryResources.filter((item) => has(item.branchId)),
    promotionDecisions: state.promotionDecisions.filter((item) => studentIds.has(item.studentId)),
  };
}

/** Every branch the current actor may switch to (server-filtered already). */
export function switchableBranches(state: ClientState) {
  return state.branches;
}
