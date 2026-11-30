import { cloudflareBindings } from "./cloudflare";
import { createD1Store } from "./d1-store";
import { createFileStore } from "./file-store";
import { createPostgresStore } from "./postgres-store";
import type { GlobalStore } from "./store-shape";

export { mergeUsers, supabaseConfigured, type GlobalStore, type StoredSession } from "./store-shape";

/**
 * One store, chosen by the platform it runs on:
 *
 *  - Cloudflare Worker with a D1 binding → D1 (shared by every isolate).
 *  - Node with DATABASE_URL → Postgres (shared by every process).
 *  - Otherwise → the original JSON file, correct for one local process only.
 *
 * Every route imports `withStore` from here, so backend details never leak into
 * domain code. The choice is made once per process/isolate and cached.
 */
export type StorageBackend = "cloudflare-d1" | "postgres" | "file";

interface Backend {
  withStore: <T>(fn: (store: GlobalStore) => Promise<T> | T) => Promise<T>;
  kind: StorageBackend;
}

const shared = globalThis as typeof globalThis & {
  __somaschoolBackend?: Promise<Backend>;
  __somaschoolBackendKind?: StorageBackend;
};

async function resolveBackend(): Promise<Backend> {
  const bindings = await cloudflareBindings();
  if (bindings?.db) {
    shared.__somaschoolBackendKind = "cloudflare-d1";
    return { withStore: createD1Store(bindings.db).withStore, kind: "cloudflare-d1" };
  }
  if (process.env.DATABASE_URL) {
    shared.__somaschoolBackendKind = "postgres";
    return { withStore: createPostgresStore().withStore, kind: "postgres" };
  }
  shared.__somaschoolBackendKind = "file";
  return { withStore: createFileStore().withStore, kind: "file" };
}

function backend() {
  return (shared.__somaschoolBackend ??= resolveBackend());
}

/**
 * The one storage entry point for the whole app: load the store, mutate it,
 * and trust the returned promise only once the change is durable.
 */
export const withStore: <T>(fn: (store: GlobalStore) => Promise<T> | T) => Promise<T> = async (fn) => {
  const resolved = await backend();
  return resolved.withStore(fn);
};

/** Label reported to the UI (health page, settings) once the backend is known. */
export function storageBackend(): StorageBackend {
  if (shared.__somaschoolBackendKind) return shared.__somaschoolBackendKind;
  return process.env.DATABASE_URL ? "postgres" : "file";
}
