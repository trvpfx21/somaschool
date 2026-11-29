import { educationLevelFor } from "./classes";
import type {
  Actor,
  LibraryCategory,
  LibraryResource,
  LibraryStatus,
  School,
  SchoolState,
  Student,
} from "./types";

/**
 * Digital Library rules
 * ---------------------
 * Kept in the domain so the upload route, the mutation engine and the browser
 * all apply one definition of "who may read this document". Nothing here reads
 * the filesystem — the bytes are the server's business; this module only decides
 * whether a person is allowed to ask for them.
 */

export const LIBRARY_CATEGORIES: { value: LibraryCategory; label: string }[] = [
  { value: "notes", label: "Class notes" },
  { value: "past_papers", label: "Past papers" },
  { value: "revision", label: "Revision materials" },
  { value: "assignment", label: "Assignments" },
  { value: "test", label: "Tests & courseworks" },
  { value: "textbook", label: "Textbooks" },
  { value: "other", label: "Other learning materials" },
];

export function libraryCategoryLabel(category: string): string {
  return LIBRARY_CATEGORIES.find((item) => item.value === category)?.label ?? "Other learning materials";
}

const STATUS_LABELS: Record<LibraryStatus, string> = {
  draft: "Draft (only you can see it)",
  pending: "Awaiting review",
  published: "Published",
  unpublished: "Unpublished",
};

export function libraryStatusLabel(status: LibraryStatus): string {
  return STATUS_LABELS[status] ?? String(status);
}

export function libraryCategoryOf(value: unknown): LibraryCategory | null {
  const match = LIBRARY_CATEGORIES.find((item) => item.value === String(value));
  return match ? match.value : null;
}

/** PDFs are the library's format; images are accepted for scanned notes. */
export const DEFAULT_LIBRARY_CONFIG: NonNullable<School["libraryConfig"]> = {
  maxFileBytes: 15 * 1024 * 1024,
  allowedContentTypes: ["application/pdf", "image/jpeg", "image/png"],
};

export function libraryConfigOf(school: School): NonNullable<School["libraryConfig"]> {
  const configured = school.libraryConfig;
  if (!configured) return DEFAULT_LIBRARY_CONFIG;
  const allowed = (configured.allowedContentTypes ?? []).filter(Boolean);
  return {
    maxFileBytes: Number(configured.maxFileBytes) > 0 ? Number(configured.maxFileBytes) : DEFAULT_LIBRARY_CONFIG.maxFileBytes,
    allowedContentTypes: allowed.length ? allowed : DEFAULT_LIBRARY_CONFIG.allowedContentTypes,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The class a student is in now — the only class that decides library access. */
export function currentEnrollmentOf(state: Pick<SchoolState, "enrollments" | "students">, student: Student) {
  return (
    state.enrollments.find((item) => item.id === student.currentEnrollmentId) ??
    state.enrollments.find((item) => item.studentId === student.id && item.isCurrent)
  );
}

/** A resource is readable when it is published, belongs to the student's school
 * and either targets no particular class or targets the student's current class.
 * A level-only resource additionally requires the class to belong to that level. */
export function resourceVisibleToStudent(
  state: Pick<SchoolState, "enrollments" | "students" | "classes" | "educationLevels">,
  student: Student,
  resource: LibraryResource,
): boolean {
  if (resource.schoolId !== student.schoolId) return false;
  if (resource.status !== "published") return false;
  const enrollment = currentEnrollmentOf(state, student);
  if (!enrollment) return resource.classIds.length === 0 && !resource.levelId;
  const classIds = resource.classIds ?? [];
  if (classIds.length) return classIds.includes(enrollment.classId);
  if (resource.levelId) {
    const schoolClass = state.classes.find((item) => item.id === enrollment.classId);
    if (!schoolClass) return false;
    return educationLevelFor(schoolClass, state.educationLevels)?.id === resource.levelId;
  }
  return true;
}

/** Resources a student may read, newest first. */
export function libraryForStudent(
  state: Pick<SchoolState, "enrollments" | "students" | "classes" | "educationLevels" | "libraryResources">,
  student: Student,
): LibraryResource[] {
  return state.libraryResources
    .filter((item) => resourceVisibleToStudent(state, student, item))
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

/** Resources a staff member may read in the library screen: their own uploads,
 * everything for a teacher? No — teachers see the whole school library for
 * their classes plus their own uploads; DOS/owner/headteacher see everything. */
export function libraryForStaff(
  state: Pick<SchoolState, "assignments" | "libraryResources">,
  actor: Actor,
): LibraryResource[] {
  const all = state.libraryResources;
  if (actor.role !== "teacher") return all;
  const classIds = new Set(
    state.assignments.filter((item) => item.teacherUserId === actor.userId).map((item) => item.classId),
  );
  return all.filter(
    (item) => item.uploadedByUserId === actor.userId || item.classIds.some((id) => classIds.has(id)) || !item.classIds.length,
  );
}

/** Teachers upload for classes they teach; a subject must be one they teach to
 * at least one of those classes. Returns a human-readable error, or null. */
export function libraryUploadScopeError(
  state: Pick<SchoolState, "assignments">,
  actor: Actor,
  classIds: string[],
  subjectId?: string,
): string | null {
  if (actor.role !== "teacher") return null;
  const mine = state.assignments.filter((item) => item.teacherUserId === actor.userId);
  if (!mine.length) return "You have no class assignments yet, so there is nothing to upload for.";
  if (!classIds.length) return "Choose at least one class for this resource.";
  const notMine = classIds.filter((classId) => !mine.some((item) => item.classId === classId));
  if (notMine.length) return "You can only upload resources for classes you teach.";
  if (subjectId && !mine.some((item) => item.subjectId === subjectId)) {
    return "You can only upload resources for subjects you teach.";
  }
  return null;
}
