/**
 * Change password (native auth). Requires a valid session and the current
 * password. On success it bumps AuthUser.tokenVersion (invalidating EVERY
 * existing session for this user, including other devices) and re-issues a
 * fresh cookie for THIS session so the user stays signed in here.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  getSessionSecret,
  hashPassword,
  verifySessionToken,
  verifyPassword,
} from "@/lib/session-auth";
import { issueSession, revokeSession } from "@/lib/session-registry";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { secureCookies } from "@/lib/cookie-security";

/** Read the pe_session token straight off the request's Cookie header. */
function sessionTokenFromRequest(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=");
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const requestToken = sessionTokenFromRequest(request);
    const session = requestToken
      ? await verifySessionToken(requestToken, getSessionSecret())
      : null;
    if (!session) {
      return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as {
      currentPassword?: unknown;
      newPassword?: unknown;
    } | null;
    const currentPassword =
      typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: "New password must be at least 8 characters." },
        { status: 400 }
      );
    }
    if (newPassword === currentPassword) {
      return NextResponse.json(
        { error: "New password must be different from the current one." },
        { status: 400 }
      );
    }

    const user = await prisma.authUser.findUnique({ where: { id: session.uid } });
    // The session-epoch (tv) is re-checked here too, so a revoked cookie cannot
    // change a password.
    if (!user || user.tokenVersion !== session.tv) {
      return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
    }
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 403 }
      );
    }

    const passwordHash = await hashPassword(newPassword);
    const updated = await prisma.authUser.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });

    // Close the row the old cookie pointed at, then re-issue a fresh session
    // at the new epoch so the user stays signed in here. The tokenVersion bump
    // already invalidated the old token; retiring its row keeps the session
    // list from showing a dead session as live.
    await withTenant({ tenantId: session.tid }, () =>
      revokeSession(session.sid, user.id),
    ).catch(() => undefined);
    const { token } = await issueSession({
      userId: user.id,
      tenantId: session.tid,
      email: user.email,
      tokenVersion: updated.tokenVersion,
      headers: request.headers,
    });

    const response = NextResponse.json({ ok: true });
    response.cookies.set({
      name: SESSION_COOKIE,
      value: token,
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    logError({ route: "POST /api/auth/change-password" }, error);
    return NextResponse.json({ error: "Could not change password. Try again." }, { status: 500 });
  }
}
