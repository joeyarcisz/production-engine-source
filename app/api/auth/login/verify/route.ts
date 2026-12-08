/**
 * Second sign-in step for users with two-step sign-in on. Takes the signed
 * challenge the login route returned after a correct password, plus a 6-digit
 * app code or one recovery code, and only then issues the session.
 *
 * The challenge lives 5 minutes and is bound to the user's session epoch, so
 * a password change in between voids it. Wrong codes count against a
 * persistent per-user throttle (lib/mfa.ts): 10 in 15 minutes lock this step
 * for 15 minutes, answered with the same message as a wrong code.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyMfaChallenge } from "@/lib/mfa-challenge";
import { isMfaEnabled, verifySecondFactor } from "@/lib/mfa";
import { NO_WORKSPACE, firstWorkspaceId, signedInResponse } from "@/lib/session-login";
import { logError } from "@/lib/logger";

const EXPIRED = { error: "Your sign-in timed out. Enter your email and password again.", restart: true };
const WRONG_CODE = { error: "That code did not work. Check your app and try again." };

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      challenge?: unknown;
      code?: unknown;
    } | null;
    const challenge = typeof body?.challenge === "string" ? verifyMfaChallenge(body.challenge) : null;
    if (!challenge) return NextResponse.json(EXPIRED, { status: 401 });
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!code || code.length > 32) return NextResponse.json(WRONG_CODE, { status: 401 });

    const user = await prisma.authUser.findUnique({
      where: { id: challenge.uid },
      select: { id: true, email: true, tokenVersion: true },
    });
    if (!user || user.tokenVersion !== challenge.tv || !(await isMfaEnabled(user.id))) {
      return NextResponse.json(EXPIRED, { status: 401 });
    }

    const attempt = await verifySecondFactor(user.id, code);
    if (!attempt.ok) return NextResponse.json(WRONG_CODE, { status: 401 });

    const tenantId = await firstWorkspaceId(user.id);
    if (!tenantId) return NextResponse.json(NO_WORKSPACE, { status: 403 });
    return await signedInResponse(user, tenantId, request);
  } catch (error) {
    logError({ route: "POST /api/auth/login/verify" }, error);
    return NextResponse.json({ error: "Sign-in failed. Try again." }, { status: 500 });
  }
}
