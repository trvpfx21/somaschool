import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";

/**
 * Digital Library file storage
 * ----------------------------
 * Documents live outside the JSON store and outside `public/`: a library file
 * is never served by the static asset handler, and its name is a random key, so
 * there is no URL a person could guess. The only way to read one is the
 * permission-checked download route.
 */
const ROOT = path.join(process.cwd(), ".data", "library");

const SAFE_KEY = /^[a-z0-9][a-z0-9_-]*\.[a-z0-9]{2,8}$/i;

export function isSafeLibraryKey(key: string) {
  return SAFE_KEY.test(key);
}

function resolvePath(schoolId: string, key: string) {
  if (!isSafeLibraryKey(key)) throw new Error("Invalid library storage key.");
  const safeSchool = schoolId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(ROOT, safeSchool, key);
}

export async function saveLibraryFile(schoolId: string, key: string, bytes: Buffer) {
  const target = resolvePath(schoolId, key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  return key;
}

export async function readLibraryFile(schoolId: string, key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolvePath(schoolId, key));
  } catch {
    return null;
  }
}

export async function deleteLibraryFile(schoolId: string, key: string) {
  try {
    await unlink(resolvePath(schoolId, key));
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
