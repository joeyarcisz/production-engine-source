import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import {
  issuePasswordResetToken,
  sendPasswordResetEmail,
} from "@/lib/password-recovery";
import { logError } from "@/lib/logger";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const guard = await rateLimitGuard(RATE_LIMITS.forgotPassword);
  if (guard.blocked) return guard.response;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      email?: unknown;
    };
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@") || email.length > 254) {
      return NextResponse.json({ ok: true });
    }

    const user = await prisma.authUser.findUnique({
      where: { email },
      select: { id: true, name: true, email: true },
    });
    if (!user) return NextResponse.json({ ok: true });

    // Issue and send after the response so timing does not reveal whether
    // the account exists.
    const baseUrl = new URL(request.url).origin;
    after(async () => {
      try {
        const issued = await issuePasswordResetToken(user.id);
        await sendPasswordResetEmail({
          email: user.email,
          name: user.name,
          rawToken: issued.rawToken,
          baseUrl,
        });
      } catch (error) {
        logError({ route: "POST /api/auth/forgot-password (send)" }, error);
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "POST /api/auth/forgot-password" }, error);
    // Enumeration defense: unknown server errors keep the public response
    // identical to an unknown email.
    return NextResponse.json({ ok: true });
  }
}
