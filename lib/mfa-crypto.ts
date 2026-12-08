/**
 * At-rest protection for two-step sign-in material.
 *
 * TOTP secrets are AES-256-GCM encrypted with a key derived from
 * MFA_ENCRYPTION_KEY (same envelope as lib/quickbooks.ts, its own key so the
 * two can be rotated apart). A missing or short key THROWS: enrollment and
 * the second sign-in step fail closed rather than store a readable secret.
 *
 * Recovery codes are random (50 bits each), so a plain SHA-256 is enough to
 * make the stored value useless; only the hash is ever written.
 */
import crypto from "node:crypto";

export class MfaConfigError extends Error {
  constructor() {
    super("MFA_ENCRYPTION_KEY is not configured (need a random string of 32+ chars).");
    this.name = "MfaConfigError";
  }
}

function encryptionKey(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY?.trim();
  if (!raw || raw.length < 32) throw new MfaConfigError();
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

/** Throws MfaConfigError when the key is missing, so callers can fail early. */
export function assertMfaConfigured(): void {
  encryptionKey();
}

export function encryptMfaSecret(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptMfaSecret(value: string): string {
  const [version, iv, tag, encrypted] = value.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted) throw new Error("Invalid encrypted MFA secret");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
export const RECOVERY_CODE_COUNT = 10;

/** Ten codes shaped `xxxxx-xxxxx`, easy to read aloud and type. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    let code = "";
    for (let i = 0; i < 10; i += 1) code += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
    return `${code.slice(0, 5)}-${code.slice(5)}`;
  });
}

/** Case, spaces and the dash do not matter when a code is typed back. */
export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function hashRecoveryCode(code: string): string {
  return crypto.createHash("sha256").update(normalizeRecoveryCode(code), "utf8").digest("hex");
}
