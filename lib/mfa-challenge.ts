/**
 * The short-lived signed challenge between a correct password and the second
 * sign-in step. It says "this user passed the password check at epoch tv" and
 * nothing else: it is not a session and is never accepted as one.
 *
 * Format mfa1.<base64url payload>.<base64url HMAC-SHA256>. The HMAC input is
 * domain-separated ("pe-mfa-challenge|mfa1.<body>") and the payload carries a
 * `purpose`, so a challenge can never verify as a pe_session token (v1.) or
 * the other way round, even though both use SESSION_SECRET.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { getSessionSecret } from "./session-token";

export const MFA_CHALLENGE_TTL_SECONDS = 5 * 60;

export interface MfaChallenge {
  purpose: "mfa-login";
  uid: string;
  /** AuthUser.tokenVersion at the password check; a password change voids it. */
  tv: number;
  exp: number;
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(`pe-mfa-challenge|mfa1.${body}`).digest("base64url");
}

export function signMfaChallenge(
  uid: string,
  tv: number,
  nowSeconds = Math.floor(Date.now() / 1000),
  secret = getSessionSecret(),
): string {
  const payload: MfaChallenge = { purpose: "mfa-login", uid, tv, exp: nowSeconds + MFA_CHALLENGE_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `mfa1.${body}.${sign(body, secret)}`;
}

export function verifyMfaChallenge(
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  secret = getSessionSecret(),
): MfaChallenge | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "mfa1") return null;
    const [, body, sig] = parts;
    const expected = Buffer.from(sign(body, secret));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as MfaChallenge;
    if (
      payload.purpose !== "mfa-login" ||
      typeof payload.uid !== "string" ||
      typeof payload.tv !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSeconds
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
