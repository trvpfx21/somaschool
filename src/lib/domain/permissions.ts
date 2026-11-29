import type { Actor, Assessment, Mark, Role } from "./types";

export const ROLE_LABELS: Record<Role, string> = {
  owner: "School owner",
  headteacher: "Headteacher",
  dos: "Director of Studies",
  teacher: "Teacher",
  bursar: "Bursar",
  cashier: "Cashier",
  secretary: "Secretary",
  student: "Student",
  guardian: "Guardian",
};

const navByRole: Record<Role, string[]> = {
  owner: [
    "dashboard",
    "reasoning",
    "branches",
    "students",
    "accounts",
    "academic",
    "academic-years",
    "progression",
    "departments",
    "timetable",
    "attendance",
    "exams",
    "library",
    "fees",
    "staff",
    "reports",
    "audit",
    "settings",
    "appearance",
  ],
  headteacher: [
    "dashboard",
    "reasoning",
    "students",
    "accounts",
    "academic",
    "academic-years",
    "timetable",
    "attendance",
    "exams",
    "library",
    "reports",
    "appearance",
  ],
  dos: [
    "dashboard",
    "reasoning",
    "staff",
    "students",
    "accounts",
    "academic",
    "academic-years",
    "progression",
    "departments",
    "timetable",
    "attendance",
    "exams",
    "library",
    "reports",
    "appearance",
  ],
  teacher: ["dashboard", "timetable", "attendance", "exams", "library", "appearance"],
  bursar: ["dashboard", "fees", "branches", "reports", "appearance"],
  cashier: ["dashboard", "fees", "appearance"],
  secretary: ["dashboard", "students", "academic", "appearance"],
  // The student portal is its own small set of screens: no staff records, no
  // finance, no school configuration.
  student: ["portal", "results", "library", "account"],
  guardian: ["dashboard"],
};

export function navigationFor(role: Role): string[] {
  return navByRole[role] ?? ["dashboard"];
}

export function canManageSchool(role: Role): boolean {
  return role === "owner";
}

export function canManageStaff(role: Role): boolean {
  return role === "owner";
}

/** Registering/editing/suspending *teachers*. Deliberately narrower than
 * `canManageStaff`: a Director of Studies may run the teaching workforce but
 * never create or re-role owner, bursar or cashier accounts. */
export function canManageTeachers(role: Role): boolean {
  return role === "owner" || role === "dos";
}

/** Roles a Director of Studies is allowed to provision. */
export const DOS_PROVISIONABLE_ROLES: Role[] = ["teacher"];

export function canManageBranches(role: Role): boolean {
  return role === "owner";
}

export function canManageDepartments(role: Role): boolean {
  return role === "owner" || role === "dos";
}

export function canManageTimetable(role: Role): boolean {
  return role === "owner" || role === "dos" || role === "headteacher";
}

export function canManageRegistrationNumbers(role: Role): boolean {
  return role === "owner";
}

export function canManagePhotos(role: Role): boolean {
  return ["owner", "dos", "secretary", "headteacher"].includes(role);
}

export function canRegisterStudents(role: Role): boolean {
  return role === "owner" || role === "secretary";
}

/** Issuing, suspending and resetting student portal logins. */
export function canManageStudentAccounts(role: Role): boolean {
  return role === "owner" || role === "dos" || role === "headteacher";
}

/** Uploading learning resources: teachers for their own classes, academic
 * leadership for anything. */
export function canUploadLibraryResources(role: Role): boolean {
  return ["teacher", "dos", "owner", "headteacher"].includes(role);
}

/** Approving, publishing and removing other people's library material. */
export function canManageLibrary(role: Role): boolean {
  return role === "owner" || role === "dos" || role === "headteacher";
}

export function canManageAcademicYears(role: Role): boolean {
  return role === "owner" || role === "dos";
}

/** End-of-year promotion and class progression. */
export function canManageProgression(role: Role): boolean {
  return role === "owner" || role === "dos";
}

export function isStudent(role: Role): boolean {
  return role === "student";
}

export function canReadOwnResults(role: Role): boolean {
  return role === "student";
}

export function canConfigureAcademic(role: Role): boolean {
  return role === "owner" || role === "dos";
}

/** Education levels, combinations and curriculum shape. */
export function canManageCurriculum(role: Role): boolean {
  return role === "owner" || role === "dos";
}

export function canViewSchoolAcademic(role: Role): boolean {
  return ["owner", "headteacher", "dos"].includes(role);
}

export function canApproveMarks(role: Role): boolean {
  return role === "dos" || role === "owner";
}

export function canPublishMarks(role: Role): boolean {
  return role === "dos" || role === "owner";
}

export function canConfigureFees(role: Role): boolean {
  return role === "bursar" || role === "owner";
}

export function canVerifyPayments(role: Role): boolean {
  return role === "bursar" || role === "owner";
}

export function canCollectPayments(role: Role): boolean {
  return role === "cashier" || role === "bursar" || role === "owner";
}

export function canViewFinanceSummaries(role: Role): boolean {
  return ["owner", "headteacher", "bursar"].includes(role);
}

export function teacherOwnsAssessment(actor: Actor, assessment: Assessment): boolean {
  if (actor.role !== "teacher") return true;
  return assessment.teacherUserId === actor.userId;
}

export function teacherOwnsMark(actor: Actor, mark: Mark): boolean {
  if (actor.role !== "teacher") return true;
  return mark.teacherUserId === actor.userId;
}

export function assertSameSchool(actor: Actor, schoolId: string): string | null {
  if (actor.schoolId !== schoolId) {
    return "This record belongs to another school.";
  }
  return null;
}
