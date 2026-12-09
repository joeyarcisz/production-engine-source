import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findMembershipTenantIds } from "@/lib/auth-login";
import { hashResetToken } from "@/lib/password-recovery";
import { isMfaEnabled } from "@/lib/mfa";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  hashPassword,
} from "@/lib/session-auth";
import { issueSession } from "@/lib/session-registry";
import { logError } from "@/lib/logger";
import { secureCookies } from "@/lib/cookie-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const guard = await rateLimitGuard(RATE_LIMITS.setPassword);
  if (guard.blocked) return guard.response;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      token?: unknown;
      password?: unknown;
    };
    const token = typeof body.token === "string" ? body.token : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!token || password.length < 8) {
      return NextResponse.json(
        { error: "This link is invalid or the password is too short." },
        { status: 400 },
      );
    }

    const passwordHash = await hashPassword(password);
    const tokenHash = hashResetToken(token);
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.passwordResetToken.findUnique({
        where: { tokenHash },
        select: { userId: true, usedAt: true, expiresAt: true },
      });
      if (!row || row.usedAt || row.expiresAt <= new Date()) return null;
      const consumed = await tx.passwordResetToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1) return null;
      return tx.authUser.update({
        where: { id: row.userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
        select: { id: true, email: true, tokenVersion: true },
      });
    });
    if (!updated) {
      return NextResponse.json(
        { error: "This link is invalid or expired." },
        { status: 400 },
      );
    }

    // A reset link proves control of the inbox, nothing more. An account with
    // two-step sign-in on must still pass the authenticator code, so the reset
    // sets the password and stops there: the user signs in through
    // /api/auth/login, which is the one route that asks for the code. Issuing a
    // session here would let anyone who can read the mailbox skip the second
    // factor entirely.
    if (await isMfaEnabled(updated.id)) {
      return NextResponse.json({ ok: true, redirect: "/sign-in?reset=mfa" });
    }

    const tenantIds = await findMembershipTenantIds(updated.id);
    if (!tenantIds.length) {
      return NextResponse.json({ ok: true, redirect: "/sign-in" });
    }
    // The tokenVersion bump above already killed every cookie this account
    // held. This mints the one session the reset flow leaves the user in.
    const { token: sessionToken } = await issueSession({
      userId: updated.id,
      tenantId: tenantIds[0],
      email: updated.email,
      tokenVersion: updated.tokenVersion,
      headers: request.headers,
    });
    const response = NextResponse.json({ ok: true, redirect: "/app" });
    response.cookies.set({
      name: SESSION_COOKIE,
      value: sessionToken,
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    logError({ route: "POST /api/auth/set-password" }, error);
    return NextResponse.json(
      { error: "We could not set your password. Please try again." },
      { status: 500 },
    );
  }
}
