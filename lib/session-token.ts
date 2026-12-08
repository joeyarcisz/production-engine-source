/**
 * Session tokens, HMAC-SHA256 over a JSON payload via Web Crypto ONLY, so
 * the same sign/verify code runs in Node route handlers AND in the Edge
 * middleware (proxy.ts, which cannot import node:crypto). Format:
 * v1.<base64url payload>.<base64url signature>.
 *
 * The token carries { sid, uid, tid, email, tv, iat, exp }: the UserSession
 * row id, the AuthUser id, the ACTIVE tenant id, the session-epoch
 * (tokenVersion), and expiry. Possession of a valid token is NOT enough to
 * touch tenant data: lib/app-auth.ts re-verifies on every request that a
 * Membership row exists for (tid, uid) before entering the tenant scope.
 *
 * `sid` is what makes a single session revocable. A signed token is otherwise
 * stateless, so the only way to cut someone off used to be raising
 * `tokenVersion`, which ends every session that person has anywhere, really
 * a password-change tool, not a revoke button. The id points at a UserSession
 * row; lib/app-auth.ts refuses the token when that row is missing, revoked,
 * or expired, so revocation takes effect on the very next request.
 *
 * `sid` is REQUIRED. A token minted before the session registry existed has
 * no row behind it and therefore cannot be revoked, so it is rejected here
 * rather than grandfathered: a revocation system with a bypass is not one.
 * The practical effect is that everyone signs in once more after this ships.
 * Rejection happens on shape, not on a database read, so the Edge middleware
 * enforces it too.
 */

export const SESSION_COOKIE = "pe_session";
/** 30 days. */
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionPayload {
  /** UserSession row id, the handle an owner revokes. */
  sid: string;
  /** AuthUser id. */
  uid: string;
  /** Active tenant id. */
  tid: string;
  email: string;
  /** Session epoch (AuthUser.tokenVersion at issue time). */
  tv: number;
  iat: number;
  exp: number;
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_SECRET is not configured (need a random string of 32+ chars)."
    );
  }
  return secret;
}


function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp">,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  const full: SessionPayload = {
    ...payload,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS,
  };
  const body = base64url(new TextEncoder().encode(JSON.stringify(full)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v1.${body}`));
  return `v1.${body}.${base64url(new Uint8Array(sig))}`;
}

/** Returns the payload for a valid, unexpired token; null for anything else. */
export async function verifySessionToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<SessionPayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") return null;
    const [, body, sig] = parts;
    const key = await hmacKey(secret);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64url(sig).buffer as ArrayBuffer,
      new TextEncoder().encode(`v1.${body}`)
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as SessionPayload;
    if (
      // No sid → no UserSession row → not revocable. Fail closed; see the
      // module note. This runs in Edge middleware too, so a legacy cookie is
      // turned away before it ever reaches a route.
      typeof payload.sid !== "string" ||
      payload.sid.length === 0 ||
      typeof payload.uid !== "string" ||
      typeof payload.tid !== "string" ||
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
