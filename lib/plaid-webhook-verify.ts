/**
 * Verifies a Plaid webhook the way Plaid documents it: the Plaid-Verification
 * header is a JWT signed ES256 by a key fetched from
 * /webhook_verification_key/get by its `kid`; its `iat` must be recent; and
 * its `request_body_sha256` must equal the SHA-256 of the raw body. Anything
 * that cannot be checked is a failure: this fails closed.
 */
import { createHash, createPublicKey, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";

/** Plaid's guidance: reject a token issued more than five minutes ago. */
export const PLAID_WEBHOOK_MAX_AGE_SECONDS = 5 * 60;

export type PlaidVerificationKey = JsonWebKey & {
  kid?: string;
  alg?: string;
  expired_at?: number | null;
};

export type VerifyResult = { ok: true } | { ok: false; reason: string };

function b64urlJson(part: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function sameHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function verifyPlaidWebhook(input: {
  rawBody: string;
  token: string | null;
  getKey: (kid: string) => Promise<PlaidVerificationKey | null>;
  nowSeconds?: number;
}): Promise<VerifyResult> {
  const token = input.token?.trim();
  if (!token) return { ok: false, reason: "missing Plaid-Verification header" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed token" };
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = b64urlJson(headerPart);
  if (!header || header.alg !== "ES256") return { ok: false, reason: "token is not ES256" };
  const kid = typeof header.kid === "string" ? header.kid : "";
  if (!kid) return { ok: false, reason: "token has no key id" };

  let key: PlaidVerificationKey | null;
  try {
    key = await input.getKey(kid);
  } catch {
    return { ok: false, reason: "verification key could not be fetched" };
  }
  if (!key) return { ok: false, reason: "unknown key id" };
  if (key.expired_at) return { ok: false, reason: "verification key has expired" };
  if (key.kty !== "EC" || key.crv !== "P-256") return { ok: false, reason: "verification key is not P-256" };

  let valid = false;
  try {
    const publicKey = createPublicKey({ key: { kty: key.kty, crv: key.crv, x: key.x, y: key.y }, format: "jwk" });
    valid = verify(
      "sha256",
      Buffer.from(`${headerPart}.${payloadPart}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signaturePart, "base64url"),
    );
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: "bad signature" };

  const payload = b64urlJson(payloadPart);
  if (!payload) return { ok: false, reason: "malformed payload" };
  const iat = typeof payload.iat === "number" ? payload.iat : NaN;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(iat) || now - iat > PLAID_WEBHOOK_MAX_AGE_SECONDS || iat - now > 60) {
    return { ok: false, reason: "token is stale" };
  }
  const claimed = typeof payload.request_body_sha256 === "string" ? payload.request_body_sha256 : "";
  const actual = createHash("sha256").update(input.rawBody, "utf8").digest("hex");
  if (!claimed || !sameHex(claimed.toLowerCase(), actual)) return { ok: false, reason: "body hash mismatch" };
  return { ok: true };
}

const keyCache = new Map<string, PlaidVerificationKey>();

/**
 * A caching key getter over Plaid's /webhook_verification_key/get. Keys are
 * cached by kid; an expired key is refetched so a rotation is noticed.
 */
export function cachedKeyGetter(
  fetchKey: (kid: string) => Promise<PlaidVerificationKey | null>,
): (kid: string) => Promise<PlaidVerificationKey | null> {
  return async (kid) => {
    const cached = keyCache.get(kid);
    if (cached && !cached.expired_at) return cached;
    const key = await fetchKey(kid);
    if (key) keyCache.set(kid, key);
    return key;
  };
}
