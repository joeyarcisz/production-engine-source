/**
 * Password hashing for native auth (owner decision 2026-07-09: no Clerk).
 * scrypt (node:crypto), per-user random salt, timing-safe comparison, Node
 * runtime only. Session tokens live in lib/session-token.ts (Web Crypto,
 * Edge-safe); the re-exports below keep one import surface for Node callers.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

export {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  getSessionSecret,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "./session-token";

function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, options, (err, key) =>
      err ? reject(err) : resolve(key)
    );
  });
}

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

/** Format: scrypt$N$r$p$<salt b64>$<hash b64>, self-describing for upgrades. */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  const { N, r, p } = SCRYPT_PARAMS;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, nStr, rStr, pStr, saltB64, hashB64] = stored.split("$");
    if (scheme !== "scrypt") return false;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    // Defensive: a malformed stored hash with an empty digest must never
    // compare equal to a zero-length derived key.
    if (expected.length === 0) return false;
    const actual = await scrypt(password, salt, expected.length, {
      N: Number(nStr),
      r: Number(rStr),
      p: Number(pStr),
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
