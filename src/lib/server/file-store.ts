import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { emptyStore, normalizeStore, type GlobalStore } from "./store-shape";

const DATA_DIR = path.join(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "authoritative-store.json");

/**
 * The original single-process backend: the whole store in one JSON file.
 * Next bundles route handlers and server components into separate chunks, so
 * this module can be instantiated more than once per process — each with its
 * own cache. Keying the cache and the write queue on globalThis guarantees
 * every instance shares ONE store and ONE serialization: a session or record
 * created through an API route is immediately visible to page renders, and
 * vice versa.
 *
 * Two server processes sharing this directory still race (last writer wins),
 * which is why production sets DATABASE_URL and uses `postgres-store.ts`. A
 * local checkout with no DATABASE_URL keeps working on this file.
 */
const shared = globalThis as typeof globalThis & {
  __somaschoolStore?: { value: GlobalStore | null };
  __somaschoolQueue?: Promise<unknown>;
};

export function createFileStore() {
  const memory: { value: GlobalStore | null } = (shared.__somaschoolStore ??= { value: null });

  function enqueueWrite(task: Promise<unknown>) {
    shared.__somaschoolQueue = task.then(
      () => undefined,
      () => undefined,
    );
  }

  async function readStore(): Promise<GlobalStore> {
    if (memory.value) return normalizeStore(memory.value);
    try {
      const raw = await readFile(STORE_FILE, "utf8");
      memory.value = normalizeStore(JSON.parse(raw) as GlobalStore);
      return memory.value;
    } catch {
      memory.value = emptyStore();
      return memory.value;
    }
  }

  async function writeStore(store: GlobalStore) {
    await mkdir(DATA_DIR, { recursive: true });
    await writeFile(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
    memory.value = store;
  }

  async function withStore<T>(fn: (store: GlobalStore) => Promise<T> | T): Promise<T> {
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

  return { withStore };
}
