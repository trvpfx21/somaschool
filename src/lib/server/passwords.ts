import { nodeRequire } from "./node-runtime";

/**
 * Password hashing that works on both runtimes this app targets.
 *
 * The original implementation used scrypt from Node's `crypto`, which the
 * Cloudflare Workers runtime does not implement. PBKDF2 through Web Crypto
 * (`crypto.subtle`) is available in Node 18+ and in Workers, so the same hash
 * is produced and checked in both places. Hashes are stored as
 *
 *   pbkdf2:<iterations>:<salt hex>:<derived key hex>
 *
 * The previous scrypt format (`<salt>:<hash>`) is still verified on Node so a
 * database written before this change keeps working; Workers simply refuse
 * those (scrypt is unavailable) and the account has to reset its password.
 */
const ITERATIONS = 100_000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

function toHex(bytes: Uint8Array) {
  let out = "";
  for (let index = 0; index < bytes.length; index += 1) {
    out += bytes[index].toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string) {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
}

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as BufferSource, iterations },
    key,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derive(password, salt, ITERATIONS);
  return `pbkdf2:${ITERATIONS}:${toHex(salt)}:${toHex(derived)}`;
}

/**
 * A URL-safe random secret, used for the temporary passwords handed to staff
 * and student accounts. Web Crypto again, so it works on both runtimes.
 */
export function randomToken(bytes = 9) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (let index = 0; index < raw.length; index += 1) binary += String.fromCharCode(raw[index]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The pre-PBKDF2 format, verified only where Node's scrypt exists. */
async function verifyLegacyScrypt(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  try {
    const { scrypt, timingSafeEqual } = nodeRequire<typeof import("crypto")>("crypto");
    const derived = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, (error, result) => (error ? reject(error) : resolve(result)));
    });
    const original = Buffer.from(hash, "hex");
    if (original.length !== derived.length) return false;
    return timingSafeEqual(original, derived);
  } catch {
    return false;
  }
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, iterations, saltHex, hashHex, ...rest] = stored.split(":");
  if (scheme === "pbkdf2" && !rest.length) {
    const rounds = Number(iterations);
    const salt = saltHex && fromHex(saltHex);
    const expected = hashHex && fromHex(hashHex);
    // Never let a corrupted record downgrade into a weaker check.
    if (!Number.isInteger(rounds) || rounds < 10_000 || !salt || !expected) return false;
    const derived = await derive(password, salt, rounds);
    return constantTimeEqual(expected, derived);
  }
  return verifyLegacyScrypt(password, stored);
}
