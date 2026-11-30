import { emptySchoolState } from "@/lib/domain/engine";
import type { SchoolState, UserAccount } from "@/lib/domain/types";

/** One signed-in device. Sessions are opaque tokens, never user data. */
export interface StoredSession {
  token: string;
  userId: string;
  schoolId: string;
  createdAt: string;
}

/**
 * The whole persisted world: every school document, the global user index and
 * the session table. Both storage backends (JSON file, Postgres) hand this same
 * shape to `withStore`, so domain code never learns where it is kept.
 */
export interface GlobalStore {
  users: UserAccount[];
  schools: Record<string, SchoolState>;
  sessions: StoredSession[];
}

export function emptyStore(): GlobalStore {
  return { users: [], schools: {}, sessions: [] };
}

/**
 * Stores written before a feature shipped (branches, departments, timetable, …)
 * lack that feature's collections entirely — the `SchoolState` type describes
 * today's shape, not what is on disk. Filling the gaps here, at the single
 * point every reader loads through, lets pages and `publicState` assume the
 * full shape without per-collection guards. The normalized state is persisted
 * by the next write, so the record self-heals.
 */
export function normalizeStore(store: GlobalStore): GlobalStore {
  const normalized: GlobalStore = {
    users: Array.isArray(store.users) ? store.users : [],
    sessions: Array.isArray(store.sessions) ? store.sessions : [],
    schools: {},
  };
  for (const [id, school] of Object.entries(store.schools ?? {})) {
    normalized.schools[id] = emptySchoolState(school);
  }
  return normalized;
}

/**
 * Union user lists by id; the school state's copy (`next`) wins on conflicts
 * so freshly re-hashed or renamed accounts propagate to the global index
 * used by login. Users belonging to other schools are preserved.
 */
export function mergeUsers(existing: UserAccount[], next: UserAccount[]): UserAccount[] {
  const map = new Map(existing.map((item) => [item.id, item]));
  for (const user of next) map.set(user.id, user);
  return [...map.values()];
}

export function supabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
