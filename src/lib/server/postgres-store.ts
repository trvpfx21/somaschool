import type { Pool, PoolClient } from "pg";
import type { SchoolState, UserAccount } from "@/lib/domain/types";
import { nodeRequire } from "./node-runtime";
import {
  emptyStore,
  normalizeStore,
  type GlobalStore,
  type StoredSession,
} from "./store-shape";

type PgDriver = typeof import("pg");

/**
 * `pg` only exists on Node. Loading it by name keeps it out of the Cloudflare
 * Worker bundle, where this module is still reachable but never selected.
 */
let driverModule: PgDriver | null = null;
function driver() {
  driverModule ??= nodeRequire<PgDriver>("pg");
  return driverModule;
}

const DEFAULT_TABLE = "somaschool_documents";

/**
 * Arbitrary but fixed: every app process must pick the same key, otherwise the
 * lock protects nothing. Changing it would let old and new processes write
 * past each other during a rolling deploy.
 */
const LOCK_KEY = 8_415_223;

const SEPARATOR = "\u0000";

export interface PostgresStoreOptions {
  /** Connection pool to use; defaults to one shared pool built from DATABASE_URL. */
  pool?: Pool;
  /** Table holding the documents. Tests point this at a throwaway table. */
  table?: string;
}

function resolveTable(name?: string): string {
  const table = name ?? DEFAULT_TABLE;
  // Interpolated into SQL, so it must only ever be an identifier we chose.
  if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new Error(`Invalid store table name: ${table}`);
  return table;
}

function schemaSql(table: string) {
  return `CREATE TABLE IF NOT EXISTS ${table} (
    collection text NOT NULL,
    id text NOT NULL,
    doc jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (collection, id)
  )`;
}

const shared = globalThis as typeof globalThis & { __somaschoolPgPool?: Pool };

function defaultPool(): Pool {
  if (!shared.__somaschoolPgPool) {
    const { Pool: PgPool } = driver();
    shared.__somaschoolPgPool = new PgPool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.SOMASCHOOL_PG_POOL ?? 10),
    });
  }
  return shared.__somaschoolPgPool;
}

/** The process-wide pool built from DATABASE_URL, shared with other stores. */
export function getPostgresPool(): Pool {
  return defaultPool();
}

async function loadStore(client: PoolClient, table: string): Promise<GlobalStore> {
  const { rows } = await client.query<{ collection: string; id: string; doc: unknown }>(
    `SELECT collection, id, doc FROM ${table} ORDER BY collection, id`,
  );
  const store = emptyStore();
  for (const row of rows) {
    if (row.collection === "users") store.users.push(row.doc as UserAccount);
    else if (row.collection === "schools") store.schools[row.id] = row.doc as SchoolState;
    else if (row.collection === "sessions") store.sessions.push(row.doc as StoredSession);
  }
  return normalizeStore(store);
}

function splitKey(key: string): [string, string] {
  const at = key.indexOf(SEPARATOR);
  return [key.slice(0, at), key.slice(at + 1)];
}

/**
 * Every document keyed and serialized, so a write can upsert only what the
 * caller actually changed instead of rewriting the whole database on each
 * request (the file store's approach, tolerable for one file, wasteful here).
 */
function snapshot(store: GlobalStore): Map<string, string> {
  const rows = new Map<string, string>();
  for (const user of store.users) rows.set(`users${SEPARATOR}${user.id}`, JSON.stringify(user));
  for (const [id, school] of Object.entries(store.schools)) {
    rows.set(`schools${SEPARATOR}${id}`, JSON.stringify(school));
  }
  for (const session of store.sessions) {
    rows.set(`sessions${SEPARATOR}${session.token}`, JSON.stringify(session));
  }
  return rows;
}

async function persistDiff(
  client: PoolClient,
  table: string,
  before: Map<string, string>,
  store: GlobalStore,
) {
  const after = snapshot(store);

  const upserts: [string, string, string][] = [];
  for (const [key, doc] of after) {
    if (before.get(key) === doc) continue;
    const [collection, id] = splitKey(key);
    upserts.push([collection, id, doc]);
  }

  const removals: [string, string][] = [];
  for (const key of before.keys()) {
    if (after.has(key)) continue;
    removals.push(splitKey(key));
  }

  if (upserts.length) {
    await client.query(
      `INSERT INTO ${table} (collection, id, doc)
       SELECT c, i, d::jsonb FROM unnest($1::text[], $2::text[], $3::text[]) AS t(c, i, d)
       ON CONFLICT (collection, id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`,
      [upserts.map((row) => row[0]), upserts.map((row) => row[1]), upserts.map((row) => row[2])],
    );
  }

  if (removals.length) {
    await client.query(
      `DELETE FROM ${table}
       WHERE (collection, id) IN (SELECT c, i FROM unnest($1::text[], $2::text[]) AS t(c, i))`,
      [removals.map((row) => row[0]), removals.map((row) => row[1])],
    );
  }
}

/**
 * Postgres-backed implementation of the store interface. Any number of app
 * processes can share one database: reads see every other process's committed
 * writes, and read-modify-write cycles are serialized by a transaction-scoped
 * advisory lock so two servers can never clobber each other's changes.
 */
export function createPostgresStore(options: PostgresStoreOptions = {}) {
  const pool = options.pool ?? defaultPool();
  const table = resolveTable(options.table);
  let schemaReady = false;

  async function withStore<T>(fn: (store: GlobalStore) => Promise<T> | T): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // The interface hands out the whole store and expects the write-back to
      // land atomically — exactly one writer at a time, across all processes.
      await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
      if (!schemaReady) {
        await client.query(schemaSql(table));
        schemaReady = true;
      }
      const store = await loadStore(client, table);
      const before = snapshot(store);
      const result = await fn(store);
      await persistDiff(client, table, before, store);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  return { withStore };
}
