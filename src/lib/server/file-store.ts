import { nodeRequire } from "./node-runtime";
import { emptyStore, normalizeStore, type GlobalStore } from "./store-shape";

type FsPromises = typeof import("fs/promises");
type NodePath = typeof import("path");

// `fs` and `path` only exist on Node, and a Cloudflare Worker build must never
// resolve them, so they are loaded by name at call time (see node-runtime.ts).
let fsModule: FsPromises | null = null;
let pathModule: NodePath | null = null;

function fs() {
  fsModule ??= nodeRequire<FsPromises>("fs/promises");
  return fsModule;
}

function nodePath() {
  pathModule ??= nodeRequire<NodePath>("path");
  return pathModule;
}

function dataDir() {
  return nodePath().join(process.cwd(), ".data");
}

function storeFile() {
  return nodePath().join(dataDir(), "authoritative-store.json");
}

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
 * which is why production sets DATABASE_URL (Postgres) or runs on Cloudflare
 * (D1). A local checkout with neither keeps working on this file.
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
      const raw = await fs().readFile(storeFile(), "utf8");
      memory.value = normalizeStore(JSON.parse(raw) as GlobalStore);
      return memory.value;
    } catch {
      memory.value = emptyStore();
      return memory.value;
    }
  }

  async function writeStore(store: GlobalStore) {
    await fs().mkdir(dataDir(), { recursive: true });
    await fs().writeFile(storeFile(), JSON.stringify(store, null, 2), "utf8");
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
