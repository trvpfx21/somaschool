export const ROLES = [
  "owner",
  "headteacher",
  "dos",
  "teacher",
  "bursar",
  "cashier",
  "secretary",
  "student",
  "guardian",
] as const;

export type Role = (typeof ROLES)[number];

export const STAFF_ROLES: Role[] = [
  "owner",
  "headteacher",
  "dos",
  "teacher",
  "bursar",
  "cashier",
  "secretary",
];

export type StudentStatus = "active" | "inactive" | "graduated" | "transferred";
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export type AssignmentStatus = "active" | "ended" | "transferred";
export type TimetableVersionStatus = "draft" | "published";
export type TimetableLessonStatus = "draft" | "published" | "locked";
export type MarkStatus = "draft" | "submitted" | "returned" | "approved" | "published";
export type PaymentStatus =
  | "pending_sync"
  | "awaiting_verification"
  | "verified"
  | "rejected"
  | "reversed";
export type AttendanceStatus = "present" | "absent" | "late" | "excused";
export type SyncItemStatus = "pending" | "syncing" | "synced" | "failed" | "conflict";
export type ColorMode = "light" | "dark" | "system";
export type PaletteId = "teal" | "blue" | "emerald" | "violet" | "amber";
export type AcademicYearStatus = "open" | "closed" | "archived";
export type LibraryCategory =
  | "notes"
  | "past_papers"
  | "revision"
  | "assignment"
  | "test"
  | "textbook"
  | "other";
export type LibraryStatus = "draft" | "pending" | "published" | "unpublished";
export type ProgressionKind = "promote" | "repeat" | "complete" | "transfer" | "withdraw";

export interface School {
  id: string;
  name: string;
  shortName: string;
  logoDataUrl?: string;
  phone?: string;
  email?: string;
  address?: string;
  district?: string;
  timezone: string;
  currency: string;
  brandColor: string;
  academicYearId?: string;
  termId?: string;
  /** Human-readable number generation rules. Immutable ids (`stu_…`, `usr_…`)
   * stay the relationship keys — these only control what people read/print. */
  numbering?: RegistrationNumbering;
  /** Timetable-wide configuration: which weekdays the school runs and how long
   * a lesson period must be. Both are editable, neither is hardcoded. */
  timetableConfig?: {
    days: Weekday[];
    lessonDurationMinutes: number;
  };
  /** Digital Library accept rules, configurable by the owner. Defaults are
   * applied when absent so existing schools need no migration. */
  libraryConfig?: {
    maxFileBytes: number;
    allowedContentTypes: string[];
  };
  createdAt: string;
  version: number;
}

export interface UserAccount {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  createdAt: string;
  mustChangePassword?: boolean;
  /** Student sign-in identifier (admission number based). Staff accounts sign
   * in with their email; both are accepted by the login route. */
  username?: string;
  /** Last successful sign-in, shown on the student account screen. */
  lastLoginAt?: string;
}

export interface Membership {
  id: string;
  schoolId: string;
  userId: string;
  role: Role;
  active: boolean;
  /** Temporary block: keeps the membership, the history and the account, but
   * prevents sign-in until an authorized user reactivates. */
  suspended?: boolean;
  createdAt: string;
  /** Branches this member may access. `undefined` means every branch in the
   * school (school-wide access), which is how all pre-existing memberships
   * behave — no migration needed. An empty array means "no branch yet" and is
   * treated as school-wide only for roles that are inherently school-wide. */
  branchIds?: string[];
}

/** A campus / site of one school. Branches extend the school, they do not
 * replace it: everything that has no branch still belongs to the school. */
export interface Branch {
  id: string;
  schoolId: string;
  name: string;
  /** Short code used in generated registration numbers, e.g. `MAIN`. */
  shortcode: string;
  address?: string;
  phone?: string;
  email?: string;
  /** Main campus cannot be deactivated — it anchors school-wide records. */
  isMain: boolean;
  active: boolean;
  createdAt: string;
}

/** Optional photograph attached to a student or a staff member. Stored inside
 * the authoritative store (server-side, behind the session check) so photos are
 * never served from a public URL. */
export interface PhotoAsset {
  dataUrl: string;
  contentType: string;
  byteSize: number;
  uploadedAt: string;
  uploadedByUserId: string;
}

export interface AppearancePrefs {
  userId: string;
  schoolId: string;
  colorMode: ColorMode;
  palette: PaletteId;
  accent: string;
}

export interface NumberingRule {
  prefix: string;
  useBranchShortcode: boolean;
  useYear: boolean;
  padding: number;
  next: number;
  /**
   * Optional custom layout, e.g. `{prefix}/{yy}/{seq}`. Tokens: {prefix},
   * {branch}, {year}, {yy}, {seq}. When absent the classic flag-driven layout
   * is used, so existing schools keep the same numbers.
   */
  pattern?: string;
}

export interface RegistrationNumbering {
  student: NumberingRule;
  teacher: NumberingRule;
}

export interface Student {
  id: string;
  schoolId: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender?: string;
  dateOfBirth?: string;
  status: StudentStatus;
  phone?: string;
  address?: string;
  branchId?: string;
  photo?: PhotoAsset;
  currentEnrollmentId?: string;
  /** Portal account linked to this permanent student identity. Optional: a
   * student record exists whether or not the school has issued a login. */
  userId?: string;
  createdAt: string;
  version: number;
}

export interface Guardian {
  id: string;
  schoolId: string;
  fullName: string;
  relationship: string;
  phone?: string;
  email?: string;
  studentIds: string[];
}

/** Profile attached to a staff `UserAccount` inside one school: keeps the
 * authentication identity, the human-readable employee number, the photo and
 * the department together without duplicating the account itself. */
export interface StaffProfile {
  id: string;
  schoolId: string;
  userId: string;
  employeeNumber?: string;
  departmentId?: string;
  title?: string;
  joinedOn?: string;
  photo?: PhotoAsset;
  createdAt: string;
}

/** Configurable Ugandan education level (Primary, Ordinary Level, Advanced
 * Level, …). Schools may add, rename or deactivate levels freely. */
export interface EducationLevel {
  id: string;
  schoolId: string;
  name: string;
  code: string;
  order: number;
  active: boolean;
}

export interface Department {
  id: string;
  schoolId: string;
  name: string;
  code: string;
  headUserId?: string;
  /** Branch the department belongs to; omitted means school-wide. */
  branchId?: string;
  levelId?: string;
  active: boolean;
  createdAt: string;
}

/** A-level subject combination (e.g. PCM, PCB, Arts). Students are attached
 * to one through their current enrollment; subject selection and reporting
 * respect the combination rather than assuming every subject. */
export interface SubjectCombination {
  id: string;
  schoolId: string;
  name: string;
  code: string;
  levelId?: string;
  subjectIds: string[];
  active: boolean;
  createdAt: string;
}

export interface AcademicYear {
  id: string;
  schoolId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
  /** Lifecycle: open = running, closed = finished and awaiting roll-over,
   * archived = completed and hidden from daily pickers. Absent = open, so
   * years created before this existed keep working unchanged. */
  status?: AcademicYearStatus;
  closedAt?: string;
  archivedAt?: string;
}

export interface Term {
  id: string;
  schoolId: string;
  academicYearId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
}

export interface SchoolClass {
  id: string;
  schoolId: string;
  name: string;
  level: number;
  /** Education level this class belongs to (P1→Primary, S1→O-Level…). */
  levelId?: string;
  branchId?: string;
  active: boolean;
}

export interface Stream {
  id: string;
  schoolId: string;
  classId: string;
  name: string;
  active: boolean;
}

export interface Subject {
  id: string;
  schoolId: string;
  name: string;
  code: string;
  departmentId?: string;
  /** Education levels this subject is offered at. Empty = offered everywhere. */
  levelIds?: string[];
  /** Optional subjects are only counted for students registered for them. */
  isOptional?: boolean;
  active: boolean;
}

export interface TeachingAssignment {
  id: string;
  schoolId: string;
  teacherUserId: string;
  classId: string;
  streamId?: string;
  subjectId: string;
  academicYearId: string;
  termId?: string;
  branchId?: string;
  departmentId?: string;
  status?: AssignmentStatus;
  /** Expected lesson periods per week; drives workload and timetable targets. */
  periodsPerWeek?: number;
  startsOn?: string;
  endsOn?: string;
  /** Set when the teacher was moved to another branch mid-assignment. */
  transferredToBranchId?: string;
}

export interface Enrollment {
  id: string;
  schoolId: string;
  studentId: string;
  classId: string;
  streamId?: string;
  academicYearId: string;
  termId?: string;
  /** A-level combination, when the student registered for one. */
  combinationId?: string;
  branchId?: string;
  startsOn: string;
  endsOn?: string;
  isCurrent: boolean;
}

export interface AttendanceSession {
  id: string;
  schoolId: string;
  classId: string;
  streamId?: string;
  subjectId?: string;
  date: string;
  takenByUserId: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  schoolId: string;
  sessionId: string;
  studentId: string;
  status: AttendanceStatus;
  note?: string;
  version: number;
}

export interface GradingBand {
  id: string;
  label: string;
  min: number;
  max: number;
  remark: string;
}

export interface GradingScale {
  id: string;
  schoolId: string;
  name: string;
  bands: GradingBand[];
}

export interface Assessment {
  id: string;
  schoolId: string;
  name: string;
  type: "exam" | "test" | "coursework";
  classId: string;
  subjectId: string;
  academicYearId: string;
  termId: string;
  maxMarks: number;
  weight: number;
  teacherUserId: string;
  status: MarkStatus;
  createdAt: string;
  version: number;
}

export interface Mark {
  id: string;
  schoolId: string;
  assessmentId: string;
  studentId: string;
  score: number | null;
  status: MarkStatus;
  teacherUserId: string;
  version: number;
}

export interface ResultAction {
  id: string;
  schoolId: string;
  assessmentId: string;
  fromStatus: MarkStatus;
  toStatus: MarkStatus;
  actorUserId: string;
  reason?: string;
  createdAt: string;
}

export interface FeeStructure {
  id: string;
  schoolId: string;
  name: string;
  classId?: string;
  academicYearId: string;
  termId: string;
  amount: number;
  active: boolean;
}

export interface StudentCharge {
  id: string;
  schoolId: string;
  studentId: string;
  /** Omitted for a one-off charge posted to a single student. */
  feeStructureId?: string;
  amount: number;
  description: string;
  createdAt: string;
}

export interface Payment {
  id: string;
  schoolId: string;
  studentId: string;
  amount: number;
  method: "cash" | "mobile_money" | "bank" | "other";
  reference?: string;
  idempotencyKey: string;
  mutationId: string;
  status: PaymentStatus;
  recordedByUserId: string;
  verifiedByUserId?: string;
  cashSessionId?: string;
  evidenceNote?: string;
  createdAt: string;
  version: number;
}

export interface Receipt {
  id: string;
  schoolId: string;
  paymentId: string;
  number: string;
  issuedAt: string;
}

export interface Expense {
  id: string;
  schoolId: string;
  amount: number;
  category: string;
  description: string;
  recordedByUserId: string;
  createdAt: string;
}

export interface CashSession {
  id: string;
  schoolId: string;
  cashierUserId: string;
  openedAt: string;
  closedAt?: string;
  openingFloat: number;
  closingAmount?: number;
}

export interface AuditLog {
  id: string;
  schoolId: string;
  actorUserId: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  createdAt: string;
}

/** A learning resource in the school's Digital Library. The bytes live on the
 * server's private library directory, never at a public URL: `storageKey` is
 * only resolved by the download route after a permission check. */
export interface LibraryResource {
  id: string;
  schoolId: string;
  branchId?: string;
  title: string;
  description?: string;
  category: LibraryCategory;
  /** Classes this resource is for. Empty = every class in the school. */
  classIds: string[];
  levelId?: string;
  subjectId?: string;
  topic?: string;
  academicYearId?: string;
  termId?: string;
  fileName: string;
  contentType: string;
  byteSize: number;
  storageKey: string;
  uploadedByUserId: string;
  uploadedAt: string;
  updatedAt: string;
  status: LibraryStatus;
  reviewedByUserId?: string;
  reviewedAt?: string;
  reviewNote?: string;
  downloadCount: number;
}

/** One recorded progression decision. Drafts are the school's working plan for
 * a year roll-over; applied rows are the permanent history of what happened. */
export interface PromotionDecision {
  id: string;
  schoolId: string;
  studentId: string;
  fromYearId: string;
  toYearId?: string;
  fromClassId?: string;
  fromStreamId?: string;
  toClassId?: string;
  toStreamId?: string;
  kind: ProgressionKind;
  status: "draft" | "applied" | "cancelled";
  note?: string;
  decidedByUserId?: string;
  appliedAt?: string;
  createdAt: string;
}

/** School-wide academic notice shown on the student dashboard. */
export interface Announcement {
  id: string;
  schoolId: string;
  title: string;
  body: string;
  audience: "all" | "students" | "staff";
  createdByUserId: string;
  createdAt: string;
  active: boolean;
}

export interface NotificationItem {
  id: string;
  schoolId: string;
  userId: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface ConflictItem {
  id: string;
  schoolId: string;
  entityType: string;
  entityId: string;
  mutationId: string;
  message: string;
  resolved: boolean;
  createdAt: string;
}

/** One configured slot of a school day. Non-lesson kinds (break, lunch,
 * assembly) exist so the generator can refuse to schedule into them. */
export interface Period {
  id: string;
  schoolId: string;
  branchId?: string;
  name: string;
  day: Weekday;
  index: number;
  /** 24h `HH:MM`. */
  startsAt: string;
  endsAt: string;
  kind: "lesson" | "break" | "lunch" | "assembly";
}

export interface Room {
  id: string;
  schoolId: string;
  branchId?: string;
  name: string;
  capacity?: number;
  /** Subject/level restrictions, free text, checked by the validator. */
  restriction?: string;
  active: boolean;
}

/** A teacher's unavailable slot. Absence of a row means "available". */
export interface TeacherAvailability {
  id: string;
  schoolId: string;
  userId: string;
  day: Weekday;
  periodId: string;
  available: boolean;
}

/** A timetable is edited as a version so an approved/published one is never
 * silently overwritten: editing creates or reuses a `draft`, publishing
 * freezes the current lessons into a new published version. */
export interface TimetableVersion {
  id: string;
  schoolId: string;
  branchId?: string;
  academicYearId: string;
  termId?: string;
  name: string;
  status: TimetableVersionStatus;
  effectiveFrom?: string;
  createdAt: string;
  publishedAt?: string;
  publishedByUserId?: string;
}

export interface TimetableLesson {
  id: string;
  schoolId: string;
  versionId: string;
  branchId?: string;
  day: Weekday;
  periodId: string;
  classId: string;
  streamId?: string;
  subjectId: string;
  teacherUserId: string;
  assignmentId?: string;
  roomId?: string;
  status: TimetableLessonStatus;
  updatedByUserId?: string;
  updatedAt: string;
}

export interface MutationRecord {
  id: string;
  schoolId: string;
  actorUserId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  status: SyncItemStatus;
  error?: string;
  requiresOnline?: boolean;
}

export interface SchoolState {
  school: School;
  users: UserAccount[];
  memberships: Membership[];
  branches: Branch[];
  staffProfiles: StaffProfile[];
  educationLevels: EducationLevel[];
  departments: Department[];
  combinations: SubjectCombination[];
  appearance: AppearancePrefs[];
  students: Student[];
  guardians: Guardian[];
  academicYears: AcademicYear[];
  terms: Term[];
  classes: SchoolClass[];
  streams: Stream[];
  subjects: Subject[];
  assignments: TeachingAssignment[];
  enrollments: Enrollment[];
  attendanceSessions: AttendanceSession[];
  attendanceRecords: AttendanceRecord[];
  gradingScales: GradingScale[];
  assessments: Assessment[];
  marks: Mark[];
  resultActions: ResultAction[];
  feeStructures: FeeStructure[];
  charges: StudentCharge[];
  payments: Payment[];
  receipts: Receipt[];
  expenses: Expense[];
  cashSessions: CashSession[];
  periods: Period[];
  rooms: Room[];
  teacherAvailability: TeacherAvailability[];
  timetableVersions: TimetableVersion[];
  timetableLessons: TimetableLesson[];
  libraryResources: LibraryResource[];
  promotionDecisions: PromotionDecision[];
  announcements: Announcement[];
  auditLogs: AuditLog[];
  notifications: NotificationItem[];
  conflicts: ConflictItem[];
  processedMutationIds: string[];
}

export interface Actor {
  userId: string;
  schoolId: string;
  role: Role;
  email: string;
  fullName: string;
  /** Branches this actor may see. `undefined`/`null` = whole school. */
  branchIds?: string[];
  /** True while the account still uses a temporary password that must be
   * replaced before the app can be used. */
  mustChangePassword?: boolean;
}

export type MutationResult =
  | { ok: true; state: SchoolState; warning?: string }
  | {
      ok: false;
      code: string;
      message: string;
      conflict?: boolean;
      /** Raised conflict record to persist even though the mutation was rejected. */
      conflictItem?: ConflictItem;
    };
