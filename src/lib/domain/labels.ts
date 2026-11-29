import type {
  AttendanceStatus,
  MarkStatus,
  PaymentStatus,
  StudentStatus,
  SyncItemStatus,
} from "@/lib/domain/types";

/**
 * Structural shape of a school state as far as labelling is concerned: the
 * server's full `SchoolState` and the slimmer state that ships to the browser
 * (users without password hashes, no processed-mutation bookkeeping) both
 * satisfy it, so one labeller serves the audit screen and server code alike.
 */
export interface EntityLabelState {
  school: { name: string };
  users: { id: string; fullName?: string; email?: string }[];
  memberships: { id: string; userId: string }[];
  students: { id: string; firstName: string; lastName: string }[];
  staffProfiles: { id: string; userId: string }[];
  enrollments: { id: string; classId: string }[];
  assessments: { id: string; name: string }[];
  feeStructures: { id: string; name: string }[];
  payments: { id: string; reference?: string }[];
  gradingScales: { id: string; name: string }[];
  educationLevels: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  combinations: { id: string; name: string }[];
  assignments: { id: string; classId: string; subjectId: string }[];
  classes: { id: string; name: string }[];
  streams: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
  terms: { id: string; name: string }[];
  academicYears: { id: string; name: string }[];
  periods: { id: string; name: string; startsAt: string; endsAt: string }[];
  rooms: { id: string; name: string }[];
  attendanceSessions: { id: string; classId: string; date: string }[];
  conflicts: { id: string; message: string }[];
  libraryResources: { id: string; title: string }[];
  announcements: { id: string; title: string }[];
}

/**
 * Human-readable labels for values that used to reach the screen raw: queued
 * mutation types (`academic.upsert`), storage statuses (`pending`, `approved`)
 * and audit/conflict entity ids. Everything falls back to a readable
 * transformation rather than printing an internal token.
 */

const MUTATION_LABELS: Record<string, string> = {
  "academic.upsert": "Academic structure change",
  "appearance.save": "Appearance change",
  "assessment.create": "Assessment created",
  "announcement.create": "Announcement posted",
  "announcement.remove": "Announcement removed",
  "attendance.save": "Attendance saved",
  "library.create": "Library resource uploaded",
  "library.remove": "Library resource removed",
  "library.status": "Library review decision",
  "library.update": "Library resource updated",
  "progression.apply": "End-of-year promotion applied",
  "student.account.create": "Student portal account created",
  "student.account.reactivate": "Student account reactivated",
  "student.account.reset": "Student password reset",
  "student.account.suspend": "Student account suspended",
  "year.status": "Academic year status changed",
  "cash.close": "Cash session closed",
  "cash.open": "Cash session opened",
  "conflict.resolve": "Conflict resolved",
  "expense.record": "Expense recorded",
  "fees.assess": "Fees assessed",
  "fees.charge": "Fee charged to a student",
  "fees.structure": "Fee structure saved",
  "grading.save": "Grading scale saved",
  "marks.saveDraft": "Marks saved",
  "marks.transition": "Results moved to the next stage",
  "numbering.save": "Numbering rules saved",
  "payment.record": "Payment recorded",
  "payment.reverse": "Payment reversed",
  "payment.verify": "Payment verified",
  "photo.remove": "Photograph removed",
  "photo.set": "Photograph uploaded",
  "registration.change": "Registration number changed",
  "school.update": "School settings saved",
  "staff.assignBranches": "Staff campuses updated",
  "staff.deactivate": "Staff account deactivated",
  "staff.invite": "Staff account invited",
  "staff.numbersBackfill": "Staff numbers backfilled",
  "staff.profile": "Staff profile updated",
  "staff.reactivate": "Staff account reactivated",
  "staff.remove": "Staff account removed",
  "staff.suspend": "Staff account suspended",
  "staff.transferBranch": "Staff member transferred",
  "student.create": "Student registered",
  "student.place": "Student placed in class",
  "timetable.availability": "Teacher availability saved",
  "timetable.config": "Timetable settings saved",
  "timetable.lessons.save": "Timetable lessons saved",
  "timetable.period.remove": "Timetable period removed",
  "timetable.period.upsert": "Timetable period saved",
  "timetable.room.remove": "Timetable room removed",
  "timetable.room.upsert": "Timetable room saved",
  "timetable.version.create": "New timetable draft created",
  "timetable.version.publish": "Timetable published",
};

/** `academic.upsert` → "Academic.upsert"-style readable fallback for a type the
 * map does not know (a newer mutation must never print as an empty label). */
function humanizeToken(token: string): string {
  const words = token.replace(/[._]/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function mutationLabel(type: string): string {
  return MUTATION_LABELS[type] ?? humanizeToken(type);
}

const SYNC_LABELS: Record<SyncItemStatus, string> = {
  pending: "Waiting",
  syncing: "Uploading",
  synced: "Synced",
  failed: "Failed",
  conflict: "Needs review",
};

export function syncStatusLabel(status: SyncItemStatus): string {
  return SYNC_LABELS[status] ?? humanizeToken(String(status));
}

const MARK_LABELS: Record<MarkStatus, string> = {
  draft: "a draft",
  submitted: "awaiting review",
  returned: "returned for changes",
  approved: "approved",
  published: "published",
};

/** Used in sentences: "results are published" reads correctly with the
 * lowercase form. */
export function markStatusPhrase(status: MarkStatus): string {
  return MARK_LABELS[status] ?? String(status);
}

/** Standalone badge/column form, capitalised. */
export function markStatusLabel(status: MarkStatus): string {
  const phrase = markStatusPhrase(status);
  if (status === "returned") return "Returned for changes";
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

const ASSESSMENT_TYPE_LABELS: Record<string, string> = {
  exam: "Exam",
  test: "Test",
  coursework: "Coursework",
};

export function assessmentTypeLabel(type: string): string {
  return ASSESSMENT_TYPE_LABELS[type] ?? humanizeToken(type);
}

const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  absent: "Absent",
  late: "Late",
  excused: "Excused",
};

export function attendanceStatusLabel(status: AttendanceStatus): string {
  return ATTENDANCE_LABELS[status] ?? humanizeToken(String(status));
}

const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  active: "Active",
  inactive: "Inactive",
  graduated: "Graduated",
  transferred: "Transferred",
};

export function studentStatusLabel(status: StudentStatus): string {
  return STUDENT_STATUS_LABELS[status] ?? humanizeToken(String(status));
}

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending_sync: "Pending upload",
  awaiting_verification: "Awaiting verification",
  verified: "Verified",
  rejected: "Rejected",
  reversed: "Reversed",
};

export function paymentStatusLabel(status: PaymentStatus): string {
  return PAYMENT_STATUS_LABELS[status] ?? humanizeToken(String(status));
}

function userIdentity(state: EntityLabelState, userId: string): string | undefined {
  const user = state.users.find((item) => item.id === userId);
  return user?.fullName || user?.email;
}

/** The record an audit/conflict entry refers to, described the way a person
 * would: a student's name, a class's name, an assessment's title. Falls back to
 * a readable entity type, never to a bare id. */
export function entityLabel(state: EntityLabelState, entityType: string, entityId: string): string {
  const find = <T extends { id: string }>(list: T[]): T | undefined => list.find((item) => item.id === entityId);
  switch (entityType) {
    case "school":
      return state.school.name;
    case "student": {
      const student = find(state.students);
      return student ? `${student.firstName} ${student.lastName}` : "Student record";
    }
    case "membership": {
      const membership = find(state.memberships);
      return membership ? (userIdentity(state, membership.userId) ?? "Staff account") : "Staff account";
    }
    case "staff_profile": {
      const profile = find(state.staffProfiles);
      return (profile && userIdentity(state, profile.userId)) || "Staff record";
    }
    case "enrollment": {
      const enrollment = find(state.enrollments);
      const schoolClass = enrollment && state.classes.find((item) => item.id === enrollment.classId);
      return schoolClass ? `Enrolment in ${schoolClass.name}` : "Class placement";
    }
    case "assessment": {
      const assessment = find(state.assessments);
      return assessment ? `${assessment.name}` : "Assessment";
    }
    case "fee_structure": {
      const structure = find(state.feeStructures);
      return structure ? structure.name : "Fee structure";
    }
    case "payment": {
      const payment = find(state.payments);
      return payment ? `Payment ${payment.reference ?? payment.id}` : "Payment";
    }
    case "grading_scale":
      return state.gradingScales[0]?.name ?? "Grading scale";
    case "education_level":
      return find(state.educationLevels)?.name ?? "Education level";
    case "department":
      return find(state.departments)?.name ?? "Department";
    case "combination":
      return find(state.combinations)?.name ?? "Subject combination";
    case "assignment": {
      const assignment = find(state.assignments);
      const schoolClass = assignment && state.classes.find((item) => item.id === assignment.classId);
      const subject = assignment && state.subjects.find((item) => item.id === assignment.subjectId);
      return schoolClass && subject ? `${subject.name} · ${schoolClass.name}` : "Teaching assignment";
    }
    case "period": {
      const period = find(state.periods);
      return period ? `${period.name} (${period.startsAt}–${period.endsAt})` : "Timetable period";
    }
    case "room":
      return find(state.rooms)?.name ?? "Timetable room";
    case "attendance_session": {
      const session = find(state.attendanceSessions);
      const schoolClass = session && state.classes.find((item) => item.id === session.classId);
      return schoolClass ? `Attendance · ${schoolClass.name} · ${session?.date}` : "Attendance session";
    }
    case "conflict":
      return find(state.conflicts)?.message ?? "Sync conflict";
    case "academic":
    case "academic_year":
    case "term":
    case "class":
    case "stream":
    case "subject":
      return (
        find(state.academicYears)?.name ??
        find(state.terms)?.name ??
        find(state.classes)?.name ??
        find(state.streams)?.name ??
        find(state.subjects)?.name ??
        find(state.educationLevels)?.name ??
        "Academic structure"
      );
    case "library_resource":
      return find(state.libraryResources)?.title ?? "Library resource";
    case "announcement":
      return find(state.announcements)?.title ?? "Announcement";
    case "promotion": {
      const student = find(state.students);
      return student ? `Promotion · ${student.firstName} ${student.lastName}` : "Promotion decision";
    }
    case "cash_session":
      return "Cash session";
    case "timetable_version":
      return "Timetable version";
    default:
      return humanizeToken(entityType);
  }
}
