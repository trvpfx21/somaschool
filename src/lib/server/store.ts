import { createFileStore } from "./file-store";
import { createPostgresStore } from "./postgres-store";
import type { GlobalStore } from "./store-shape";

export { mergeUsers, supabaseConfigured, type GlobalStore, type StoredSession } from "./store-shape";

/**
 * Postgres when DATABASE_URL is set, otherwise the original JSON file. The
 * file store is correct for a single process only — every extra server
 * instance races on the same file, so anything beyond one process needs
 * DATABASE_URL (see README "Storage").
 */
export function storageBackend(): "postgres" | "file" {
  return process.env.DATABASE_URL ? "postgres" : "file";
}

const backend = storageBackend() === "postgres" ? createPostgresStore() : createFileStore();

/**
 * The one storage entry point for the whole app: load the store, mutate it,
 * and trust the returned promise only once the change is durable.
 */
export const withStore: <T>(fn: (store: GlobalStore) => Promise<T> | T) => Promise<T> =
  backend.withStore;
