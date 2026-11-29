import type { Actor, Branch, SchoolState, Student } from "./types";

/**
 * Branch access model
 * -------------------
 * A membership with no `branchIds` is school-wide (that is every pre-existing
 * membership, so nothing needs migrating). A membership with `branchIds` may
 * only touch those branches.
 *
 * Records that carry no `branchId` are school-level records: they belong to no
 * branch, so they stay visible to everyone authorized to see the school at
 * all. Records *created* by a branch-limited user are stamped with their branch
 * automatically, so new data is always scoped.
 */

/** `null` = the actor may see every branch in the school. */
export function branchScope(actor: Actor): string[] | null {
  if (!actor.branchIds || actor.branchIds.length === 0) return null;
  return actor.branchIds;
}

export function isSchoolWide(actor: Actor): boolean {
  return branchScope(actor) === null;
}

export function canAccessBranch(actor: Actor, branchId: string | undefined): boolean {
  const scope = branchScope(actor);
  if (!scope) return true;
  if (!branchId) return true;
  return scope.includes(branchId);
}

/** Error message when the actor may not touch `branchId`, otherwise `null`. */
export function assertBranchAccess(actor: Actor, branchId: string | undefined): string | null {
  return canAccessBranch(actor, branchId) ? null : "You are not authorized for that branch.";
}

export function filterByBranch<T extends { branchId?: string }>(actor: Actor, rows: T[]): T[] {
  const scope = branchScope(actor);
  if (!scope) return rows;
  return rows.filter((row) => !row.branchId || scope.includes(row.branchId));
}

/**
 * Branch to stamp on a record the actor is creating: their own branch when
 * they are limited, otherwise whatever the caller chose (or school-level).
 */
export function resolveBranchId(actor: Actor, requested?: string): string | undefined {
  const scope = branchScope(actor);
  if (requested) return scope && !scope.includes(requested) ? undefined : requested;
  if (scope) return scope.length === 1 ? scope[0] : undefined;
  return undefined;
}

export function branchById(state: Pick<SchoolState, "branches">, id?: string): Branch | undefined {
  if (!id) return undefined;
  return state.branches.find((item) => item.id === id);
}

export function branchName(state: Pick<SchoolState, "branches">, id?: string): string {
  const branch = branchById(state, id);
  if (!branch) return "School-wide";
  return branch.name;
}

export function mainBranchId(state: Pick<SchoolState, "branches">): string | undefined {
  return state.branches.find((item) => item.isMain)?.id ?? state.branches[0]?.id;
}

/** Branch of a class — classes are the anchor for most academic records. */
export function branchOfClass(state: Pick<SchoolState, "classes">, classId?: string): string | undefined {
  if (!classId) return undefined;
  return state.classes.find((item) => item.id === classId)?.branchId;
}

export function branchOfStudent(state: Pick<SchoolState, "students">, studentId?: string): string | undefined {
  if (!studentId) return undefined;
  return state.students.find((item) => item.id === studentId)?.branchId;
}

/** Branches the actor is allowed to write into, for validation of inputs. */
export function isUsableBranch(state: Pick<SchoolState, "branches">, actor: Actor, branchId?: string): boolean {
  if (!branchId) return true;
  const branch = state.branches.find((item) => item.id === branchId);
  if (!branch) return false;
  if (!branch.active && !branch.isMain) return false;
  return canAccessBranch(actor, branchId);
}

/** Shortcode of the branch a student/teacher number should embed. */
export function shortcodeForBranch(state: Pick<SchoolState, "branches">, branchId?: string): string {
  return branchById(state, branchId)?.shortcode ?? "";
}

export function studentBranch(state: Pick<SchoolState, "branches" | "students">, student: Student) {
  return student.branchId;
}
