/**
 * Copies `.data/authoritative-store.json` into Postgres.
 *
 * Usage:
 *   DATABASE_URL=postgres://user:pass@host:5432/somaschool npm run db:import
 *   DATABASE_URL=... npm run db:import -- --file path/to/store.json --overwrite
 *
 * Importing is idempotent: documents are upserted by (collection, id), so
 * running it twice leaves the same rows. It refuses to touch a database that
 * already holds documents unless `--overwrite` is passed, so a live database
 * cannot be replaced by accident.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const TABLE = "somaschool_documents";
const BATCH = 25;

const args = process.argv.slice(2);
const fileFlag = args.indexOf("--file");
const file = fileFlag >= 0 ? args[fileFlag + 1] : path.join(process.cwd(), ".data", "authoritative-store.json");
const overwrite = args.includes("--overwrite");

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL to the target Postgres database, e.g.");
  console.error("  DATABASE_URL=postgres://postgres:secret@localhost:5432/somaschool npm run db:import");
  process.exit(1);
}

const raw = await readFile(file, "utf8").catch((error) => {
  console.error(`Cannot read ${file}: ${error.message}`);
  process.exit(1);
});

let store;
try {
  store = JSON.parse(raw);
} catch (error) {
  console.error(`${file} is not valid JSON: ${error.message}`);
  process.exit(1);
}

/** Every document as a (collection, id, json) row — the store's own shape. */
function rowsOf(data) {
  const rows = [];
  for (const user of data.users ?? []) rows.push(["users", user.id, JSON.stringify(user)]);
  for (const [id, school] of Object.entries(data.schools ?? {})) {
    rows.push(["schools", id, JSON.stringify(school)]);
  }
  for (const session of data.sessions ?? []) {
    rows.push(["sessions", session.token, JSON.stringify(session)]);
  }
  return rows.filter(([collection, id, doc]) => collection && id && doc);
}

const rows = rowsOf(store);
if (!rows.length) {
  console.error(`${file} holds no users, schools or sessions — nothing to import.`);
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: url });
const client = await pool.connect();

try {
  await client.query("BEGIN");
  await client.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    collection text NOT NULL,
    id text NOT NULL,
    doc jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (collection, id)
  )`);
  // One importer at a time; the app takes the same key before each write.
  await client.query("SELECT pg_advisory_xact_lock($1)", [8415223]);

  const { rows: existing } = await client.query(`SELECT count(*)::int AS count FROM ${TABLE}`);
  if (existing[0].count > 0 && !overwrite) {
    await client.query("ROLLBACK");
    console.error(
      `The target database already holds ${existing[0].count} documents. ` +
        "Re-run with --overwrite to replace matching ids (and add anything new).",
    );
    process.exitCode = 1;
  } else {
    for (let start = 0; start < rows.length; start += BATCH) {
      const batch = rows.slice(start, start + BATCH);
      await client.query(
        `INSERT INTO ${TABLE} (collection, id, doc)
         SELECT c, i, d::jsonb FROM unnest($1::text[], $2::text[], $3::text[]) AS t(c, i, d)
         ON CONFLICT (collection, id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`,
        [batch.map((r) => r[0]), batch.map((r) => r[1]), batch.map((r) => r[2])],
      );
    }
    await client.query("COMMIT");

    const { rows: totals } = await client.query(
      `SELECT collection, count(*)::int AS count FROM ${TABLE} GROUP BY collection ORDER BY collection`,
    );
    const counted = Object.fromEntries(totals.map((row) => [row.collection, row.count]));
    console.log(`Imported ${rows.length} documents from ${file}`);
    console.log(
      `Database now holds ${counted.users ?? 0} users, ${counted.schools ?? 0} schools, ` +
        `${counted.sessions ?? 0} sessions.`,
    );
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(`Import failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
