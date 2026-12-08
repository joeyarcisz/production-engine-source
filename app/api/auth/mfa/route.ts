/**
 * Two-step sign-in settings for the signed-in user (Account page).
 *
 * POST { action: "setup" }                 new secret + QR code, not yet on
 * POST { action: "enable", code }          first app code turns it on and
 *                                          returns 10 recovery codes, once
 * POST { action: "disable", code }         a current app code (or a recovery
 *                                          code) turns it off
 *
 * The session is re-checked through tenantContextFromSession (epoch,
 * membership, live session row). It deliberately skips the billing write
 * gate: securing your own sign-in is never a paid feature.
 */
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import { MfaConfigError } from "@/lib/mfa-crypto";
import {
  MfaStateError,
  beginMfaEnrollment,
  confirmMfaEnrollment,
  disableMfa,
} from "@/lib/mfa";
import { logError } from "@/lib/logger";

const WRONG_CODE = { error: "That code did not work. Check your app and try again." };
const LOCKED = { error: "Too many wrong codes. Wait 15 minutes and try again." };

export async function POST(request: Request) {
  try {
    const session = await getSession();
    const ctx = await tenantContextFromSession(session);
    if (!session || !ctx) {
      return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
    }
    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      code?: unknown;
    } | null;
    const code = typeof body?.code === "string" ? body.code.trim().slice(0, 32) : "";

    switch (body?.action) {
      case "setup": {
        const user = await prisma.authUser.findUnique({
          where: { id: session.uid },
          select: { email: true },
        });
        if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
        const { secret, uri } = await beginMfaEnrollment(session.uid, user.email);
        const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 200 });
        return NextResponse.json({ secret, uri, qrSvg });
      }
      case "enable": {
        const result = await confirmMfaEnrollment(session.uid, code);
        if (!result.ok) return NextResponse.json(result.locked ? LOCKED : WRONG_CODE, { status: 400 });
        return NextResponse.json({ ok: true, recoveryCodes: result.recoveryCodes });
      }
      case "disable": {
        const result = await disableMfa(session.uid, code);
        if (!result.ok) return NextResponse.json(result.locked ? LOCKED : WRONG_CODE, { status: 400 });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof MfaStateError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof MfaConfigError) {
      logError({ route: "POST /api/auth/mfa" }, error);
      return NextResponse.json(
        { error: "Two-step sign-in is not available right now. Try again later." },
        { status: 503 },
      );
    }
    logError({ route: "POST /api/auth/mfa" }, error);
    return NextResponse.json({ error: "Could not update two-step sign-in. Try again." }, { status: 500 });
  }
}
