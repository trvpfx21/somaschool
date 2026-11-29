/**
 * Shared fixtures for the domain test suites. Test-only: application code must
 * never import this module.
 */

import { applyMutation } from "./engine";
import { createId, nowIso } from "./ids";
import { demonstrationState } from "./seed";
import type { Actor, MutationRecord, MutationResult, Role, SchoolState, UserAccount } from "./types";

export const testOwner: UserAccount = {
  id: "usr_test_owner",
  email: "owner.test@somaschool.local",
  fullName: "Test Owner",
  passwordHash: "test-owner-hash",
  createdAt: "2026-01-01T00:00:00.000Z",
};

export interface Fixture {
  state: SchoolState;
  actor: (role: Role) => Actor;
  record: (
    actor: Actor,
    type: string,
    payload: Record<string, unknown>,
    extra?: Partial<MutationRecord>,
  ) => MutationRecord;
}

export function fixture(): Fixture {
  const state = demonstrationState({ ...testOwner });
  const actor = (role: Role): Actor => {
    const membership = state.memberships.find((item) => item.role === role && item.active);
    const user = membership ? state.users.find((item) => item.id === membership.userId) : undefined;
    if (membership && user) {
      return { userId: user.id, schoolId: state.school.id, role, email: user.email, fullName: user.fullName };
    }
    // Roles without a seeded member (e.g. headteacher) get a synthetic actor.
    return {
      userId: `usr_test_${role}`,
      schoolId: state.school.id,
      role,
      email: `${role}.test@somaschool.local`,
      fullName: `Test ${role}`,
    };
  };
  const record = (
    actor: Actor,
    type: string,
    payload: Record<string, unknown>,
    extra: Partial<MutationRecord> = {},
  ): MutationRecord => ({
    id: createId("mut"),
    schoolId: actor.schoolId,
    actorUserId: actor.userId,
    type,
    payload,
    createdAt: nowIso(),
    status: "pending",
    ...extra,
  });
  return { state, actor, record };
}

export type Denial = Extract<MutationResult, { ok: false }>;

/** Apply a mutation that must succeed; returns the resulting state. */
export function apply(state: SchoolState, actor: Actor, mutation: MutationRecord): SchoolState {
  const result = applyMutation(state, actor, mutation);
  if (!result.ok) {
    throw new Error(`${mutation.type} unexpectedly rejected [${result.code}]: ${result.message}`);
  }
  return result.state;
}

/** Apply a mutation that must be rejected (optionally asserting the code). */
export function applyDenied(
  state: SchoolState,
  actor: Actor,
  mutation: MutationRecord,
  code?: string,
): Denial {
  const result = applyMutation(state, actor, mutation);
  if (result.ok) throw new Error(`${mutation.type} unexpectedly succeeded`);
  if (code && result.code !== code) {
    throw new Error(`${mutation.type} denied with "${result.code}" but expected "${code}": ${result.message}`);
  }
  return result;
}
