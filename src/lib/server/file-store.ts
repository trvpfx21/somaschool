import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { emptySchoolState } from "@/lib/domain/engine";
import type { SchoolState, UserAccount } from "@/lib/domain/types";

const DATA_DIR = path.join(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "authoritative-store.json");

export interface GlobalStore {
  users: UserAccount[];
  schools: Record<string, SchoolState>;
  sessions: { token: string; userId: string; schoolId: string; createdAt: string }[];
}

/**
 * Next bundles route handlers and server components into separate chunks, so
 * this module can be instantiated more than once per process — each with its
 * own cache. Keying the cache and the write queue on globalThis guarantees
 * every instance shares ONE store and ONE serialization: a session or record
 * created through an API route is immediately visible to page renders, and
 * vice versa. (Single-process by design; multi-instance hosting needs a real
 * database — see PROJECT_AUDIT.md.)
 */
const shared = globalThis as typeof globalThis & {
  __somaschoolStore?: { value: GlobalStore | null };
  __somaschoolQueue?: Promise<unknown>;
};

const memory: { value: GlobalStore | null } = (shared.__somaschoolStore ??= { value: null });

function enqueueWrite(task: Promise<unknown>) {
  shared.__somaschoolQueue = task.then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Stores written before a feature shipped (branches, departments, timetable, …)
 * lack that feature's collections entirely — the `SchoolState` type describes
 * today's shape, not what is on disk. Filling the gaps here, at the single
 * point every reader loads through, lets pages and `publicState` assume the
 * full shape without per-collection guards. The normalized state is persisted
 * by the next write, so the file self-heals.
 */
function withCurrentShape(store: GlobalStore): GlobalStore {
  for (const [id, school] of Object.entries(store.schools ?? {})) {
    store.schools[id] = emptySchoolState(school);
  }
  return store;
}

async function readStore(): Promise<GlobalStore> {
  if (memory.value) return withCurrentShape(memory.value);
  try {
    const raw = await readFile(STORE_FILE, "utf8");
    memory.value = withCurrentShape(JSON.parse(raw) as GlobalStore);
    return memory.value;
  } catch {
    memory.value = { users: [], schools: {}, sessions: [] };
    return memory.value;
  }
}

async function writeStore(store: GlobalStore) {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
  memory.value = store;
}

export function withStore<T>(fn: (store: GlobalStore) => Promise<T> | T): Promise<T> {
  const pending = shared.__somaschoolQueue ?? Promise.resolve();
  const run = pending.then(async () => {
    const store = await readStore();
    const result = await fn(store);
    await writeStore(store);
    return result;
  });
  enqueueWrite(run);
  return run;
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
