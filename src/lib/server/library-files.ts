import { cloudflareFiles } from "./cloudflare";
import { nodeRequire } from "./node-runtime";
import { getPostgresPool } from "./postgres-store";

/**
 * Digital Library file storage
 * ----------------------------
 * Documents live outside the store and outside `public/`: a library file is
 * never served by the static asset handler, and its name is a random key, so
 * there is no URL a person could guess. The only way to read one is the
 * permission-checked download route.
 *
 * Backends, in the order they are tried:
 *  - Cloudflare R2 (`FILES` binding) in the deployed app, so every isolate can
 *    serve every upload.
 *  - Postgres (`somaschool_library_files`) when DATABASE_URL is set, next to
 *    the metadata that refers to it.
 *  - `.data/library` on disk for a local checkout, where only the writing
 *    process can find them.
 */
type FsPromises = typeof import("fs/promises");
type NodePath = typeof import("path");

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

function diskRoot() {
  return nodePath().join(process.cwd(), ".data", "library");
}

const SAFE_KEY = /^[a-z0-9][a-z0-9_-]*\.[a-z0-9]{2,8}$/i;

export function isSafeLibraryKey(key: string) {
  return SAFE_KEY.test(key);
}

function safeSchool(schoolId: string) {
  return schoolId.replace(/[^a-zA-Z0-9_-]/g, "");
}

function resolvePath(schoolId: string, key: string) {
  if (!isSafeLibraryKey(key)) throw new Error("Invalid library storage key.");
  return nodePath().join(diskRoot(), safeSchool(schoolId), key);
}

function objectKey(schoolId: string, key: string) {
  return `${safeSchool(schoolId)}/${key}`;
}

function usingPostgres() {
  return Boolean(process.env.DATABASE_URL);
}

let tableReady: Promise<void> | null = null;

function ensureTable() {
  tableReady ??= getPostgresPool()
    .query(
      `CREATE TABLE IF NOT EXISTS somaschool_library_files (
        school_id text NOT NULL,
        storage_key text NOT NULL,
        bytes bytea NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (school_id, storage_key)
      )`,
    )
    .then(() => undefined)
    .catch((error) => {
      tableReady = null;
      throw error;
    });
  return tableReady;
}

export async function saveLibraryFile(schoolId: string, key: string, bytes: Buffer) {
  // Validates the key before anything is written, whatever the backend.
  if (!isSafeLibraryKey(key)) throw new Error("Invalid library storage key.");

  const bucket = await cloudflareFiles();
  if (bucket) {
    await bucket.put(objectKey(schoolId, key), bytes);
    return key;
  }

  if (usingPostgres()) {
    await ensureTable();
    await getPostgresPool().query(
      `INSERT INTO somaschool_library_files (school_id, storage_key, bytes)
       VALUES ($1, $2, $3)
       ON CONFLICT (school_id, storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, updated_at = now()`,
      [schoolId, key, bytes],
    );
    return key;
  }

  const target = resolvePath(schoolId, key);
  await fs().mkdir(nodePath().dirname(target), { recursive: true });
  await fs().writeFile(target, bytes);
  return key;
}

export async function readLibraryFile(schoolId: string, key: string): Promise<Buffer | null> {
  if (!isSafeLibraryKey(key)) return null;

  const bucket = await cloudflareFiles();
  if (bucket) {
    const object = await bucket.get(objectKey(schoolId, key));
    return object ? Buffer.from(await object.arrayBuffer()) : null;
  }

  if (usingPostgres()) {
    await ensureTable();
    const { rows } = await getPostgresPool().query<{ bytes: Buffer }>(
      `SELECT bytes FROM somaschool_library_files WHERE school_id = $1 AND storage_key = $2`,
      [schoolId, key],
    );
    if (rows[0]) return rows[0].bytes;
    // Files uploaded before the switch to Postgres are still on disk.
  }
  try {
    return await fs().readFile(resolvePath(schoolId, key));
  } catch {
    return null;
  }
}

export async function deleteLibraryFile(schoolId: string, key: string) {
  if (!isSafeLibraryKey(key)) return;

  const bucket = await cloudflareFiles();
  if (bucket) {
    await bucket.delete(objectKey(schoolId, key));
    return;
  }

  if (usingPostgres()) {
    await ensureTable();
    await getPostgresPool().query(
      `DELETE FROM somaschool_library_files WHERE school_id = $1 AND storage_key = $2`,
      [schoolId, key],
    );
  }
  try {
    await fs().unlink(resolvePath(schoolId, key));
  } catch {
    // Already gone (or never written) — the metadata removal still stands.
  }
}

/** Extension for a stored key, derived from the validated content type. */
export function extensionForContentType(contentType: string) {
  if (contentType === "application/pdf") return "pdf";
  if (contentType === "image/png") return "png";
  if (contentType === "image/jpeg") return "jpg";
  return "bin";
}

/**
 * The browser reports a content type, but that is just a claim. Check the first
 * bytes so an executable renamed to `.pdf` is rejected before it is stored.
 */
export function sniffContentType(bytes: Buffer): string | null {
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  return null;
}
