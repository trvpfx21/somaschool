import { createRequire } from "node:module";

/**
 * Loads a Node-only module by name at call time.
 *
 * The app runs in two places: a Node server (Postgres or the JSON file) and a
 * Cloudflare Worker (D1 and R2). `pg`, `fs/promises` and `crypto`'s scrypt do
 * not exist in the Workers runtime, so the bundler must never resolve them into
 * the Worker build. A literal import would; a name handed to `createRequire`
 * cannot be seen by the bundler, and the code that calls this is only reached
 * on the Node backend.
 */
export function nodeRequire<T>(id: string): T {
  return createRequire(import.meta.url)(id) as T;
}

export function isCloudflareWorker() {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}
