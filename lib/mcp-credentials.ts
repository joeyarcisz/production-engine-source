import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

/**
 * MCP federation credential storage.
 *
 * Tenant-connected MCP servers (Frame.io, QBO, Drive, custom) carry secrets:
 * bearer tokens, OAuth access/refresh pairs, sometimes client secrets. These
 * land in `TenantMcpConnection.encryptedCredentials` as raw bytes - never
 * plaintext, never logged.
 *
 * Ciphertext layout (single Buffer column):
 *   [12 bytes IV][N bytes ciphertext][16 bytes auth tag]
 *
 * Key management: AES-256 key lives in `MCP_CREDENTIAL_KEY` env (base64-
 * encoded 32 random bytes). Rotated by re-encrypting all rows under a new
 * key in a single migration; no key-versioning today, pre-launch scale per
 * memory `feedback_security_scale.md`. If usage grows, swap to a KMS-backed
 * key without touching call sites - this module is the only place that
 * touches plaintext.
 */

let cachedKey: Buffer | null = null;

function loadKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env.MCP_CREDENTIAL_KEY;
  if (!raw) {
    throw new Error(
      "MCP_CREDENTIAL_KEY is not set. Generate one with " +
        "`node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"` " +
        "and add to your env."
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      `MCP_CREDENTIAL_KEY must decode to ${KEY_LENGTH_BYTES} bytes (got ${key.length}). ` +
        "Regenerate with the snippet in the error above."
    );
  }
  cachedKey = key;
  return key;
}

/**
 * For tests: clear the cached key so a freshly-set env var is picked up.
 * Production code never calls this.
 */
export function _resetKeyCacheForTests(): void {
  cachedKey = null;
}

export interface McpCredentials {
  /** "bearer" connections: opaque token to put in Authorization header. */
  bearerToken?: string;
  /** "oauth" connections: short-lived access token. */
  accessToken?: string;
  /** "oauth" connections: long-lived refresh token. */
  refreshToken?: string;
  /** Fine-grained permissions the OAuth provider actually granted. */
  oauthScopes?: string[];
  /** OAuth client id (when the provider needs per-tenant clients). */
  clientId?: string;
  /** OAuth client secret. */
  clientSecret?: string;
  /** Arbitrary extra fields per provider (e.g. Frame.io account id). */
  extra?: Record<string, string>;
}

export function encryptCredentials(
  plaintext: McpCredentials,
): Uint8Array<ArrayBuffer> {
  const key = loadKey();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const json = Buffer.from(JSON.stringify(plaintext), "utf8");
  const encrypted = Buffer.concat([cipher.update(json), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Copy into a freshly-allocated Uint8Array<ArrayBuffer>. Prisma's `Bytes`
  // type expects ArrayBuffer-backed bytes (not ArrayBufferLike), which is
  // what `new Uint8Array(byteLength)` guarantees.
  const combined = Buffer.concat([iv, encrypted, tag]);
  const out = new Uint8Array(combined.byteLength);
  out.set(combined);
  return out;
}

export function decryptCredentials(ciphertext: Uint8Array): McpCredentials {
  const key = loadKey();
  if (ciphertext.length < IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Ciphertext too short to contain IV + tag");
  }
  const buf = Buffer.from(
    ciphertext.buffer,
    ciphertext.byteOffset,
    ciphertext.byteLength,
  );
  const iv = buf.subarray(0, IV_LENGTH_BYTES);
  const tag = buf.subarray(buf.length - AUTH_TAG_LENGTH_BYTES);
  const encrypted = buf.subarray(
    IV_LENGTH_BYTES,
    buf.length - AUTH_TAG_LENGTH_BYTES,
  );
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8")) as McpCredentials;
}
