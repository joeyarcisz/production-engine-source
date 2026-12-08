/**
 * Native login (owner decision 2026-07-09: no Clerk). Verifies the email +
 * password against AuthUser (scrypt, timing-safe), resolves the user's
 * workspace through their Membership rows, and sets the signed pe_session
 * cookie. A user with two-step sign-in on gets a signed challenge instead of
 * a cookie; /api/auth/login/verify finishes the sign-in. Every failure returns the same generic 401 so the endpoint never
 * confirms whether an email exists.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/session-auth";
import { NO_WORKSPACE, firstWorkspaceId, signedInResponse } from "@/lib/session-login";
import { isMfaEnabled } from "@/lib/mfa";
import { signMfaChallenge } from "@/lib/mfa-challenge";
import { logError } from "@/lib/logger";
import {
  clearLoginFailures,
  isLoginLocked,
  recordLoginFailure,
} from "@/lib/login-throttle";

const GENERIC_FAIL = { error: "Email or password is incorrect." };

/**
 * Two layers. The hard, cross-instance limit is the persistent per-email
 * lockout in lib/login-throttle.ts (10 failures in 15 minutes locks the email
 * for 15 minutes, answered with the same generic error as a wrong password).
 * This per-instance map is the second layer: a speed bump keyed on BOTH the
 * email and the caller IP, plus a coarser per-IP bucket, so a single IP
 * spraying many emails is also slowed.
 */
const WINDOW_MS = 10 * 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

/** Bump a keyed bucket; true once it exceeds `limit` inside the window. */
function bump(key: string, limit: number): boolean {
  const now = Date.now();
  // Opportunistic sweep so the map cannot grow unbounded.
  if (attempts.size > 5000) {
    for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k);
  }
  const slot = attempts.get(key);
  if (!slot || slot.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  slot.count += 1;
  return slot.count > limit;
}

function throttled(email: string, ip: string): boolean {
  // 20 tries per (ip,email); 100 per ip across all emails (spray guard).
  const perPair = bump(`e:${email}|${ip}`, 20);
  const perIp = bump(`ip:${ip}`, 100);
  return perPair || perIp;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      email?: unknown;
      password?: unknown;
    } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || !password) {
      return NextResponse.json(GENERIC_FAIL, { status: 401 });
    }
    if (throttled(email, clientIp(request))) {
      return NextResponse.json(
        { error: "Too many attempts. Try again in a few minutes." },
        { status: 429 }
      );
    }

    if (await isLoginLocked(email)) {
      // Same answer and comparable time as a wrong password, so a lock cannot
      // be told apart from a bad guess (or used to confirm an account).
      await hashPassword("timing-equalizer-throwaway").catch(() => {});
      return NextResponse.json(GENERIC_FAIL, { status: 401 });
    }

    const user = await prisma.authUser.findUnique({ where: { email } });
    if (!user) {
      // Burn comparable time so a missing email is indistinguishable. The
      // failure is counted too, so a lock never reveals whether it exists.
      await hashPassword("timing-equalizer-throwaway").catch(() => {});
      await recordLoginFailure(email);
      return NextResponse.json(GENERIC_FAIL, { status: 401 });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      await recordLoginFailure(email);
      return NextResponse.json(GENERIC_FAIL, { status: 401 });
    }
    await clearLoginFailures(email);

    const tenantId = await firstWorkspaceId(user.id);
    if (!tenantId) {
      return NextResponse.json(NO_WORKSPACE, { status: 403 });
    }

    // Two-step sign-in: the password alone issues nothing. The caller gets a
    // 5-minute signed challenge and must present it with an app code (or a
    // recovery code) at /api/auth/login/verify, which issues the session.
    if (await isMfaEnabled(user.id)) {
      return NextResponse.json({
        mfaRequired: true,
        challenge: signMfaChallenge(user.id, user.tokenVersion),
      });
    }

    return await signedInResponse(user, tenantId, request);
  } catch (error) {
    logError({ route: "POST /api/auth/login" }, error);
    return NextResponse.json({ error: "Sign-in failed. Try again." }, { status: 500 });
  }
}
