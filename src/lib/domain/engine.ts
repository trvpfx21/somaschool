import { isDuplicatePayment } from "./finance";
import { assertBranchAccess, branchById, branchOfClass, canAccessBranch, resolveBranchId, shortcodeForBranch } from "./branch";
import { createId, kampalaDate, nowIso } from "./ids";
import {
  counterAfter,
  formatRegistrationNumber,
  isDuplicateNumber,
  nextSequenceFor,
  numberingFor,
  ruleFor,
  validateNumberingRule,
} from "./numbering";
import { canTransitionMarks, publishedRequiresReason } from "./marks";
import {
  canApproveMarks,
  canCollectPayments,
  canConfigureAcademic,
  canConfigureFees,
  canManageAcademicYears,
  canManageBranches,
  canManageCurriculum,
  canManageDepartments,
  canManageLibrary,
  canManagePhotos,
  canManageProgression,
  canManageRegistrationNumbers,
  canManageStaff,
  canManageStudentAccounts,
  canManageTeachers,
  canManageTimetable,
  canPublishMarks,
  canRegisterStudents,
  canUploadLibraryResources,
  canVerifyPayments,
  DOS_PROVISIONABLE_ROLES,
  teacherOwnsAssessment,
} from "./permissions";
import { libraryCategoryOf, libraryConfigOf, libraryUploadScopeError } from "./library";
import { validateProgression } from "./progression";
import { validateTimetable } from "./timetable";
import type {
  AcademicYearStatus,
  Actor,
  Announcement,
  Assessment,
  AttendanceRecord,
  AttendanceSession,
  AuditLog,
  ConflictItem,
  LibraryResource,
  Mark,
  MutationRecord,
  MutationResult,
  Payment,
  Period,
  StudentCharge,
  PhotoAsset,
  ProgressionKind,
  PromotionDecision,
  Room,
  SchoolState,
  StaffProfile,
  Student,
  TeachingAssignment,
  TimetableLesson,
  TimetableVersion,
  UserAccount,
  Weekday,
} from "./types";
import { WEEKDAYS } from "./types";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function audit(
  state: SchoolState,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string,
  before?: unknown,
  after?: unknown,
  reason?: string,
): void {
  const entry: AuditLog = {
    id: createId("aud"),
    schoolId: actor.schoolId,
    actorUserId: actor.userId,
    action,
    entityType,
    entityId,
    before,
    after,
    reason,
    createdAt: nowIso(),
  };
  state.auditLogs = [...state.auditLogs, entry];
}

function deny(message: string, code = "forbidden"): MutationResult {
  return { ok: false, code, message };
}

function notify(state: SchoolState, userId: string, title: string, body: string) {
  state.notifications = [
    ...state.notifications,
    {
      id: createId("ntf"),
      schoolId: state.school.id,
      userId,
      title,
      body,
      read: false,
      createdAt: nowIso(),
    },
  ];
}

/**
 * Generate the next human-readable number of `kind` and persist the advanced
 * counter in the same mutation, so two numbers can never share a value while
 * mutations are serialized (they are — see `file-store.ts`).
 */
function issueNumber(state: SchoolState, kind: "student" | "teacher", branchId?: string): string {
  const numbering = numberingFor(state);
  const rule = numbering[kind];
  const value = formatRegistrationNumberWith(state, kind, branchId);
  numbering[kind] = { ...rule, next: counterAfter(rule, value) };
  state.school.numbering = numbering;
  return value;
}

function formatRegistrationNumberWith(
  state: SchoolState,
  kind: "student" | "teacher",
  branchId?: string,
): string {
  // Imported lazily through numberingFor to keep one definition of the format.
  const rule = ruleFor(state, kind);
  const year = new Date().getFullYear();
  const existing =
    kind === "student"
      ? state.students.map((item) => item.admissionNumber)
      : state.staffProfiles.map((item) => item.employeeNumber).filter(Boolean) as string[];
  let sequence = Math.max(rule.next, nextSequenceFor(rule, existing) + 1);
  let value = formatRegistrationNumber(rule, { shortcode: shortcodeForBranch(state, branchId), year, sequence });
  while (isDuplicateNumber(state, kind, value)) {
    sequence += 1;
    value = formatRegistrationNumber(rule, { shortcode: shortcodeForBranch(state, branchId), year, sequence });
  }
  return value;
}

function ensureStaffProfile(state: SchoolState, actor: Actor, userId: string, branchId?: string) {
  const existing = state.staffProfiles.find(
    (item) => item.schoolId === actor.schoolId && item.userId === userId,
  );
  if (existing) return existing;
  const profile: StaffProfile = {
    id: createId("spf"),
    schoolId: actor.schoolId,
    userId,
    employeeNumber: issueNumber(state, "teacher", branchId),
    createdAt: nowIso(),
  };
  state.staffProfiles = [...state.staffProfiles, profile];
  return profile;
}

function readPhoto(p: Record<string, unknown>): PhotoAsset | null {
  const photo = p.photo as PhotoAsset | undefined;
  if (!photo || typeof photo.dataUrl !== "string" || !photo.dataUrl) return null;
  const match = /^data:([a-z0-9.+\/-]+);base64,(.+)$/i.exec(photo.dataUrl);
  if (!match) return null;
  const contentType = match[1].toLowerCase();
  if (!ALLOWED_PHOTO_TYPES.includes(contentType)) return null;
  // base64 inflates by ~4/3, so the encoded length is a fair size proxy.
  if (match[2].length > MAX_PHOTO_BASE64_CHARS) return null;
  return {
    dataUrl: photo.dataUrl,
    contentType,
    byteSize: Math.floor((match[2].length * 3) / 4),
    uploadedAt: nowIso(),
    uploadedByUserId: photo.uploadedByUserId ? String(photo.uploadedByUserId) : "",
  };
}

const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_PHOTO_BASE64_CHARS = Math.floor((3 * 2 * 1024 * 1024) / 4);

/** School badge/logo: same media rules as photos, stored as a data URL. Empty
 * string means "remove the logo"; anything else must be a real image of a
 * reasonable size so the store cannot be flooded with megabytes per update. */
function logoValidationError(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return "The logo must be an image file.";
  const match = /^data:([a-z0-9.+\/-]+);base64,(.+)$/i.exec(value);
  if (!match) return "The logo must be an image file.";
  if (!ALLOWED_PHOTO_TYPES.includes(match[1].toLowerCase())) {
    return "The logo must be a JPEG, PNG, WebP or GIF image.";
  }
  if (match[2].length > MAX_PHOTO_BASE64_CHARS) return "The logo must be 2 MB or smaller.";
  return null;
}

export function emptySchoolState(partial: Partial<SchoolState> & { school: SchoolState["school"] }): SchoolState {
  return {
    users: [],
    memberships: [],
    branches: [],
    staffProfiles: [],
    educationLevels: [],
    departments: [],
    combinations: [],
    appearance: [],
    students: [],
    guardians: [],
    academicYears: [],
    terms: [],
    classes: [],
    streams: [],
    subjects: [],
    assignments: [],
    enrollments: [],
    attendanceSessions: [],
    attendanceRecords: [],
    gradingScales: [],
    assessments: [],
    marks: [],
    resultActions: [],
    feeStructures: [],
    charges: [],
    payments: [],
    receipts: [],
    expenses: [],
    cashSessions: [],
    periods: [],
    rooms: [],
    teacherAvailability: [],
    timetableVersions: [],
    timetableLessons: [],
    libraryResources: [],
    promotionDecisions: [],
    announcements: [],
    auditLogs: [],
    notifications: [],
    conflicts: [],
    processedMutationIds: [],
    ...partial,
  };
}

export function applyMutation(
  current: SchoolState,
  actor: Actor,
  mutation: MutationRecord,
): MutationResult {
  if (actor.schoolId !== current.school.id) {
    return deny("School isolation prevented this request.", "school_mismatch");
  }
  // Idempotency only applies to mutations that actually carry an id: a batch
  // of id-less mutations would otherwise share the undefined key and every item
  // after the first would be silently swallowed as "already processed".
  if (typeof mutation.id === "string" && mutation.id && current.processedMutationIds.includes(mutation.id)) {
    return { ok: true, state: current, warning: "Already processed" };
  }

  const state = clone(current);
  const p = mutation.payload;
  const type = mutation.type;
  /** Branch the caller asked to act in; every branch-scoped mutation below
   * validates it against the actor's authorized branches. */
  const branchId = p.branchId ? String(p.branchId) : undefined;

  const finish = (): MutationResult => {
    state.processedMutationIds = [...state.processedMutationIds, mutation.id];
    state.school.version += 1;
    return { ok: true, state };
  };

  if (type === "school.update") {
    if (actor.role !== "owner") return deny("Only the school owner can change school settings.");
    // Whitelist: ids, version and authorization fields are never client-settable.
    const allowed = [
      "name",
      "shortName",
      "logoDataUrl",
      "phone",
      "email",
      "address",
      "district",
      "timezone",
      "currency",
      "brandColor",
      "academicYearId",
      "termId",
      "timetableConfig",
    ];
    const patch: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in p) patch[key] = p[key];
    }
    if ("logoDataUrl" in patch) {
      const error = logoValidationError(patch.logoDataUrl);
      if (error) return deny(error, "invalid");
      patch.logoDataUrl = patch.logoDataUrl ? String(patch.logoDataUrl) : "";
    }
    if ("brandColor" in patch && patch.brandColor && !/^#[0-9a-f]{6}$/i.test(String(patch.brandColor))) {
      return deny("The brand colour must be a hex colour like #0f766e.", "invalid");
    }
    const before = { ...state.school };
    Object.assign(state.school, patch);
    audit(state, actor, "school.update", "school", state.school.id, before, state.school);
    return finish();
  }

  if (type === "staff.invite") {
    if (!canManageStaff(actor.role) && !canManageTeachers(actor.role)) {
      return deny("Only the owner can manage staff accounts.");
    }
    const email = String(p.email ?? "").toLowerCase().trim();
    const role = p.role as Actor["role"];
    if (!email || !role) return deny("Email and role are required.", "invalid");
    // A Director of Studies provisions teaching staff only — never owners,
    // bursars or cashiers.
    if (!canManageStaff(actor.role) && !DOS_PROVISIONABLE_ROLES.includes(role)) {
      return deny("You cannot create accounts with the " + role + " role.");
    }
    if (role === "owner" && !canManageStaff(actor.role)) {
      return deny("Only the school owner can create an owner account.");
    }
    const branchError = assertBranchAccess(actor, p.branchId ? String(p.branchId) : undefined);
    if (branchError) return deny(branchError);
    let user = state.users.find((item) => item.email === email);
    if (!user) {
      // Never create an account that cannot be logged into: a new staff
      // account requires a server-hashed password in the same mutation.
      if (!p.passwordHash) {
        return deny("A temporary password is required to create a staff account.", "invalid");
      }
      user = {
        id: String(p.userId ?? createId("usr")),
        email,
        fullName: String(p.fullName ?? email),
        passwordHash: String(p.passwordHash),
        createdAt: nowIso(),
        mustChangePassword: true,
      };
      state.users = [...state.users, user];
    } else if (p.passwordHash) {
      // Re-provisioning (re-invite after deactivation): the owner has just
      // been shown a fresh temporary password, so the account must actually
      // use it. Rejected invites run on a discarded clone, so a denied
      // duplicate invite never changes anyone's password.
      user.passwordHash = String(p.passwordHash);
      // The owner was shown this password exactly once — the recipient must
      // replace it before using the app.
      user.mustChangePassword = true;
    }
    if (state.memberships.some((item) => item.userId === user.id && item.schoolId === actor.schoolId && item.active)) {
      return deny("This person already has an active membership.", "duplicate");
    }
    const branchId = p.branchId ? String(p.branchId) : undefined;
    if (branchId && !branchById(state, branchId)) return deny("Branch not found.", "invalid");
    state.memberships = [
      ...state.memberships,
      {
        id: createId("mem"),
        schoolId: actor.schoolId,
        userId: user.id,
        role,
        active: true,
        createdAt: nowIso(),
        ...(branchId ? { branchIds: [branchId] } : {}),
      },
    ];
    if (role === "teacher") {
      ensureStaffProfile(state, actor, user.id, branchId);
    }
    audit(state, actor, "staff.invite", "membership", user.id, null, { email, role, branchId });
    notify(state, user.id, "School access granted", `You were assigned the ${role} role.`);
    return finish();
  }

  if (type === "student.create") {
    if (!canRegisterStudents(actor.role)) return deny("You cannot register students.");
    const branchError0 = assertBranchAccess(actor, p.branchId ? String(p.branchId) : undefined);
    if (branchError0) return deny(branchError0);
    const branchId = p.branchId ? String(p.branchId) : resolveBranchId(actor);
    const admissionNumber = String(p.admissionNumber ?? "").trim() || issueNumber(state, "student", branchId);
    if (!admissionNumber) return deny("Admission number is required.", "invalid");
    // Codes are compared case-insensitively: schools type them by hand and
    // "sms/26/001" must not create a second student beside "SMS/26/001".
    if (state.students.some((item) => item.admissionNumber.trim().toUpperCase() === admissionNumber.toUpperCase())) {
      return deny("Admission number already exists.", "duplicate");
    }
    const student: Student = {
      id: String(p.id ?? createId("stu")),
      schoolId: actor.schoolId,
      admissionNumber,
      firstName: String(p.firstName ?? ""),
      lastName: String(p.lastName ?? ""),
      gender: p.gender ? String(p.gender) : undefined,
      dateOfBirth: p.dateOfBirth ? String(p.dateOfBirth) : undefined,
      status: "active",
      phone: p.phone ? String(p.phone) : undefined,
      address: p.address ? String(p.address) : undefined,
      branchId,
      createdAt: nowIso(),
      version: 1,
    };
    state.students = [...state.students, student];
    if (p.classId) {
      const enrollment = {
        id: createId("enr"),
        schoolId: actor.schoolId,
        studentId: student.id,
        classId: String(p.classId),
        streamId: p.streamId ? String(p.streamId) : undefined,
        academicYearId: String(p.academicYearId ?? state.school.academicYearId ?? ""),
        termId: p.termId ? String(p.termId) : state.school.termId,
        combinationId: p.combinationId ? String(p.combinationId) : undefined,
        branchId: branchId ?? branchOfClass(state, String(p.classId)),
        startsOn: kampalaDate(),
        isCurrent: true,
      };
      student.currentEnrollmentId = enrollment.id;
      state.enrollments = [...state.enrollments, enrollment];
    }
    if (p.guardianName) {
      state.guardians = [
        ...state.guardians,
        {
          id: createId("grd"),
          schoolId: actor.schoolId,
          fullName: String(p.guardianName),
          relationship: String(p.guardianRelationship ?? "Parent"),
          phone: p.guardianPhone ? String(p.guardianPhone) : undefined,
          studentIds: [student.id],
        },
      ];
    }
    audit(state, actor, "student.create", "student", student.id, null, student);
    return finish();
  }

  if (type === "student.place") {
    if (!canRegisterStudents(actor.role) && actor.role !== "owner") {
      return deny("You cannot change class placement.");
    }
    const student = state.students.find((item) => item.id === p.studentId);
    if (!student || student.schoolId !== actor.schoolId) return deny("Student not found.");
    const previous = state.enrollments.find((item) => item.id === student.currentEnrollmentId);
    const targetClass = state.classes.find((item) => item.id === String(p.classId));
    if (!targetClass) return deny("Class not found.", "invalid");
    if (!canAccessBranch(actor, targetClass.branchId)) {
      return deny("You cannot place a student in a branch you are not authorized for.");
    }
    if (previous) previous.isCurrent = false;
    const enrollment = {
      id: createId("enr"),
      schoolId: actor.schoolId,
      studentId: student.id,
      classId: String(p.classId),
      streamId: p.streamId ? String(p.streamId) : undefined,
      academicYearId: String(p.academicYearId ?? state.school.academicYearId ?? ""),
      termId: p.termId ? String(p.termId) : state.school.termId,
      combinationId: p.combinationId ? String(p.combinationId) : previous?.combinationId,
      branchId: p.branchId ? String(p.branchId) : previous?.branchId ?? targetClass?.branchId,
      // An effective date lets the office record a move that took place on a
      // known day (a transfer on Monday) instead of whenever it was typed in.
      startsOn: p.effectiveDate ? String(p.effectiveDate) : kampalaDate(),
      isCurrent: true,
    };
    student.currentEnrollmentId = enrollment.id;
    student.version += 1;
    state.enrollments = [...state.enrollments, enrollment];
    audit(
      state,
      actor,
      "student.place",
      "enrollment",
      enrollment.id,
      previous,
      enrollment,
      p.reason
        ? String(p.reason)
        : "Class change preserves history",
    );
    if (student.userId) {
      const streamName = p.streamId ? state.streams.find((item) => item.id === String(p.streamId))?.name : undefined;
      notify(
        state,
        student.userId,
        "Class placement updated",
        `${targetClass.name}${streamName ? ` · ${streamName}` : ""}. Previous placements stay in your academic history.`,
      );
    }
    return finish();
  }

  if (type === "academic.upsert") {
    const kind = String(p.kind);
    if (kind === "branch") {
      if (!canManageBranches(actor.role)) {
        return deny("Only the school owner can manage branches.");
      }
    } else if (kind === "department") {
      if (!canManageDepartments(actor.role)) {
        return deny("Only the owner or Director of Studies can manage departments.");
      }
    } else if (kind === "level" || kind === "combination") {
      if (!canManageCurriculum(actor.role)) {
        return deny("Only the owner or Director of Studies can configure the curriculum.");
      }
    } else if (!canConfigureAcademic(actor.role) && actor.role !== "owner") {
      return deny("You cannot configure academic structure.");
    }
    const branchId = p.branchId ? String(p.branchId) : undefined;
    if (branchId && !branchById(state, branchId)) return deny("Branch not found.", "invalid");
    if (branchId && !canAccessBranch(actor, branchId)) return deny("You are not authorized for that branch.");
    if (kind === "year") {
      // Editing dates or a name must not silently reopen a closed or archived
      // year, so its lifecycle fields are carried over from the saved record.
      const previousYear = state.academicYears.find((item) => item.id === p.id);
      state.academicYears = [
        ...state.academicYears.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("year")),
          schoolId: actor.schoolId,
          name: String(p.name),
          startsOn: String(p.startsOn),
          endsOn: String(p.endsOn),
          isCurrent: Boolean(p.isCurrent),
          status: previousYear?.status ?? "open",
          closedAt: previousYear?.closedAt,
          archivedAt: previousYear?.archivedAt,
        },
      ];
      if (p.isCurrent) {
        state.academicYears = state.academicYears.map((item) => ({
          ...item,
          isCurrent: item.id === p.id,
        }));
        state.school.academicYearId = String(p.id);
      }
    }
    if (kind === "term") {
      state.terms = [
        ...state.terms.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("term")),
          schoolId: actor.schoolId,
          academicYearId: String(p.academicYearId),
          name: String(p.name),
          startsOn: String(p.startsOn),
          endsOn: String(p.endsOn),
          isCurrent: Boolean(p.isCurrent),
        },
      ];
      if (p.isCurrent) state.school.termId = String(p.id);
    }
    if (kind === "class") {
      state.classes = [
        ...state.classes.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("cls")),
          schoolId: actor.schoolId,
          name: String(p.name),
          level: Number(p.level ?? 1),
          levelId: p.levelId ? String(p.levelId) : undefined,
          branchId: branchId ?? (p.id ? state.classes.find((item) => item.id === p.id)?.branchId : undefined),
          active: p.active !== false,
        },
      ];
    }
    if (kind === "stream") {
      state.streams = [
        ...state.streams.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("str")),
          schoolId: actor.schoolId,
          classId: String(p.classId),
          name: String(p.name),
          active: p.active !== false,
        },
      ];
    }
    if (kind === "subject") {
      const levelIds = Array.isArray(p.levelIds)
        ? (p.levelIds as unknown[]).map((item) => String(item)).filter(Boolean)
        : undefined;
      const previousSubject = state.subjects.find((item) => item.id === p.id);
      if (p.departmentId && !state.departments.some((item) => item.id === String(p.departmentId))) {
        return deny("Department not found.", "invalid");
      }
      state.subjects = [
        ...state.subjects.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("sub")),
          schoolId: actor.schoolId,
          name: String(p.name),
          code: String(p.code ?? ""),
          departmentId: p.departmentId ? String(p.departmentId) : previousSubject?.departmentId,
          levelIds: levelIds ?? previousSubject?.levelIds,
          isOptional: p.isOptional === undefined ? previousSubject?.isOptional : Boolean(p.isOptional),
          active: p.active !== false,
        },
      ];
    }
    if (kind === "branch") {
      const shortcode = String(p.shortcode ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      const name = String(p.name ?? "").trim();
      if (!name) return deny("Branch name is required.", "invalid");
      if (!shortcode) return deny("A branch shortcode is required (used in registration numbers).", "invalid");
      if (shortcode.length > 8) return deny("Keep the shortcode to 8 characters or fewer.", "invalid");
      if (state.branches.some((item) => item.id !== p.id && item.shortcode.toUpperCase() === shortcode)) {
        return deny("That shortcode is already used by another branch.", "duplicate");
      }
      const existing = state.branches.find((item) => item.id === p.id);
      state.branches = [
        ...state.branches.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("brn")),
          schoolId: actor.schoolId,
          name,
          shortcode,
          address: p.address ? String(p.address) : undefined,
          phone: p.phone ? String(p.phone) : undefined,
          email: p.email ? String(p.email) : undefined,
          isMain: existing?.isMain ?? state.branches.length === 0,
          active: p.active === false ? false : true,
          createdAt: existing?.createdAt ?? nowIso(),
        },
      ];
      // Legacy school-wide records adopt the main branch the first time a
      // branch is created, so nothing is orphaned or silently re-scoped.
      if (state.branches.length === 1) {
        const main = state.branches[0];
        const adopt = <T extends { branchId?: string }>(rows: T[]): T[] =>
          rows.map((row) => (row.branchId ? row : { ...row, branchId: main.id }));
        state.students = adopt(state.students);
        state.classes = adopt(state.classes);
        state.assignments = adopt(state.assignments);
        state.enrollments = adopt(state.enrollments);
        state.departments = adopt(state.departments);
        state.periods = adopt(state.periods);
        state.rooms = adopt(state.rooms);
      }
      audit(state, actor, existing ? "branch.update" : "branch.create", "branch", String(p.id ?? ""), existing, p);
      return finish();
    }
    if (kind === "level") {
      const code = String(p.code ?? "").trim().toUpperCase();
      const name = String(p.name ?? "").trim();
      if (!name || !code) return deny("Level name and code are required.", "invalid");
      if (state.educationLevels.some((item) => item.id !== p.id && item.code.toUpperCase() === code)) {
        return deny("That level code is already used.", "duplicate");
      }
      state.educationLevels = [
        ...state.educationLevels.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("lvl")),
          schoolId: actor.schoolId,
          name,
          code,
          order: Number(p.order ?? state.educationLevels.length + 1),
          active: p.active !== false,
        },
      ].sort((a, b) => a.order - b.order);
      audit(state, actor, "academic.upsert", "education_level", String(p.id ?? code), null, p);
      return finish();
    }
    if (kind === "department") {
      const code = String(p.code ?? "").trim().toUpperCase();
      const name = String(p.name ?? "").trim();
      if (!name || !code) return deny("Department name and code are required.", "invalid");
      if (!/^[A-Z0-9&-]{2,12}$/.test(code)) {
        return deny("Codes may use 2–12 letters, digits, '&' or '-'.", "invalid");
      }
      if (state.departments.some((item) => item.id !== p.id && item.code.toUpperCase() === code)) {
        return deny("That department code is already used.", "duplicate");
      }
      if (p.headUserId && !state.users.some((item) => item.id === String(p.headUserId))) {
        return deny("Department head not found.", "invalid");
      }
      const existing = state.departments.find((item) => item.id === p.id);
      state.departments = [
        ...state.departments.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("dpt")),
          schoolId: actor.schoolId,
          name,
          code,
          headUserId: p.headUserId ? String(p.headUserId) : existing?.headUserId,
          branchId: branchId ?? existing?.branchId,
          levelId: p.levelId ? String(p.levelId) : existing?.levelId,
          active: p.active === false ? false : existing?.active ?? true,
          createdAt: existing?.createdAt ?? nowIso(),
        },
      ];
      audit(state, actor, "academic.upsert", "department", String(p.id ?? code), existing, p);
      return finish();
    }
    if (kind === "combination") {
      const code = String(p.code ?? "").trim().toUpperCase();
      const name = String(p.name ?? "").trim();
      if (!name || !code) return deny("Combination name and code are required.", "invalid");
      if (state.combinations.some((item) => item.id !== p.id && item.code.toUpperCase() === code)) {
        return deny("That combination code is already used.", "duplicate");
      }
      const subjectIds = Array.isArray(p.subjectIds)
        ? (p.subjectIds as unknown[]).map((item) => String(item))
        : [];
      const unknown = subjectIds.filter((id) => !state.subjects.some((item) => item.id === id));
      if (unknown.length) return deny("That combination references an unknown subject.", "invalid");
      const existingCombination = state.combinations.find((item) => item.id === p.id);
      state.combinations = [
        ...state.combinations.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("cmb")),
          schoolId: actor.schoolId,
          name,
          code,
          levelId: p.levelId ? String(p.levelId) : existingCombination?.levelId,
          subjectIds,
          active: p.active === false ? false : existingCombination?.active ?? true,
          createdAt: existingCombination?.createdAt ?? nowIso(),
        },
      ];
      audit(state, actor, "academic.upsert", "combination", String(p.id ?? code), existingCombination, p);
      return finish();
    }
    if (kind === "assignment") {
      const classId = String(p.classId);
      const subjectId = String(p.subjectId);
      const teacherUserId = String(p.teacherUserId);
      const targetClass = state.classes.find((item) => item.id === classId);
      if (!targetClass) return deny("Class not found.", "invalid");
      if (!state.subjects.some((item) => item.id === subjectId)) return deny("Subject not found.", "invalid");
      if (!state.users.some((item) => item.id === teacherUserId)) return deny("Teacher not found.", "invalid");
      const teacherMembership = state.memberships.find(
        (item) => item.userId === teacherUserId && item.schoolId === actor.schoolId && item.role === "teacher",
      );
      if (!teacherMembership) return deny("That user is not a teacher in this school.", "invalid");
      if (teacherMembership.suspended || !teacherMembership.active) {
        return deny("Restore the teacher's access before assigning new work.", "invalid");
      }
      const assignmentBranch = branchId ?? targetClass.branchId;
      const streamId = p.streamId ? String(p.streamId) : undefined;
      if (streamId && !state.streams.some((item) => item.id === streamId && item.classId === classId)) {
        return deny("That stream does not belong to the selected class.", "invalid");
      }
      const academicYearId = String(p.academicYearId ?? state.school.academicYearId ?? "");
      if (!state.academicYears.some((item) => item.id === academicYearId)) {
        return deny("Academic year not found.", "invalid");
      }
      const termId = p.termId ? String(p.termId) : undefined;
      if (termId && !state.terms.some((item) => item.id === termId)) {
        return deny("Term not found.", "invalid");
      }
      const status = (p.status as TeachingAssignment["status"]) ?? "active";
      // Multiple assignments per teacher are the point — but the *same*
      // teacher teaching the *same* subject to the same class/stream in the
      // same period is a data error, not a feature.
      const duplicate = state.assignments.find(
        (item) =>
          item.id !== p.id &&
          item.teacherUserId === teacherUserId &&
          item.classId === classId &&
          (item.streamId ?? "") === (streamId ?? "") &&
          item.subjectId === subjectId &&
          item.academicYearId === academicYearId &&
          (item.termId ?? "") === (termId ?? "") &&
          (!item.status || item.status === "active"),
      );
      if (duplicate) {
        return deny("That teacher already has this subject for this class and term.", "duplicate");
      }
      const periodsPerWeek = p.periodsPerWeek === undefined ? undefined : Number(p.periodsPerWeek);
      if (periodsPerWeek !== undefined && (!Number.isInteger(periodsPerWeek) || periodsPerWeek < 0 || periodsPerWeek > 40)) {
        return deny("Expected periods must be a whole number between 0 and 40.", "invalid");
      }
      const previous = state.assignments.find((item) => item.id === p.id);
      state.assignments = [
        ...state.assignments.filter((item) => item.id !== p.id),
        {
          id: String(p.id ?? createId("asg")),
          schoolId: actor.schoolId,
          teacherUserId,
          classId,
          streamId,
          subjectId,
          academicYearId,
          termId,
          branchId: assignmentBranch,
          departmentId:
            p.departmentId
              ? String(p.departmentId)
              : previous?.departmentId ?? state.subjects.find((item) => item.id === subjectId)?.departmentId,
          status,
          periodsPerWeek: periodsPerWeek ?? previous?.periodsPerWeek,
          startsOn: p.startsOn ? String(p.startsOn) : previous?.startsOn ?? kampalaDate(),
          endsOn: p.endsOn ? String(p.endsOn) : previous?.endsOn,
          transferredToBranchId: previous?.transferredToBranchId,
        },
      ];
      audit(state, actor, "academic.upsert", "assignment", String(p.id ?? ""), previous, p);
      return finish();
    }
    audit(state, actor, "academic.upsert", "academic", String(p.id ?? kind), null, p);
    return finish();
  }

  if (type === "attendance.save") {
    const classId = String(p.classId);
    const date = String(p.date ?? kampalaDate());
    if (actor.role === "teacher") {
      const allowed = state.assignments.some(
        (item) => item.teacherUserId === actor.userId && item.classId === classId,
      );
      if (!allowed) return deny("You can only record attendance for assigned classes.");
    } else if (!["owner", "headteacher", "dos", "secretary"].includes(actor.role)) {
      return deny("You cannot record attendance.");
    }
    const existing = state.attendanceSessions.find(
      (item) => item.schoolId === actor.schoolId && item.classId === classId && item.date === date && !item.subjectId,
    );
    const session: AttendanceSession = existing ?? {
      id: String(p.sessionId ?? createId("ats")),
      schoolId: actor.schoolId,
      classId,
      streamId: p.streamId ? String(p.streamId) : undefined,
      date,
      takenByUserId: actor.userId,
      createdAt: nowIso(),
    };
    if (!existing) state.attendanceSessions = [...state.attendanceSessions, session];
    const records = (p.records as { studentId: string; status: AttendanceRecord["status"] }[]) ?? [];
    const expectedVersions = (p.expectedVersions as Record<string, number> | undefined) ?? {};
    for (const record of records) {
      const duplicate = state.attendanceRecords.find(
        (item) => item.sessionId === session.id && item.studentId === record.studentId,
      );
      if (duplicate) {
        const expected = expectedVersions[record.studentId] ?? p.expectedVersion;
        if (expected && duplicate.version !== expected) {
          const conflictItem: ConflictItem = {
            id: createId("cnf"),
            schoolId: actor.schoolId,
            entityType: "attendance",
            entityId: duplicate.id,
            mutationId: mutation.id,
            message: "Attendance was changed on another device.",
            resolved: false,
            createdAt: nowIso(),
          };
          return {
            ok: false,
            code: "conflict",
            message: "Attendance conflict needs review.",
            conflict: true,
            conflictItem,
          };
        }
        duplicate.status = record.status;
        duplicate.version += 1;
      } else {
        state.attendanceRecords = [
          ...state.attendanceRecords,
          {
            id: createId("atr"),
            schoolId: actor.schoolId,
            sessionId: session.id,
            studentId: record.studentId,
            status: record.status,
            version: 1,
          },
        ];
      }
    }
    audit(state, actor, "attendance.save", "attendance_session", session.id, null, { date, classId });
    return finish();
  }

  if (type === "assessment.create") {
    if (!["teacher", "dos", "owner"].includes(actor.role)) return deny("You cannot create assessments.");
    const assessment: Assessment = {
      id: String(p.id ?? createId("asm")),
      schoolId: actor.schoolId,
      name: String(p.name),
      type: (p.assessmentType as Assessment["type"]) ?? "exam",
      classId: String(p.classId),
      subjectId: String(p.subjectId),
      academicYearId: String(p.academicYearId ?? state.school.academicYearId ?? ""),
      termId: String(p.termId ?? state.school.termId ?? ""),
      maxMarks: Number(p.maxMarks ?? 100),
      weight: Number(p.weight ?? 1),
      teacherUserId: actor.role === "teacher" ? actor.userId : String(p.teacherUserId ?? actor.userId),
      status: "draft",
      createdAt: nowIso(),
      version: 1,
    };
    if (actor.role === "teacher") {
      const assigned = state.assignments.some(
        (item) =>
          item.teacherUserId === actor.userId &&
          item.classId === assessment.classId &&
          item.subjectId === assessment.subjectId,
      );
      if (!assigned) return deny("You can only create assessments for your assignments.");
    }
    state.assessments = [...state.assessments, assessment];
    const classStudents = state.enrollments.filter((item) => item.classId === assessment.classId && item.isCurrent);
    for (const enrollment of classStudents) {
      state.marks = [
        ...state.marks,
        {
          id: createId("mrk"),
          schoolId: actor.schoolId,
          assessmentId: assessment.id,
          studentId: enrollment.studentId,
          score: null,
          status: "draft",
          teacherUserId: assessment.teacherUserId,
          version: 1,
        },
      ];
    }
    audit(state, actor, "assessment.create", "assessment", assessment.id, null, assessment);
    return finish();
  }

  if (type === "marks.saveDraft") {
    const assessment = state.assessments.find((item) => item.id === p.assessmentId);
    if (!assessment || assessment.schoolId !== actor.schoolId) return deny("Assessment not found.");
    if (actor.role === "teacher" && !teacherOwnsAssessment(actor, assessment)) {
      return deny("You cannot edit another teacher's marks.");
    }
    if (!["draft", "returned"].includes(assessment.status)) {
      return deny("Only draft or returned assessments can be edited.");
    }
    const scores = (p.scores as { studentId: string; score: number | null }[]) ?? [];
    const expectedVersions = (p.expectedVersions as Record<string, number> | undefined) ?? {};
    for (const score of scores) {
      const mark = state.marks.find((item) => item.assessmentId === assessment.id && item.studentId === score.studentId);
      if (!mark) continue;
      const expected = expectedVersions[score.studentId] ?? p.expectedVersion;
      if (expected && mark.version !== expected) {
        const conflictItem: ConflictItem = {
          id: createId("cnf"),
          schoolId: actor.schoolId,
          entityType: "mark",
          entityId: mark.id,
          mutationId: mutation.id,
          message: "Marks were edited on another device.",
          resolved: false,
          createdAt: nowIso(),
        };
        return {
          ok: false,
          code: "conflict",
          message: "Mark edit conflict needs review.",
          conflict: true,
          conflictItem,
        };
      }
      mark.score = score.score;
      mark.version += 1;
    }
    audit(state, actor, "marks.saveDraft", "assessment", assessment.id, null, { count: scores.length });
    return finish();
  }

  if (type === "marks.transition") {
    const assessment = state.assessments.find((item) => item.id === p.assessmentId);
    if (!assessment) return deny("Assessment not found.");
    const toStatus = p.toStatus as Mark["status"];
    if (!canTransitionMarks(assessment.status, toStatus)) {
      return deny(`Cannot move results from ${assessment.status} to ${toStatus}.`, "invalid");
    }
    if (publishedRequiresReason(assessment.status) && !p.reason) {
      return deny("A reason is required to reopen published results.", "invalid");
    }
    if (toStatus === "submitted" && actor.role === "teacher" && !teacherOwnsAssessment(actor, assessment)) {
      return deny("You cannot submit another teacher's marks.");
    }
    if (toStatus === "approved" && !canApproveMarks(actor.role)) {
      return deny("Only the Director of Studies can approve marks.");
    }
    if (toStatus === "published" && !canPublishMarks(actor.role)) {
      return deny("Only the Director of Studies can publish results.");
    }
    if (["approved", "published"].includes(toStatus) && mutation.requiresOnline === false) {
      return deny("Approval and publication require a live server connection.", "online_required");
    }
    if (toStatus === "submitted") {
      const missing = state.marks.filter((item) => item.assessmentId === assessment.id && item.score === null);
      if (missing.length) return deny("Submit is blocked until missing marks are entered.", "invalid");
    }
    const fromStatus = assessment.status;
    assessment.status = toStatus;
    assessment.version += 1;
    state.marks = state.marks.map((mark) =>
      mark.assessmentId === assessment.id ? { ...mark, status: toStatus, version: mark.version + 1 } : mark,
    );
    state.resultActions = [
      ...state.resultActions,
      {
        id: createId("ract"),
        schoolId: actor.schoolId,
        assessmentId: assessment.id,
        fromStatus,
        toStatus,
        actorUserId: actor.userId,
        reason: p.reason ? String(p.reason) : undefined,
        createdAt: nowIso(),
      },
    ];
    if (toStatus === "submitted") {
      const dos = state.memberships.find((item) => item.role === "dos" && item.active);
      if (dos) notify(state, dos.userId, "Marks submitted", `${assessment.name} is ready for review.`);
    }
    if (toStatus === "returned") {
      notify(state, assessment.teacherUserId, "Marks returned", `${assessment.name} needs correction.`);
    }
    audit(state, actor, "marks.transition", "assessment", assessment.id, fromStatus, toStatus, p.reason ? String(p.reason) : undefined);
    return finish();
  }

  if (type === "fees.structure") {
    if (!canConfigureFees(actor.role)) return deny("Only the bursar can configure fee structures.");
    const name = String(p.name ?? "").trim();
    const amount = Number(p.amount ?? 0);
    if (!name) return deny("A fee structure needs a name.", "invalid");
    if (!Number.isFinite(amount) || amount <= 0) return deny("The fee amount must be greater than zero.", "invalid");
    // The same mutation creates and edits: an existing id is replaced in place,
    // so changing a fee by class, year or term never leaves a duplicate behind.
    const id = String(p.id ?? createId("fee"));
    const existing = state.feeStructures.find((item) => item.id === id);
    const structure = {
      id,
      schoolId: actor.schoolId,
      name,
      classId: p.classId ? String(p.classId) : undefined,
      academicYearId: String(p.academicYearId ?? existing?.academicYearId ?? state.school.academicYearId ?? ""),
      termId: String(p.termId ?? existing?.termId ?? state.school.termId ?? ""),
      amount,
      active: p.active === undefined ? (existing?.active ?? true) : p.active !== false,
    };
    state.feeStructures = [...state.feeStructures.filter((item) => item.id !== id), structure];
    audit(state, actor, "fees.structure", "fee_structure", id, existing ?? null, structure);
    return finish();
  }

  if (type === "fees.assess") {
    if (!canConfigureFees(actor.role)) return deny("Only the bursar can post fee assessments.");
    const structure = state.feeStructures.find((item) => item.id === p.feeStructureId);
    if (!structure) return deny("Fee structure not found.");
    if (!structure.active) return deny("That fee structure is inactive.", "invalid");
    // Posting the same structure twice must not bill a student twice.
    const alreadyCharged = new Set(
      state.charges.filter((item) => item.feeStructureId === structure.id).map((item) => item.studentId),
    );
    const targets = state.enrollments.filter((item) => {
      if (!item.isCurrent) return false;
      if (structure.classId && item.classId !== structure.classId) return false;
      if (structure.academicYearId && item.academicYearId !== structure.academicYearId) return false;
      if (alreadyCharged.has(item.studentId)) return false;
      return true;
    });
    if (!targets.length) {
      return { ok: true, state: current, warning: "Every student in that group is already charged." };
    }
    for (const enrollment of targets) {
      state.charges = [
        ...state.charges,
        {
          id: createId("chg"),
          schoolId: actor.schoolId,
          studentId: enrollment.studentId,
          feeStructureId: structure.id,
          amount: structure.amount,
          description: structure.name,
          createdAt: nowIso(),
        },
      ];
    }
    audit(state, actor, "fees.assess", "fee_structure", structure.id, null, { count: targets.length });
    return finish();
  }

  if (type === "fees.charge") {
    if (!canConfigureFees(actor.role)) return deny("Only the bursar can post fee charges.");
    const student = state.students.find((item) => item.id === p.studentId);
    if (!student) return deny("Student not found.", "invalid");
    const amount = Number(p.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) return deny("The amount must be greater than zero.", "invalid");
    const structure = p.feeStructureId ? state.feeStructures.find((item) => item.id === p.feeStructureId) : undefined;
    const charge: StudentCharge = {
      id: String(p.id ?? createId("chg")),
      schoolId: actor.schoolId,
      studentId: student.id,
      feeStructureId: structure?.id,
      amount,
      description: String(p.description ?? "").trim() || structure?.name || "Fee charge",
      createdAt: nowIso(),
    };
    state.charges = [...state.charges, charge];
    audit(state, actor, "fees.charge", "student", student.id, null, charge);
    return finish();
  }

  if (type === "payment.record") {
    if (!canCollectPayments(actor.role)) return deny("You cannot record collections.");
    const payload = {
      idempotencyKey: String(p.idempotencyKey ?? mutation.id),
      mutationId: mutation.id,
      reference: p.reference ? String(p.reference) : undefined,
      schoolId: actor.schoolId,
    };
    if (isDuplicatePayment(state.payments, payload)) {
      return { ok: true, state: current, warning: "Duplicate payment ignored" };
    }
    const payment: Payment = {
      id: String(p.id ?? createId("pay")),
      schoolId: actor.schoolId,
      studentId: String(p.studentId),
      amount: Number(p.amount),
      method: (p.method as Payment["method"]) ?? "cash",
      reference: payload.reference,
      idempotencyKey: payload.idempotencyKey,
      mutationId: mutation.id,
      status: "awaiting_verification",
      recordedByUserId: actor.userId,
      cashSessionId: p.cashSessionId ? String(p.cashSessionId) : undefined,
      evidenceNote: p.evidenceNote ? String(p.evidenceNote) : undefined,
      createdAt: nowIso(),
      version: 1,
    };
    state.payments = [...state.payments, payment];
    state.receipts = [
      ...state.receipts,
      {
        id: createId("rcp"),
        schoolId: actor.schoolId,
        paymentId: payment.id,
        number: `RC-${String(state.receipts.length + 1).padStart(5, "0")}`,
        issuedAt: nowIso(),
      },
    ];
    audit(state, actor, "payment.record", "payment", payment.id, null, payment);
    const bursar = state.memberships.find((item) => item.role === "bursar" && item.active);
    if (bursar) notify(state, bursar.userId, "Payment awaiting verification", "A collection needs review.");
    return finish();
  }

  if (type === "payment.verify") {
    if (!canVerifyPayments(actor.role)) return deny("Only the bursar can verify payments.");
    const payment = state.payments.find((item) => item.id === p.paymentId);
    if (!payment) return deny("Payment not found.");
    if (payment.status === "verified") return { ok: true, state: current, warning: "Already verified" };
    payment.status = p.reject ? "rejected" : "verified";
    payment.verifiedByUserId = actor.userId;
    payment.version += 1;
    audit(state, actor, p.reject ? "payment.reject" : "payment.verify", "payment", payment.id, "awaiting_verification", payment.status, p.reason ? String(p.reason) : undefined);
    return finish();
  }

  if (type === "payment.reverse") {
    if (!canVerifyPayments(actor.role)) return deny("Only the bursar can reverse verified payments.");
    const payment = state.payments.find((item) => item.id === p.paymentId);
    if (!payment) return deny("Payment not found.");
    if (payment.status !== "verified") return deny("Only verified payments can be reversed.");
    if (!p.reason) return deny("A reason is required for reversals.", "invalid");
    payment.status = "reversed";
    payment.version += 1;
    audit(state, actor, "payment.reverse", "payment", payment.id, "verified", "reversed", String(p.reason));
    return finish();
  }

  if (type === "cash.open") {
    if (actor.role !== "cashier" && actor.role !== "owner") return deny("Only a cashier can open a cash session.");
    const open = state.cashSessions.find((item) => item.cashierUserId === actor.userId && !item.closedAt);
    if (open) return deny("You already have an open cash session.");
    state.cashSessions = [
      ...state.cashSessions,
      {
        id: createId("csh"),
        schoolId: actor.schoolId,
        cashierUserId: actor.userId,
        openedAt: nowIso(),
        openingFloat: Number(p.openingFloat ?? 0),
      },
    ];
    return finish();
  }

  if (type === "cash.close") {
    const open = state.cashSessions.find((item) => item.cashierUserId === actor.userId && !item.closedAt);
    if (!open) return deny("No open cash session.");
    open.closedAt = nowIso();
    open.closingAmount = Number(p.closingAmount ?? 0);
    audit(state, actor, "cash.close", "cash_session", open.id, null, open);
    return finish();
  }

  if (type === "expense.record") {
    if (!canConfigureFees(actor.role)) return deny("Only the bursar can record expenses.");
    state.expenses = [
      ...state.expenses,
      {
        id: createId("exp"),
        schoolId: actor.schoolId,
        amount: Number(p.amount),
        category: String(p.category ?? "general"),
        description: String(p.description ?? ""),
        recordedByUserId: actor.userId,
        createdAt: nowIso(),
      },
    ];
    return finish();
  }

  if (type === "appearance.save") {
    const existing = state.appearance.find((item) => item.userId === actor.userId);
    const prefs = {
      userId: actor.userId,
      schoolId: actor.schoolId,
      colorMode: (p.colorMode as "light" | "dark" | "system") ?? "system",
      palette: (p.palette as AppearancePrefsPalette) ?? "teal",
      accent: String(p.accent ?? "#0f766e"),
    };
    if (existing) Object.assign(existing, prefs);
    else state.appearance = [...state.appearance, prefs];
    return finish();
  }

  if (type === "grading.save") {
    if (!canConfigureAcademic(actor.role) && actor.role !== "owner") {
      return deny("You cannot change the grading scale.");
    }
    const bandsInput = (p.bands as BandDraft[]) ?? [];
    if (!bandsInput.length) return deny("At least one grading band is required.", "invalid");
    const bands = bandsInput.map((band) => ({
      id: String(band.id ?? createId("bnd")),
      label: String(band.label ?? "").trim(),
      min: Number(band.min),
      max: Number(band.max),
      remark: String(band.remark ?? ""),
    }));
    for (const band of bands) {
      if (!band.label || !Number.isFinite(band.min) || !Number.isFinite(band.max) || band.min > band.max) {
        return deny("Each band needs a label and a valid min/max range.", "invalid");
      }
    }
    const existing = state.gradingScales[0];
    state.gradingScales = [
      {
        id: existing?.id ?? createId("grd"),
        schoolId: actor.schoolId,
        name: String(p.name ?? existing?.name ?? "School scale"),
        bands: bands.sort((a, b) => b.min - a.min),
      },
    ];
    audit(state, actor, "grading.save", "grading_scale", state.gradingScales[0].id, existing, state.gradingScales[0]);
    return finish();
  }

  if (type === "staff.deactivate") {
    const membership = state.memberships.find((item) => item.id === p.membershipId);
    if (!membership || membership.schoolId !== actor.schoolId) return deny("Membership not found.");
    const manageOk = canManageStaff(actor.role) || (canManageTeachers(actor.role) && membership.role === "teacher");
    if (!manageOk) return deny("Only the owner can change staff access.");
    if (membership.userId === actor.userId) return deny("You cannot remove your own access.", "invalid");
    if (!p.reason) return deny("A reason is required when removing staff access.", "invalid");
    membership.active = false;
    audit(state, actor, "staff.deactivate", "membership", membership.id, { active: true }, { active: false }, String(p.reason));
    return finish();
  }

  if (type === "staff.reactivate") {
    const membership = state.memberships.find((item) => item.id === p.membershipId);
    if (!membership || membership.schoolId !== actor.schoolId) return deny("Membership not found.");
    const manageOk = canManageStaff(actor.role) || (canManageTeachers(actor.role) && membership.role === "teacher");
    if (!manageOk) return deny("Only the owner can change staff access.");
    if (membership.active && !membership.suspended) return { ok: true, state: current, warning: "Already active" };
    const before = { active: membership.active, suspended: Boolean(membership.suspended) };
    membership.active = true;
    delete membership.suspended;
    audit(state, actor, "staff.reactivate", "membership", membership.id, before, { active: true, suspended: false }, p.reason ? String(p.reason) : undefined);
    notify(state, membership.userId, "Access restored", "You can sign in to SomaSchool again.");
    return finish();
  }

  if (type === "staff.remove") {
    if (!canManageStaff(actor.role)) return deny("Only the owner can manage staff accounts.");
    const membership = state.memberships.find((item) => item.id === p.membershipId);
    if (!membership || membership.schoolId !== actor.schoolId) return deny("Membership not found.");
    if (membership.userId === actor.userId) return deny("You cannot remove your own access.", "invalid");
    if (membership.active) return deny("Deactivate access before removing the membership.", "invalid");
    if (!p.reason) return deny("A reason is required when removing staff access.", "invalid");
    state.memberships = state.memberships.filter((item) => item.id !== membership.id);
    audit(state, actor, "staff.remove", "membership", membership.id, membership, null, String(p.reason));
    return finish();
  }

  if (type === "conflict.resolve") {
    if (!["owner", "headteacher", "dos", "bursar"].includes(actor.role)) {
      return deny("Only responsible staff can resolve synchronization conflicts.");
    }
    const conflict = state.conflicts.find((item) => item.id === p.conflictId);
    if (!conflict || conflict.schoolId !== actor.schoolId) return deny("Conflict not found.");
    if (conflict.resolved) return { ok: true, state: current, warning: "Already resolved" };
    conflict.resolved = true;
    audit(state, actor, "conflict.resolve", "conflict", conflict.id, { resolved: false }, { resolved: true }, p.note ? String(p.note) : undefined);
    return finish();
  }

  // --- Staff profiles, suspension and branch transfer ----------------------

  if (type === "staff.profile") {
    if (!canManageTeachers(actor.role) && !canManageStaff(actor.role)) {
      return deny("You cannot edit staff profiles.");
    }
    const userId = String(p.userId ?? "");
    const membership = state.memberships.find(
      (item) => item.userId === userId && item.schoolId === actor.schoolId,
    );
    if (!membership) return deny("That person is not a member of this school.", "invalid");
    if (membership.role === "owner" && !canManageStaff(actor.role)) {
      return deny("Only the school owner can edit an owner profile.");
    }
    const profile = ensureStaffProfile(state, actor, userId, membership.branchIds?.[0]);
    const before = { ...profile };
    if (p.employeeNumber !== undefined) {
      const value = String(p.employeeNumber).trim();
      if (value.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9./_-]*$/.test(value)) {
        return deny("Employee numbers may use letters, digits, '.', '/', '_', '-' (max 40).", "invalid");
      }
      if (isDuplicateNumber(state, "teacher", value, userId)) {
        return deny("That employee number is already in use.", "duplicate");
      }
      profile.employeeNumber = value;
    }
    if (p.departmentId !== undefined) {
      const departmentId = String(p.departmentId);
      if (departmentId && !state.departments.some((item) => item.id === departmentId)) {
        return deny("Department not found.", "invalid");
      }
      profile.departmentId = departmentId || undefined;
    }
    if (p.title !== undefined) profile.title = String(p.title) || undefined;
    if (p.joinedOn !== undefined) profile.joinedOn = String(p.joinedOn) || undefined;
    audit(state, actor, "staff.profile", "staff_profile", profile.id, before, {
      employeeNumber: profile.employeeNumber,
      departmentId: profile.departmentId,
      title: profile.title,
      joinedOn: profile.joinedOn,
    });
    return finish();
  }

  if (type === "staff.numbersBackfill") {
    if (!canManageStaff(actor.role)) return deny("Only the owner can run a backfill.");
    const teachers = state.memberships.filter(
      (item) => item.schoolId === actor.schoolId && item.role === "teacher" && item.active,
    );
    let created = 0;
    for (const membership of teachers) {
      const existing = state.staffProfiles.find(
        (item) => item.schoolId === actor.schoolId && item.userId === membership.userId,
      );
      if (existing && existing.employeeNumber) continue;
      if (existing) {
        existing.employeeNumber = issueNumber(state, "teacher", membership.branchIds?.[0]);
      } else {
        ensureStaffProfile(state, actor, membership.userId, membership.branchIds?.[0]);
      }
      created += 1;
    }
    audit(state, actor, "staff.numbersBackfill", "staff_profile", "bulk", null, { profilesTouched: created });
    return finish();
  }

  if (type === "staff.suspend") {
    const membership = state.memberships.find((item) => item.id === p.membershipId);
    if (!membership || membership.schoolId !== actor.schoolId) return deny("Membership not found.");
    const manageOk = canManageStaff(actor.role) || (canManageTeachers(actor.role) && membership.role === "teacher");
    if (!manageOk) return deny("You cannot suspend this account.");
    if (membership.userId === actor.userId) return deny("You cannot suspend your own access.", "invalid");
    if (!p.reason) return deny("A reason is required when suspending an account.", "invalid");
    if (membership.suspended && membership.active) {
      return { ok: true, state: current, warning: "Already suspended" };
    }
    membership.suspended = true;
    audit(
      state,
      actor,
      "staff.suspend",
      "membership",
      membership.id,
      { suspended: false },
      { suspended: true },
      String(p.reason),
    );
    notify(
      state,
      membership.userId,
      "Access suspended",
      `Your account is suspended. Reason: ${String(p.reason)}`,
    );
    return finish();
  }

  if (type === "staff.assignBranches") {
    const membership = state.memberships.find((item) => item.id === p.membershipId);
    if (!membership || membership.schoolId !== actor.schoolId) return deny("Membership not found.");
    const manageOk = canManageStaff(actor.role) || (canManageTeachers(actor.role) && membership.role === "teacher");
    if (!manageOk) return deny("You cannot change branch access.");
    const requested = (Array.isArray(p.branchIds) ? (p.branchIds as unknown[]) : []).map((item) => String(item));
    if (p.allBranches === true) {
      // Only the owner may widen access to the whole school.
      if (!canManageStaff(actor.role)) {
        return deny("Only the school owner can grant access to every branch.");
      }
      const before = membership.branchIds ?? null;
      delete membership.branchIds;
      audit(state, actor, "staff.assignBranches", "membership", membership.id, { branchIds: before }, { branchIds: null });
      return finish();
    }
    if (!requested.length) return deny("Choose at least one branch.", "invalid");
    const unknown = requested.filter((id) => !branchById(state, id));
    if (unknown.length) return deny("One of those branches does not exist.", "invalid");
    // A branch-limited actor can never widen someone's access beyond their own.
    const outside = requested.filter((id) => !canAccessBranch(actor, id));
    if (outside.length) return deny("You cannot grant access to a branch you are not authorized for.");
    const before = membership.branchIds ?? null;
    membership.branchIds = [...new Set(requested)];
    audit(state, actor, "staff.assignBranches", "membership", membership.id, { branchIds: before }, { branchIds: membership.branchIds });
    return finish();
  }

  if (type === "staff.transferBranch") {
    const membership = state.memberships.find((item) => item.id === p.membershipId);
    if (!membership || membership.schoolId !== actor.schoolId) return deny("Membership not found.");
    const manageOk = canManageStaff(actor.role) || (canManageTeachers(actor.role) && membership.role === "teacher");
    if (!manageOk) return deny("You cannot transfer this person.");
    const toBranchId = String(p.toBranchId ?? "");
    const target = branchById(state, toBranchId);
    if (!target) return deny("Destination branch not found.", "invalid");
    if (!target.active) return deny("That branch is inactive.", "invalid");
    if (!p.reason) return deny("A reason is required for a branch transfer.", "invalid");
    if (!canAccessBranch(actor, toBranchId)) return deny("You are not authorized for that branch.");

    const before = { branchIds: membership.branchIds ?? null };
    membership.branchIds = [toBranchId];

    // Current teaching duties end (they are never deleted); historical marks,
    // attendance and closed assignments stay exactly as recorded. The Director
    // of Studies then creates fresh assignments in the new branch.
    const moved: string[] = [];
    state.assignments = state.assignments.map((assignment) => {
      if (assignment.teacherUserId !== membership.userId) return assignment;
      if (assignment.status && assignment.status !== "active") return assignment;
      if (assignment.branchId === toBranchId) return assignment;
      moved.push(assignment.id);
      return {
        ...assignment,
        status: "transferred" as const,
        endsOn: kampalaDate(),
        transferredToBranchId: toBranchId,
      };
    });
    audit(state, actor, "staff.transferBranch", "membership", membership.id, before, {
      branchIds: [toBranchId],
      assignmentsEnded: moved.length,
    }, String(p.reason));
    notify(state, membership.userId, "Branch transfer", `You were transferred to ${target.name}.`);
    return finish();
  }

  // --- Registration numbers ------------------------------------------------

  if (type === "numbering.save") {
    if (!canManageRegistrationNumbers(actor.role)) {
      return deny("Only the school owner can change number formats.");
    }
    const input = p.numbering as { student?: Partial<NumberingRuleDraft>; teacher?: Partial<NumberingRuleDraft> } | undefined;
    if (!input) return deny("Numbering rules are required.", "invalid");
    const current = numberingFor(state);
    const next = {
      student: { ...current.student, ...(input.student ?? {}) },
      teacher: { ...current.teacher, ...(input.teacher ?? {}) },
    };
    for (const kind of ["student", "teacher"] as const) {
      const error = validateNumberingRule(next[kind]);
      if (error) return deny(`${kind === "student" ? "Student" : "Teacher"} numbers: ${error}`, "invalid");
      // Never lower a counter past numbers already issued.
      const issued =
        kind === "student"
          ? state.students.map((item) => item.admissionNumber)
          : state.staffProfiles.map((item) => item.employeeNumber).filter(Boolean) as string[];
      next[kind].next = Math.max(next[kind].next, nextSequenceFor(next[kind], issued) + 1);
    }
    const before = state.school.numbering ?? null;
    state.school.numbering = next;
    audit(state, actor, "numbering.save", "school", state.school.id, before, next);
    return finish();
  }

  if (type === "registration.change") {
    const kind = p.kind === "teacher" ? "teacher" : "student";
    const value = String(p.value ?? "").trim();
    if (!value) return deny("The registration number cannot be empty.", "invalid");
    if (value.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9./_-]*$/.test(value)) {
      return deny("Numbers may use letters, digits, '.', '/', '_', '-' (max 40).", "invalid");
    }
    if (kind === "student") {
      if (!canRegisterStudents(actor.role)) return deny("You cannot change student registration numbers.");
      const student = state.students.find((item) => item.id === p.entityId);
      if (!student) return deny("Student not found.", "invalid");
      const branchError = assertBranchAccess(actor, student.branchId);
      if (branchError) return deny(branchError);
      if (isDuplicateNumber(state, "student", value, student.id)) {
        return deny("That admission number is already in use.", "duplicate");
      }
      const before = student.admissionNumber;
      if (before === value) return { ok: true, state: current, warning: "Unchanged" };
      // Only the visible label changes — `student.id` (the actual key used by
      // enrollments, marks, attendance and payments) is untouched.
      student.admissionNumber = value;
      student.version += 1;
      audit(state, actor, "registration.change", "student", student.id, { admissionNumber: before }, { admissionNumber: value });
      return finish();
    }
    if (!canManageTeachers(actor.role) && !canManageStaff(actor.role)) {
      return deny("You cannot change teacher registration numbers.");
    }
    const profile = state.staffProfiles.find((item) => item.id === p.entityId);
    if (!profile) return deny("Staff profile not found.", "invalid");
    if (isDuplicateNumber(state, "teacher", value, profile.userId)) {
      return deny("That employee number is already in use.", "duplicate");
    }
    const before = profile.employeeNumber;
    if (before === value) return { ok: true, state: current, warning: "Unchanged" };
    profile.employeeNumber = value;
    audit(state, actor, "registration.change", "staff_profile", profile.id, { employeeNumber: before }, { employeeNumber: value });
    return finish();
  }

  // --- Optional photographs ------------------------------------------------

  if (type === "photo.set" || type === "photo.remove") {
    const entityType = p.entityType === "teacher" ? "teacher" : "student";
    if (entityType === "student") {
      if (!canManagePhotos(actor.role)) return deny("You cannot change student photographs.");
    } else if (!canManageTeachers(actor.role) && !canManageStaff(actor.role)) {
      return deny("You cannot change staff photographs.");
    }
    if (type === "photo.remove" && !canManagePhotos(actor.role) && !canManageTeachers(actor.role)) {
      return deny("You cannot remove photographs.");
    }
    if (entityType === "student") {
      const student = state.students.find((item) => item.id === p.entityId);
      if (!student) return deny("Student not found.", "invalid");
      const branchError = assertBranchAccess(actor, student.branchId);
      if (branchError) return deny(branchError);
      if (type === "photo.remove") {
        if (!student.photo) return { ok: true, state: current, warning: "No photograph" };
        const before = { byteSize: student.photo.byteSize, contentType: student.photo.contentType };
        delete student.photo;
        student.version += 1;
        audit(state, actor, "photo.remove", "student", student.id, before, null);
        return finish();
      }
      const photo = readPhoto(p);
      if (!photo) {
        return deny(
          "Photos must be JPEG, PNG, WebP or GIF, no larger than 2 MB, and sent as a data URL.",
          "invalid",
        );
      }
      const before = student.photo ? { byteSize: student.photo.byteSize, contentType: student.photo.contentType } : null;
      student.photo = { ...photo, uploadedByUserId: actor.userId };
      student.version += 1;
      audit(state, actor, "photo.set", "student", student.id, before, { contentType: photo.contentType, byteSize: photo.byteSize });
      return finish();
    }
    const profile = ensureStaffProfile(state, actor, String(p.entityId));
    if (type === "photo.remove") {
      if (!profile.photo) return { ok: true, state: current, warning: "No photograph" };
      const before = { byteSize: profile.photo.byteSize, contentType: profile.photo.contentType };
      delete profile.photo;
      audit(state, actor, "photo.remove", "staff_profile", profile.id, before, null);
      return finish();
    }
    const photo = readPhoto(p);
    if (!photo) {
      return deny(
        "Photos must be JPEG, PNG, WebP or GIF, no larger than 2 MB, and sent as a data URL.",
        "invalid",
      );
    }
    const before = profile.photo ? { byteSize: profile.photo.byteSize, contentType: profile.photo.contentType } : null;
    profile.photo = { ...photo, uploadedByUserId: actor.userId };
    audit(state, actor, "photo.set", "staff_profile", profile.id, before, { contentType: photo.contentType, byteSize: photo.byteSize });
    return finish();
  }

  // --- Timetable -----------------------------------------------------------

  if (type === "timetable.config") {
    if (!canManageTimetable(actor.role)) return deny("You cannot configure the timetable.");
    const days = (Array.isArray(p.days) ? (p.days as unknown[]) : []).map((item) => String(item) as Weekday);
    const invalidDay = days.find((day) => !WEEKDAYS.includes(day));
    if (!days.length || invalidDay) return deny("Select at least one valid school day.", "invalid");
    const duration = Number(p.lessonDurationMinutes);
    if (!Number.isInteger(duration) || duration < 10 || duration > 240) {
      return deny("Lesson duration must be a whole number of 10–240 minutes.", "invalid");
    }
    const before = state.school.timetableConfig ?? null;
    state.school.timetableConfig = { days: [...new Set(days)], lessonDurationMinutes: duration };
    audit(state, actor, "timetable.config", "school", state.school.id, before, state.school.timetableConfig);
    return finish();
  }

  if (type === "timetable.period.upsert") {
    if (!canManageTimetable(actor.role)) return deny("You cannot configure periods.");
    const day = String(p.day ?? "") as Weekday;
    if (!WEEKDAYS.includes(day)) return deny("Invalid weekday.", "invalid");
    const kind = (p.kind as Period["kind"]) ?? "lesson";
    if (!["lesson", "break", "lunch", "assembly"].includes(kind)) return deny("Invalid period kind.", "invalid");
    const startsAt = String(p.startsAt ?? "");
    const endsAt = String(p.endsAt ?? "");
    if (!/^\d{2}:\d{2}$/.test(startsAt) || !/^\d{2}:\d{2}$/.test(endsAt)) {
      return deny("Times must be in HH:MM format.", "invalid");
    }
    if (minutesFromTime(endsAt) <= minutesFromTime(startsAt)) {
      return deny("A period must end after it starts.", "invalid");
    }
    const periodBranch = branchId ?? resolveBranchId(actor);
    if (periodBranch && !branchById(state, periodBranch)) return deny("Branch not found.", "invalid");
    const existing = state.periods.find((item) => item.id === p.id);
    const period: Period = {
      id: String(p.id ?? createId("prd")),
      schoolId: actor.schoolId,
      branchId: periodBranch ?? existing?.branchId,
      name: String(p.name ?? "").trim() || "Period",
      day,
      index: Number(p.index ?? existing?.index ?? state.periods.length + 1),
      startsAt,
      endsAt,
      kind,
    };
    const overlap = state.periods.find(
      (item) =>
        item.id !== period.id &&
        item.day === day &&
        (item.branchId ?? "") === (period.branchId ?? "") &&
        minutesFromTime(item.startsAt) < minutesFromTime(period.endsAt) &&
        minutesFromTime(period.startsAt) < minutesFromTime(item.endsAt),
    );
    if (overlap) {
      return deny(`That time overlaps with "${overlap.name}" on the same day.`, "invalid");
    }
    state.periods = [...state.periods.filter((item) => item.id !== period.id), period];
    state.periods.sort((a, b) => WEEKDAYS.indexOf(a.day) - WEEKDAYS.indexOf(b.day) || a.index - b.index);
    audit(state, actor, "timetable.period.upsert", "period", period.id, existing, period);
    return finish();
  }

  if (type === "timetable.period.remove") {
    if (!canManageTimetable(actor.role)) return deny("You cannot configure periods.");
    const existing = state.periods.find((item) => item.id === p.periodId);
    if (!existing) return deny("Period not found.", "invalid");
    const usedBy = state.timetableLessons.filter((item) => item.periodId === existing.id);
    if (usedBy.length) {
      return deny(`Remove ${usedBy.length} lesson(s) from that period first.`, "invalid");
    }
    state.periods = state.periods.filter((item) => item.id !== existing.id);
    audit(state, actor, "timetable.period.remove", "period", existing.id, existing, null);
    return finish();
  }

  if (type === "timetable.room.upsert") {
    if (!canManageTimetable(actor.role)) return deny("You cannot configure rooms.");
    const name = String(p.name ?? "").trim();
    if (!name) return deny("Room name is required.", "invalid");
    const roomBranch = branchId ?? resolveBranchId(actor);
    const existing = state.rooms.find((item) => item.id === p.id);
    const capacity = p.capacity === undefined || p.capacity === "" ? undefined : Number(p.capacity);
    if (capacity !== undefined && (!Number.isInteger(capacity) || capacity < 1)) {
      return deny("Room capacity must be a positive whole number.", "invalid");
    }
    const room: Room = {
      id: String(p.id ?? createId("rom")),
      schoolId: actor.schoolId,
      branchId: roomBranch ?? existing?.branchId,
      name,
      capacity,
      restriction: p.restriction ? String(p.restriction) : existing?.restriction,
      active: p.active === false ? false : true,
    };
    state.rooms = [...state.rooms.filter((item) => item.id !== room.id), room];
    audit(state, actor, "timetable.room.upsert", "room", room.id, existing, room);
    return finish();
  }

  if (type === "timetable.room.remove") {
    if (!canManageTimetable(actor.role)) return deny("You cannot configure rooms.");
    const existing = state.rooms.find((item) => item.id === p.roomId);
    if (!existing) return deny("Room not found.", "invalid");
    if (state.timetableLessons.some((item) => item.roomId === existing.id)) {
      existing.active = false;
      audit(state, actor, "timetable.room.remove", "room", existing.id, { active: true }, { active: false }, "Deactivated because lessons still use it");
      return finish();
    }
    state.rooms = state.rooms.filter((item) => item.id !== existing.id);
    audit(state, actor, "timetable.room.remove", "room", existing.id, existing, null);
    return finish();
  }

  if (type === "timetable.availability") {
    if (!canManageTimetable(actor.role)) return deny("You cannot change teacher availability.");
    const userId = String(p.userId ?? "");
    const day = String(p.day ?? "") as Weekday;
    const periodId = String(p.periodId ?? "");
    if (!WEEKDAYS.includes(day)) return deny("Invalid weekday.", "invalid");
    if (!state.periods.some((item) => item.id === periodId)) return deny("Period not found.", "invalid");
    const membership = state.memberships.find(
      (item) => item.userId === userId && item.schoolId === actor.schoolId && item.role === "teacher",
    );
    if (!membership) return deny("That user is not a teacher in this school.", "invalid");
    const available = p.available !== false;
    const existing = state.teacherAvailability.find(
      (item) => item.userId === userId && item.day === day && item.periodId === periodId,
    );
    if (available) {
      state.teacherAvailability = state.teacherAvailability.filter((item) => item !== existing);
    } else if (existing) {
      existing.available = false;
    } else {
      state.teacherAvailability = [
        ...state.teacherAvailability,
        { id: createId("avl"), schoolId: actor.schoolId, userId, day, periodId, available: false },
      ];
    }
    audit(state, actor, "timetable.availability", "teacher", userId, { available: Boolean(existing?.available ?? true) }, { available });
    return finish();
  }

  if (type === "timetable.version.create") {
    if (!canManageTimetable(actor.role)) return deny("You cannot create timetable versions.");
    const branchError = assertBranchAccess(actor, branchId);
    if (branchError) return deny(branchError);
    const academicYearId = String(p.academicYearId ?? state.school.academicYearId ?? "");
    if (!state.academicYears.some((item) => item.id === academicYearId)) {
      return deny("Academic year not found.", "invalid");
    }
    const version: TimetableVersion = {
      id: createId("ttv"),
      schoolId: actor.schoolId,
      branchId,
      academicYearId,
      termId: p.termId ? String(p.termId) : state.school.termId,
      name: String(p.name ?? "").trim() || "Draft timetable",
      status: "draft",
      effectiveFrom: p.effectiveFrom ? String(p.effectiveFrom) : undefined,
      createdAt: nowIso(),
    };
    state.timetableVersions = [...state.timetableVersions, version];
    // Copy the published lessons as a starting point so a new draft never
    // silently replaces what is already approved.
    const source = state.timetableVersions.find(
      (item) =>
        item.status === "published" &&
        (item.branchId ?? "") === (branchId ?? "") &&
        item.academicYearId === academicYearId,
    );
    if (p.copyPublished !== false && source) {
      state.timetableLessons = [
        ...state.timetableLessons,
        ...state.timetableLessons
          .filter((item) => item.versionId === source.id)
          .map((item) => ({ ...item, id: createId("ttl"), versionId: version.id, status: "draft" as const })),
      ];
    }
    audit(state, actor, "timetable.version.create", "timetable_version", version.id, null, version);
    return finish();
  }

  if (type === "timetable.lessons.save") {
    if (!canManageTimetable(actor.role)) return deny("You cannot edit this timetable.");
    const version = state.timetableVersions.find((item) => item.id === p.versionId);
    if (!version) return deny("Timetable version not found.", "invalid");
    if (version.status === "published") {
      return deny(
        "This timetable is published. Create a draft version to make changes — published timetables are never overwritten.",
        "invalid",
      );
    }
    const branchError = assertBranchAccess(actor, version.branchId);
    if (branchError) return deny(branchError);

    const locked = state.timetableLessons.filter((item) => item.versionId === version.id && item.status === "locked");
    const lockedIds = new Set(locked.map((item) => item.id));
    const incoming = ((p.lessons as TimetableLesson[]) ?? []).map((lesson) => {
      const preserved = locked.find((item) => item.id === lesson.id);
      return (
        preserved ?? {
          ...lesson,
          id: lesson.id && lesson.id.startsWith("ttl_") ? lesson.id : createId("ttl"),
          schoolId: actor.schoolId,
          versionId: version.id,
          branchId: version.branchId,
          status: (lesson.status === "locked" ? "draft" : lesson.status) as TimetableLesson["status"],
          updatedByUserId: actor.userId,
          updatedAt: nowIso(),
        }
      );
    });
    for (const lesson of locked) {
      if (!incoming.some((item) => item.id === lesson.id)) incoming.push(lesson);
    }
    void lockedIds;

    const config = state.school.timetableConfig;
    const conflicts = validateTimetable(incoming, {
      periods: state.periods,
      rooms: state.rooms,
      assignments: state.assignments,
      availability: state.teacherAvailability,
      classSizes: classSizesOf(state),
      lessonDurationMinutes: config?.lessonDurationMinutes,
      days: config?.days,
      branchId: version.branchId,
    });
    if (conflicts.length) {
      return {
        ok: false,
        code: "timetable_conflict",
        message: `${conflicts.length} conflict(s): ${conflicts.slice(0, 3).map((item) => item.message).join(" ")}`,
        conflict: true,
      };
    }
    const beforeCount = state.timetableLessons.filter((item) => item.versionId === version.id).length;
    state.timetableLessons = [
      ...state.timetableLessons.filter((item) => item.versionId !== version.id),
      ...incoming,
    ];
    audit(state, actor, "timetable.lessons.save", "timetable_version", version.id, { lessons: beforeCount }, { lessons: incoming.length });
    return finish();
  }

  if (type === "timetable.version.publish") {
    if (!canManageTimetable(actor.role)) return deny("You cannot publish a timetable.");
    const version = state.timetableVersions.find((item) => item.id === p.versionId);
    if (!version) return deny("Timetable version not found.", "invalid");
    const branchError = assertBranchAccess(actor, version.branchId);
    if (branchError) return deny(branchError);
    const lessons = state.timetableLessons.filter((item) => item.versionId === version.id);
    if (!lessons.length) return deny("There are no lessons to publish.", "invalid");
    const config = state.school.timetableConfig;
    const conflicts = validateTimetable(lessons, {
      periods: state.periods,
      rooms: state.rooms,
      assignments: state.assignments,
      availability: state.teacherAvailability,
      classSizes: classSizesOf(state),
      lessonDurationMinutes: config?.lessonDurationMinutes,
      days: config?.days,
      branchId: version.branchId,
    });
    if (conflicts.length) {
      return {
        ok: false,
        code: "timetable_conflict",
        message: `Cannot publish: ${conflicts.length} conflict(s) remain. ${conflicts.slice(0, 3).map((item) => item.message).join(" ")}`,
        conflict: true,
      };
    }
    if (version.status === "published") return { ok: true, state: current, warning: "Already published" };
    version.status = "published";
    version.publishedAt = nowIso();
    version.publishedByUserId = actor.userId;
    version.effectiveFrom = p.effectiveFrom ? String(p.effectiveFrom) : version.effectiveFrom ?? kampalaDate();
    state.timetableLessons = state.timetableLessons.map((item) =>
      item.versionId === version.id && item.status === "draft" ? { ...item, status: "published" as const } : item,
    );
    audit(state, actor, "timetable.version.publish", "timetable_version", version.id, { status: "draft" }, { status: "published", effectiveFrom: version.effectiveFrom });
    return finish();
  }

  // --- Student portal accounts ---------------------------------------------

  if (type === "student.account.create") {
    if (!canManageStudentAccounts(actor.role)) {
      return deny("Only the owner, Director of Studies or headteacher can create student accounts.");
    }
    const student = state.students.find((item) => item.id === p.studentId && item.schoolId === actor.schoolId);
    if (!student) return deny("Student not found.", "invalid");
    const branchError = assertBranchAccess(actor, student.branchId);
    if (branchError) return deny(branchError);
    if (student.userId) {
      return deny("This student already has a portal account. Reset its password instead.", "duplicate");
    }
    if (!p.passwordHash) {
      return deny("A temporary password is required to create a student account.", "invalid");
    }
    const username = normalizeUsername(p.username ?? student.admissionNumber);
    const usernameError = validateUsername(username);
    if (usernameError) return deny(usernameError, "invalid");
    // Login resolves a username across the whole installation, so a second
    // account may never answer to the same name.
    const clash = state.users.some(
      (item) =>
        item.username?.toLowerCase() === username.toLowerCase() || item.email.toLowerCase() === username.toLowerCase(),
    );
    if (clash) return deny("That username is already in use. Choose another.", "duplicate");

    const user: UserAccount = {
      id: String(p.userId ?? createId("usr")),
      email: `${username}@student.somaschool.local`,
      fullName: `${student.firstName} ${student.lastName}`.trim(),
      passwordHash: String(p.passwordHash),
      username,
      createdAt: nowIso(),
      // The office was shown the temporary password once; the student replaces
      // it before the portal opens (the layout enforces the gate).
      mustChangePassword: true,
    };
    state.users = [...state.users, user];
    state.memberships = [
      ...state.memberships,
      {
        id: createId("mem"),
        schoolId: actor.schoolId,
        userId: user.id,
        role: "student",
        active: true,
        createdAt: nowIso(),
        ...(student.branchId ? { branchIds: [student.branchId] } : {}),
      },
    ];
    student.userId = user.id;
    student.version += 1;
    audit(state, actor, "student.account.create", "student", student.id, null, { username, userId: user.id });
    notify(state, user.id, "Student portal account created", "Sign in with your username and the temporary password from your school office.");
    return finish();
  }

  if (type === "student.account.reset") {
    if (!canManageStudentAccounts(actor.role)) {
      return deny("Only the owner, Director of Studies or headteacher can reset student passwords.");
    }
    const student = state.students.find((item) => item.id === p.studentId && item.schoolId === actor.schoolId);
    if (!student?.userId) return deny("This student has no portal account yet.", "invalid");
    const user = state.users.find((item) => item.id === student.userId);
    if (!user) return deny("The student's account could not be found.", "invalid");
    if (!p.passwordHash) return deny("A temporary password is required.", "invalid");
    user.passwordHash = String(p.passwordHash);
    user.mustChangePassword = true;
    audit(state, actor, "student.account.reset", "student", student.id, null, { userId: user.id });
    notify(state, user.id, "Password reset", "Your school office issued a new temporary password. You must change it when you sign in.");
    return finish();
  }

  if (type === "student.account.suspend") {
    if (!canManageStudentAccounts(actor.role)) return deny("You cannot suspend student accounts.");
    const student = state.students.find((item) => item.id === p.studentId && item.schoolId === actor.schoolId);
    if (!student?.userId) return deny("This student has no portal account yet.", "invalid");
    const membership = state.memberships.find(
      (item) => item.userId === student.userId && item.schoolId === actor.schoolId && item.role === "student",
    );
    if (!membership) return deny("The student's membership could not be found.", "invalid");
    if (!p.reason) return deny("A reason is required when suspending an account.", "invalid");
    if (membership.suspended) return { ok: true, state: current, warning: "Already suspended" };
    membership.suspended = true;
    // Records, results and library material are untouched: suspension only
    // removes the ability to sign in.
    audit(state, actor, "student.account.suspend", "student", student.id, { suspended: false }, { suspended: true }, String(p.reason));
    notify(state, student.userId, "Account suspended", `Your portal account is suspended. Reason: ${String(p.reason)}`);
    return finish();
  }

  if (type === "student.account.reactivate") {
    if (!canManageStudentAccounts(actor.role)) return deny("You cannot reactivate student accounts.");
    const student = state.students.find((item) => item.id === p.studentId && item.schoolId === actor.schoolId);
    if (!student?.userId) return deny("This student has no portal account yet.", "invalid");
    const membership = state.memberships.find(
      (item) => item.userId === student.userId && item.schoolId === actor.schoolId && item.role === "student",
    );
    if (!membership) return deny("The student's membership could not be found.", "invalid");
    if (membership.active && !membership.suspended) {
      return { ok: true, state: current, warning: "Already active" };
    }
    membership.active = true;
    delete membership.suspended;
    audit(state, actor, "student.account.reactivate", "student", student.id, { suspended: true }, { suspended: false }, p.reason ? String(p.reason) : undefined);
    notify(state, student.userId, "Account restored", "Your portal access is active again.");
    return finish();
  }

  // --- Digital Library -----------------------------------------------------

  if (type === "library.create") {
    if (!canUploadLibraryResources(actor.role)) return deny("You cannot upload learning resources.");
    const title = String(p.title ?? "").trim();
    if (!title) return deny("A document title is required.", "invalid");
    if (title.length > 160) return deny("Keep the title to 160 characters or fewer.", "invalid");
    const category = libraryCategoryOf(p.category);
    if (!category) return deny("Choose a resource category.", "invalid");
    const classIds = (Array.isArray(p.classIds) ? (p.classIds as unknown[]) : []).map((item) => String(item)).filter(Boolean);
    const unknownClass = classIds.find((id) => !state.classes.some((item) => item.id === id));
    if (unknownClass) return deny("A selected class does not exist.", "invalid");
    const subjectId = p.subjectId ? String(p.subjectId) : undefined;
    if (subjectId && !state.subjects.some((item) => item.id === subjectId)) {
      return deny("Subject not found.", "invalid");
    }
    const scopeError = libraryUploadScopeError(state, actor, classIds, subjectId);
    if (scopeError) return deny(scopeError);
    const config = libraryConfigOf(state.school);
    const contentType = String(p.contentType ?? "").toLowerCase();
    if (!config.allowedContentTypes.includes(contentType)) {
      return deny("Only PDF, JPEG or PNG documents can be uploaded to the library.", "invalid");
    }
    const byteSize = Number(p.byteSize ?? 0);
    if (!Number.isFinite(byteSize) || byteSize <= 0) return deny("The uploaded file is empty.", "invalid");
    if (byteSize > config.maxFileBytes) {
      return deny(`Files must be ${Math.round(config.maxFileBytes / (1024 * 1024))} MB or smaller.`, "invalid");
    }
    const fileName = String(p.fileName ?? "document.pdf").slice(0, 160);
    const academicYearId = p.academicYearId ? String(p.academicYearId) : undefined;
    if (academicYearId && !state.academicYears.some((item) => item.id === academicYearId)) {
      return deny("Academic year not found.", "invalid");
    }
    const termId = p.termId ? String(p.termId) : undefined;
    if (termId && !state.terms.some((item) => item.id === termId)) return deny("Term not found.", "invalid");
    const id = String(p.id ?? createId("lib"));
    if (state.libraryResources.some((item) => item.id === id)) {
      return deny("That resource id is already used.", "duplicate");
    }
    // Academic leadership publishes directly; a teacher's upload waits for
    // review (or stays a private draft when they asked for that).
    const requested = String(p.status ?? "");
    const status: LibraryResource["status"] = canManageLibrary(actor.role)
      ? requested === "draft"
        ? "draft"
        : "published"
      : requested === "draft"
        ? "draft"
        : "pending";
    const resource: LibraryResource = {
      id,
      schoolId: actor.schoolId,
      branchId: p.branchId ? String(p.branchId) : undefined,
      title,
      description: p.description ? String(p.description).slice(0, 2000) : undefined,
      category,
      classIds,
      levelId: p.levelId ? String(p.levelId) : undefined,
      subjectId,
      topic: p.topic ? String(p.topic).trim().slice(0, 120) : undefined,
      academicYearId,
      termId,
      fileName,
      contentType,
      byteSize,
      storageKey: String(p.storageKey ?? id),
      uploadedByUserId: actor.userId,
      uploadedAt: nowIso(),
      updatedAt: nowIso(),
      status,
      downloadCount: 0,
    };
    state.libraryResources = [...state.libraryResources, resource];
    audit(state, actor, "library.create", "library_resource", resource.id, null, {
      title: resource.title,
      category: resource.category,
      status: resource.status,
      classIds: resource.classIds,
    });
    if (resource.status === "pending") {
      for (const reviewer of state.memberships.filter((item) => ["dos", "headteacher", "owner"].includes(item.role) && item.active)) {
        notify(state, reviewer.userId, "Learning resource awaiting review", `${resource.title} needs approval before students can see it.`);
      }
    }
    return finish();
  }

  if (type === "library.update") {
    const resource = state.libraryResources.find((item) => item.id === p.resourceId && item.schoolId === actor.schoolId);
    if (!resource) return deny("Resource not found.", "invalid");
    const isOwner = resource.uploadedByUserId === actor.userId;
    if (!canManageLibrary(actor.role) && !isOwner) return deny("You can only edit your own uploads.");
    const before = { ...resource };
    if (p.title !== undefined) {
      const title = String(p.title).trim();
      if (!title) return deny("A document title is required.", "invalid");
      resource.title = title.slice(0, 160);
    }
    if (p.description !== undefined) resource.description = String(p.description).slice(0, 2000) || undefined;
    if (p.category !== undefined) {
      const category = libraryCategoryOf(p.category);
      if (!category) return deny("Choose a valid resource category.", "invalid");
      resource.category = category;
    }
    if (p.classIds !== undefined) {
      const classIds = (Array.isArray(p.classIds) ? (p.classIds as unknown[]) : []).map((item) => String(item)).filter(Boolean);
      const unknownClass = classIds.find((id) => !state.classes.some((item) => item.id === id));
      if (unknownClass) return deny("A selected class does not exist.", "invalid");
      const scopeError = libraryUploadScopeError(state, actor, classIds, resource.subjectId);
      if (scopeError) return deny(scopeError);
      resource.classIds = classIds;
    }
    if (p.subjectId !== undefined) {
      const subjectId = String(p.subjectId) || undefined;
      if (subjectId && !state.subjects.some((item) => item.id === subjectId)) return deny("Subject not found.", "invalid");
      resource.subjectId = subjectId;
    }
    if (p.topic !== undefined) resource.topic = String(p.topic).trim().slice(0, 120) || undefined;
    if (p.academicYearId !== undefined) resource.academicYearId = String(p.academicYearId) || undefined;
    if (p.termId !== undefined) resource.termId = String(p.termId) || undefined;
    if (p.storageKey !== undefined) {
      // Replacing the document itself: the server has already stored the new
      // bytes under the new key, so the metadata and the status move together.
      const config = libraryConfigOf(state.school);
      const contentType = String(p.contentType ?? "").toLowerCase();
      if (!config.allowedContentTypes.includes(contentType)) return deny("Only PDF, JPEG or PNG documents can be uploaded.", "invalid");
      const byteSize = Number(p.byteSize ?? 0);
      if (!Number.isFinite(byteSize) || byteSize <= 0) return deny("The uploaded file is empty.", "invalid");
      if (byteSize > config.maxFileBytes) {
        return deny(`Files must be ${Math.round(config.maxFileBytes / (1024 * 1024))} MB or smaller.`, "invalid");
      }
      resource.storageKey = String(p.storageKey);
      resource.fileName = String(p.fileName ?? resource.fileName).slice(0, 160);
      resource.contentType = contentType;
      resource.byteSize = byteSize;
      resource.status = canManageLibrary(actor.role) ? "published" : "pending";
    }
    resource.updatedAt = nowIso();
    audit(state, actor, "library.update", "library_resource", resource.id, before, resource);
    return finish();
  }

  if (type === "library.status") {
    if (!canManageLibrary(actor.role)) return deny("Only the owner, Director of Studies or headteacher can publish learning materials.");
    const resource = state.libraryResources.find((item) => item.id === p.resourceId && item.schoolId === actor.schoolId);
    if (!resource) return deny("Resource not found.", "invalid");
    const status = String(p.status ?? "");
    if (!["draft", "pending", "published", "unpublished"].includes(status)) {
      return deny("Unknown library status.", "invalid");
    }
    if (resource.status === status) return { ok: true, state: current, warning: "Unchanged" };
    const before = resource.status;
    resource.status = status as LibraryResource["status"];
    resource.reviewedByUserId = actor.userId;
    resource.reviewedAt = nowIso();
    if (p.note !== undefined) resource.reviewNote = String(p.note).slice(0, 500) || undefined;
    audit(state, actor, "library.status", "library_resource", resource.id, { status: before }, { status }, p.note ? String(p.note) : undefined);
    notify(
      state,
      resource.uploadedByUserId,
      status === "published" ? "Learning resource published" : "Learning resource updated",
      `${resource.title} is now ${status}.`,
    );
    return finish();
  }

  if (type === "library.remove") {
    const resource = state.libraryResources.find((item) => item.id === p.resourceId && item.schoolId === actor.schoolId);
    if (!resource) return deny("Resource not found.", "invalid");
    const isOwner = resource.uploadedByUserId === actor.userId;
    if (!canManageLibrary(actor.role) && !isOwner) return deny("You can only remove your own uploads.");
    state.libraryResources = state.libraryResources.filter((item) => item.id !== resource.id);
    audit(state, actor, "library.remove", "library_resource", resource.id, { title: resource.title }, null, p.reason ? String(p.reason) : undefined);
    return finish();
  }

  // --- Academic years and announcements ------------------------------------

  if (type === "year.status") {
    if (!canManageAcademicYears(actor.role)) return deny("Only the owner or Director of Studies can open, close or archive academic years.");
    const year = state.academicYears.find((item) => item.id === p.yearId && item.schoolId === actor.schoolId);
    if (!year) return deny("Academic year not found.", "invalid");
    const status = String(p.status ?? "") as AcademicYearStatus;
    if (!["open", "closed", "archived"].includes(status)) return deny("Unknown academic year status.", "invalid");
    const before = year.status ?? "open";
    if (before === status) return { ok: true, state: current, warning: "Unchanged" };
    if (status === "archived" && before === "open") {
      return deny("Close the year before archiving it.", "invalid");
    }
    if (status === "archived" && year.isCurrent) {
      return deny("Set another year as current before archiving this one.", "invalid");
    }
    if (status === "archived" && state.promotionDecisions.some((item) => item.fromYearId === year.id && item.status === "draft")) {
      return deny("Finish or cancel the promotion plan for that year first.", "invalid");
    }
    year.status = status;
    if (status === "closed") year.closedAt = nowIso();
    if (status === "archived") year.archivedAt = nowIso();
    if (status === "open") {
      // Reopening is allowed (a reviewed year may need corrections); the
      // timestamps of the original close are kept for the audit trail.
      delete year.closedAt;
    }
    audit(state, actor, "year.status", "academic_year", year.id, { status: before }, { status }, p.reason ? String(p.reason) : undefined);
    return finish();
  }

  if (type === "announcement.create") {
    if (!["owner", "dos", "headteacher"].includes(actor.role)) {
      return deny("Only academic leadership can post announcements.");
    }
    const title = String(p.title ?? "").trim();
    const body = String(p.body ?? "").trim();
    if (!title || !body) return deny("An announcement needs a title and a message.", "invalid");
    const announcement: Announcement = {
      id: String(p.id ?? createId("ann")),
      schoolId: actor.schoolId,
      title: title.slice(0, 160),
      body: body.slice(0, 4000),
      audience: p.audience === "students" || p.audience === "staff" ? p.audience : "all",
      createdByUserId: actor.userId,
      createdAt: nowIso(),
      active: true,
    };
    state.announcements = [announcement, ...state.announcements];
    audit(state, actor, "announcement.create", "announcement", announcement.id, null, { title: announcement.title });
    return finish();
  }

  if (type === "announcement.remove") {
    if (!["owner", "dos", "headteacher"].includes(actor.role)) {
      return deny("Only academic leadership can remove announcements.");
    }
    const announcement = state.announcements.find((item) => item.id === p.announcementId);
    if (!announcement) return deny("Announcement not found.", "invalid");
    state.announcements = state.announcements.filter((item) => item.id !== announcement.id);
    audit(state, actor, "announcement.remove", "announcement", announcement.id, announcement, null);
    return finish();
  }

  // --- End-of-year promotion -----------------------------------------------

  if (type === "progression.apply") {
    if (!canManageProgression(actor.role)) {
      return deny("Only the owner or Director of Studies can run end-of-year promotion.");
    }
    if (mutation.requiresOnline === false) {
      return deny("Promotion must run on a live server connection.", "online_required");
    }
    const fromYearId = String(p.fromYearId ?? "");
    const toYearId = String(p.toYearId ?? "");
    const decisions = (Array.isArray(p.decisions) ? (p.decisions as unknown[]) : []).map((entry) => {
      const row = entry as Record<string, unknown>;
      return {
        studentId: String(row.studentId ?? ""),
        kind: String(row.kind ?? "") as ProgressionKind,
        toClassId: row.toClassId ? String(row.toClassId) : undefined,
        toStreamId: row.toStreamId ? String(row.toStreamId) : undefined,
        note: row.note ? String(row.note) : undefined,
      };
    });
    const validation = validateProgression({
      state,
      fromYearId,
      toYearId,
      decisions,
      allowUnresolved: p.allowUnresolved === true,
    });
    if (validation.errors.length) return deny(validation.errors[0], "invalid");

    const fromYear = state.academicYears.find((item) => item.id === fromYearId)!;
    const toYear = state.academicYears.find((item) => item.id === toYearId)!;
    const firstTerm = state.terms.find((item) => item.academicYearId === toYearId);
    const unresolved = new Set(validation.unresolved);
    const counts: Record<ProgressionKind, number> = { promote: 0, repeat: 0, complete: 0, transfer: 0, withdraw: 0 };
    const applied: PromotionDecision[] = [];
    const notifications: { userId: string; title: string; body: string }[] = [];

    // An authorized "keep unresolved students in their class" answer is itself a
    // decision: those students must still be placed in the new year, otherwise
    // they would silently lose their enrolment.
    const provided = new Set(decisions.map((item) => item.studentId));
    const effectiveDecisions = [
      ...decisions,
      ...validation.unresolved
        .filter((studentId) => !provided.has(studentId))
        .map((studentId) => ({ studentId, kind: "repeat" as ProgressionKind, toClassId: undefined, toStreamId: undefined, note: undefined })),
    ];

    const allRows = progressionRowIndex(state, fromYearId);
    for (const decision of effectiveDecisions) {
      const row = allRows.get(decision.studentId);
      if (!row) continue;
      const student = state.students.find((item) => item.id === decision.studentId);
      if (!student) continue;
      const previous = state.enrollments.find((item) => item.id === row.enrollmentId);
      if (!previous) continue;
      const kind: ProgressionKind = unresolved.has(decision.studentId) ? "repeat" : decision.kind;
      const note = unresolved.has(decision.studentId)
        ? "No decision was recorded at roll-over — the student stayed in the current class."
        : decision.note;

      // Close the old placement (never delete it) and, where the student
      // continues, add a brand-new enrolment for the new year.
      previous.isCurrent = false;
      previous.endsOn = fromYear.endsOn;

      let toClassId: string | undefined;
      let toStreamId: string | undefined;
      if (kind === "promote" || kind === "repeat") {
        toClassId = kind === "repeat" ? row.classId : decision.toClassId ?? row.classId;
        toStreamId = kind === "repeat" ? row.streamId : decision.toStreamId;
        const enrollment = {
          id: createId("enr"),
          schoolId: actor.schoolId,
          studentId: student.id,
          classId: toClassId,
          streamId: toStreamId,
          academicYearId: toYearId,
          termId: firstTerm?.id,
          combinationId: row.levelId && sameLevel(state, row.classId, toClassId) ? row.combinationId : undefined,
          branchId: row.branchId,
          startsOn: toYear.startsOn,
          isCurrent: true,
        };
        state.enrollments = [...state.enrollments, enrollment];
        student.currentEnrollmentId = enrollment.id;
        student.status = "active";
        if (student.userId) {
          const target = state.classes.find((item) => item.id === toClassId);
          notifications.push({
            userId: student.userId,
            title: kind === "repeat" ? "Class placement confirmed" : "Promoted",
            body: `${toYear.name}: ${target?.name ?? "your class"}${toStreamId ? ` · ${state.streams.find((item) => item.id === toStreamId)?.name ?? ""}` : ""}.`,
          });
        }
      } else {
        // Completed / transferred / withdrawn: keep the record and its history
        // but take the student out of the running class lists.
        student.status = kind === "transfer" ? "transferred" : kind === "complete" ? "graduated" : "inactive";
        if (student.userId) {
          notifications.push({
            userId: student.userId,
            title: kind === "complete" ? "Cycle completed" : kind === "transfer" ? "Transfer recorded" : "Enrolment closed",
            body: `Your records for ${fromYear.name} remain available in your academic history.`,
          });
        }
      }
      student.version += 1;
      counts[kind] += 1;
      applied.push({
        id: createId("prg"),
        schoolId: actor.schoolId,
        studentId: student.id,
        fromYearId,
        toYearId: kind === "promote" || kind === "repeat" ? toYearId : undefined,
        fromClassId: row.classId,
        fromStreamId: row.streamId,
        toClassId,
        toStreamId,
        kind,
        status: "applied",
        note,
        decidedByUserId: actor.userId,
        appliedAt: nowIso(),
        createdAt: nowIso(),
      });
    }

    const touched = new Set(applied.map((item) => item.studentId));
    state.promotionDecisions = [
      ...state.promotionDecisions.filter(
        (item) => !(item.fromYearId === fromYearId && touched.has(item.studentId) && item.status !== "applied"),
      ),
      ...applied,
    ];
    for (const item of notifications) notify(state, item.userId, item.title, item.body);
    if (p.closeFromYear === true) {
      fromYear.status = "closed";
      fromYear.closedAt = nowIso();
    }
    if (p.setToYearCurrent === true) {
      state.academicYears = state.academicYears.map((item) => ({ ...item, isCurrent: item.id === toYearId }));
      state.school.academicYearId = toYearId;
      state.school.termId = firstTerm?.id ?? state.school.termId;
    }
    audit(state, actor, "progression.apply", "academic_year", fromYearId, { year: fromYear.name }, {
      toYear: toYear.name,
      counts,
      students: applied.length,
    }, p.note ? String(p.note) : undefined);
    return finish();
  }

  return deny(`Unknown mutation type: ${type}`, "invalid");
}

/** Plain-data index of who is enrolled in a year, used by the roll-over. */
function progressionRowIndex(
  state: SchoolState,
  fromYearId: string,
): Map<string, { enrollmentId: string; classId: string; streamId?: string; branchId?: string; combinationId?: string; levelId?: string }> {
  const rows = new Map<string, { enrollmentId: string; classId: string; streamId?: string; branchId?: string; combinationId?: string; levelId?: string }>();
  for (const student of state.students) {
    if (student.status !== "active") continue;
    const enrollment =
      state.enrollments.find((item) => item.studentId === student.id && item.academicYearId === fromYearId && item.isCurrent) ??
      state.enrollments.find((item) => item.id === student.currentEnrollmentId && item.academicYearId === fromYearId);
    if (!enrollment) continue;
    const schoolClass = state.classes.find((item) => item.id === enrollment.classId);
    if (!schoolClass) continue;
    rows.set(student.id, {
      enrollmentId: enrollment.id,
      classId: enrollment.classId,
      streamId: enrollment.streamId,
      branchId: enrollment.branchId,
      combinationId: enrollment.combinationId,
      levelId: schoolClass.levelId,
    });
  }
  return rows;
}

function sameLevel(state: SchoolState, fromClassId: string, toClassId: string): boolean {
  const from = state.classes.find((item) => item.id === fromClassId);
  const to = state.classes.find((item) => item.id === toClassId);
  if (!from || !to) return false;
  return (from.levelId ?? from.level) === (to.levelId ?? to.level);
}

function normalizeUsername(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._-]/g, "");
}

function validateUsername(username: string): string | null {
  if (username.length < 3) return "Usernames need at least 3 characters.";
  if (username.length > 40) return "Keep usernames to 40 characters or fewer.";
  if (!/^[a-z0-9]/.test(username)) return "Usernames must start with a letter or digit.";
  return null;
}

function minutesFromTime(time: string): number {
  const [hours, minutes] = time.split(":").map((part) => Number(part));
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return Number.NaN;
  return hours * 60 + minutes;
}

/**
 * Enrolment counts used for room capacity checks and by the timetable
 * generator. Every enrolment is counted exactly once under its stream key when
 * it has one, and always under the class key (the class total). The class key
 * used to be incremented a second time for stream-less classes — the common
 * case — which doubled every class size and made rooms look too small.
 */
export function classSizesOf(state: SchoolState): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const enrollment of state.enrollments) {
    if (!enrollment.isCurrent) continue;
    if (enrollment.streamId) {
      const streamKey = `${enrollment.classId}:${enrollment.streamId}`;
      sizes[streamKey] = (sizes[streamKey] ?? 0) + 1;
    }
    sizes[enrollment.classId] = (sizes[enrollment.classId] ?? 0) + 1;
  }
  return sizes;
}

type NumberingRuleDraft = {
  prefix: string;
  useBranchShortcode: boolean;
  useYear: boolean;
  padding: number;
  next: number;
};

type AppearancePrefsPalette = "teal" | "blue" | "emerald" | "violet" | "amber";

type BandDraft = { id?: string; label: string; min: number; max: number; remark?: string };

export { dashboardMetrics } from "./reporting";
