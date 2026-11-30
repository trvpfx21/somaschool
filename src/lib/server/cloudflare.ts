/**
 * Cloudflare bindings, resolved without ever importing the adapter at build
 * time. On a Node server (or during `next dev` outside a Worker) this resolves
 * to `null` and the app falls back to Postgres / the JSON file.
 */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown>;
  exec(query: string): Promise<unknown>;
}

export interface R2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2Bucket {
  put(key: string, value: ArrayBuffer | ArrayBufferView): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
}

export interface CloudflareBindings {
  /** D1 database holding every school, account and session. */
  db?: D1Database;
  /** R2 bucket holding Digital Library uploads. */
  files?: R2Bucket;
}

const shared = globalThis as typeof globalThis & {
  __somaschoolCloudflare?: Promise<CloudflareBindings | null>;
};

async function readBindings(): Promise<CloudflareBindings | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const context = await getCloudflareContext({ async: true });
    const env = context?.env as Record<string, unknown> | undefined;
    if (!env) return null;
    const bindings: CloudflareBindings = {};
    if (env.DB && typeof env.DB === "object") bindings.db = env.DB as D1Database;
    if (env.FILES && typeof env.FILES === "object") bindings.files = env.FILES as R2Bucket;
    return bindings;
  } catch {
    // Not running on Cloudflare (plain `next start`, tests, scripts).
    return null;
  }
}

/** Cached per isolate: bindings do not change while a Worker is warm. */
export function cloudflareBindings() {
  shared.__somaschoolCloudflare ??= readBindings();
  return shared.__somaschoolCloudflare;
}

export async function cloudflareD1() {
  return (await cloudflareBindings())?.db ?? null;
}

export async function cloudflareFiles() {
  return (await cloudflareBindings())?.files ?? null;
}
