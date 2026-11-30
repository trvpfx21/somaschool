import type { SchoolState, UserAccount } from "@/lib/domain/types";
import type { D1Database, D1PreparedStatement } from "./cloudflare";
import { emptyStore, normalizeStore, type GlobalStore, type StoredSession } from "./store-shape";

/**
 * D1 (SQLite) backend for the Cloudflare deployment.
 *
 * Same contract as the Postgres store: `withStore` loads the whole world, hands
 * it to the caller, and writes the change back before resolving. Documents are
 * one row each, so a write touches only the records that actually changed.
 *
 * D1 has no advisory locks, so writers are serialized with an optimistic
 * version stamp instead: each write is one atomic batch whose first statement
 * bumps `somaschool_meta.version` only if it still equals the version that was
 * read, and whose second statement fails the batch (D1 rolls a failed batch
 * back) when the bump did not happen. A writer that loses the race re-reads and
 * re-applies, so two instances of the app can share one database safely.
 */
const DOCUMENTS = "somaschool_documents";
const META = "somaschool_meta";
const SEPARATOR = "\u0000";
const MAX_ATTEMPTS = 10;

// One statement per line: D1's `exec` runs newline-separated statements, so a
// multi-line CREATE would be cut in half. These go through a batch instead.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${DOCUMENTS} (collection TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (collection, id))`,
  `CREATE TABLE IF NOT EXISTS ${META} (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `INSERT INTO ${META} (id, version) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`,
];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function splitKey(key: string): [string, string] {
  const at = key.indexOf(SEPARATOR);
  return [key.slice(0, at), key.slice(at + 1)];
}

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

async function load(db: D1Database): Promise<{ store: GlobalStore; version: number }> {
  const documents = await db.prepare(`SELECT collection, id, doc FROM ${DOCUMENTS}`).all<{
    collection: string;
    id: string;
    doc: string;
  }>();
  const meta = await db.prepare(`SELECT version FROM ${META} WHERE id = 1`).first<{ version: number }>();

  const store = emptyStore();
  for (const row of documents.results ?? []) {
    let doc: unknown;
    try {
      doc = JSON.parse(row.doc);
    } catch {
      continue;
    }
    if (row.collection === "users") store.users.push(doc as UserAccount);
    else if (row.collection === "schools") store.schools[row.id] = doc as SchoolState;
    else if (row.collection === "sessions") store.sessions.push(doc as StoredSession);
  }
  return { store: normalizeStore(store), version: meta?.version ?? 0 };
}

async function persist(
  db: D1Database,
  before: Map<string, string>,
  store: GlobalStore,
  version: number,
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
  if (!upserts.length && !removals.length) return;

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    db.prepare(`UPDATE ${META} SET version = version + 1, updated_at = ? WHERE id = 1 AND version = ?`).bind(
      now,
      version,
    ),
    // Guard: only succeeds when the bump above did NOT happen (the version is
    // still the one this writer read). Inserting NULL into `version` violates
    // NOT NULL, which aborts and rolls back the whole batch.
    db
      .prepare(
        `INSERT INTO ${META} (id, version, updated_at)
         SELECT 1, NULL, ?
         WHERE COALESCE((SELECT version FROM ${META} WHERE id = 1), -1) <> ?`,
      )
      .bind(now, version + 1),
  ];

  for (const [collection, id, doc] of upserts) {
    statements.push(
      db
        .prepare(
          `INSERT INTO ${DOCUMENTS} (collection, id, doc) VALUES (?, ?, ?)
           ON CONFLICT (collection, id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at`,
        )
        .bind(collection, id, doc),
    );
  }
  for (const [collection, id] of removals) {
    statements.push(
      db.prepare(`DELETE FROM ${DOCUMENTS} WHERE collection = ? AND id = ?`).bind(collection, id),
    );
  }

  await db.batch(statements);
}

export function createD1Store(db: D1Database) {
  let schema: Promise<void> | null = null;
  function ensureSchema() {
    schema ??= db
      .batch(SCHEMA.map((statement) => db.prepare(statement)))
      .then(() => undefined)
      .catch((error) => {
        schema = null;
        throw error;
      });
    return schema;
  }

  async function withStore<T>(fn: (store: GlobalStore) => Promise<T> | T): Promise<T> {
    await ensureSchema();
    for (let attempt = 0; ; attempt += 1) {
      const { store, version } = await load(db);
      const before = snapshot(store);
      const result = await fn(store);
      try {
        await persist(db, before, store, version);
        return result;
      } catch (error) {
        if (attempt + 1 >= MAX_ATTEMPTS) throw error;
        // Another instance committed first; re-read and re-apply its change.
        await sleep(10 + Math.floor(Math.random() * 30) * (attempt + 1));
      }
    }
  }

  return { withStore };
}
