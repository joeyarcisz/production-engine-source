/**
 * Consume a signup verification link and open the workspace.
 *
 * This is the only path in the product, besides scripts/provision-user.ts,
 * that creates a Tenant. It does nothing until the one-time token proves the
 * customer controls the mailbox, then builds the workspace in one transaction
 * (lib/signup/service.ts) and signs the new owner in with the same pe_session
 * cookie every other entry point issues.
 */
import { NextResponse, after } from "next/server";
import { z } from "zod";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import { consumeSignupRequest } from "@/lib/signup/service";
import { NETWORK_LIMIT_MESSAGE } from "@/lib/signup/limits";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/session-auth";
import { issueSession } from "@/lib/session-registry";
import { trackServerEvent } from "@/lib/server-analytics";
import { logError } from "@/lib/logger";
import { brandNewWorkspaceFromWebsite } from "@/lib/website-brand-import";
import { prisma } from "@/lib/prisma";
import { isFoundingTenant } from "@/lib/billing/founding";
import { notifyReferralCredit } from "@/lib/signup/referral-credit";
import { cookies } from "next/headers";
import { OAUTH_RESUME_COOKIE } from "@/lib/oauth/resume-cookie";
import { secureCookies } from "@/lib/cookie-security";

export const runtime = "nodejs";

const bodySchema = z.object({ token: z.string().min(1).max(400) });

export async function POST(request: Request): Promise<Response> {
  const guard = await rateLimitGuard(RATE_LIMITS.signupVerify);
  if (guard.blocked) return guard.response;

  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "This confirmation link is not valid." },
        { status: 400 },
      );
    }

    const outcome = await consumeSignupRequest(parsed.data.token);
    if (outcome.status === "account_exists") {
      return NextResponse.json(
        {
          error:
            "This email already has a Production Engine login. Sign in instead, or reset the password.",
          redirect: "/sign-in",
        },
        { status: 409 },
      );
    }
    if (outcome.status === "network_limit") {
      return NextResponse.json({ error: NETWORK_LIMIT_MESSAGE }, { status: 429 });
    }
    if (outcome.status !== "created") {
      return NextResponse.json(
        { error: "This confirmation link is invalid, used, or expired. If we sent you a newer email, use the link in that one." },
        { status: 400 },
      );
    }

    // issueSession, not signSessionToken: every token must carry the `sid` of
    // a UserSession row, or lib/app-auth.ts rejects it on the very next
    // request. Signing a bare payload here would hand a brand-new owner a
    // cookie that fails verification immediately, and the symptom would look
    // like a mystery sign-out rather than a bug in signup. Passing `headers`
    // gives the workspace's session list a device hint for this first login.
    const { token } = await issueSession({
      userId: outcome.userId,
      tenantId: outcome.tenantId,
      email: outcome.email,
      tokenVersion: outcome.tokenVersion,
      headers: request.headers,
    });

    // Verification runs before any tenant scope exists, so the workspace has
    // to be named explicitly here. Without it the first event of a customer's
    // life is the one event that cannot be attributed to them.
    let founding = false;
    // A workspace that has not paid opens on /pricing, where a plan button
    // goes straight to checkout now that the owner is signed in. The confirm
    // form sends someone who already picked a plan to checkout itself.
    let awaitingPayment = false;
    try {
      const tenant = await prisma.tenant.findUnique({
        where: { id: outcome.tenantId },
        select: { createdAt: true, trialEndsAt: true, status: true },
      });
      if (tenant) founding = await isFoundingTenant(tenant);
      awaitingPayment = tenant?.status === "AWAITING_PAYMENT";
    } catch (error) {
      logError({ route: "POST /api/auth/signup/verify", step: "founding_check" }, error);
    }
    trackServerEvent("signup_verified", {
      distinctId: outcome.userId,
      tenantId: outcome.tenantId,
      tenantName: outcome.tenantName,
    }, { founding });

    // Founding 100: the founder whose link this came through just earned a
    // month. Tell them after the response; the month is already committed.
    const credit = outcome.referralCredit;
    if (credit) {
      after(() => notifyReferralCredit(credit, outcome.tenantId));
    }

    // Brand the workspace from the website they gave, without making the
    // confirmation wait on someone else's server.
    const website = outcome.companyWebsite;
    if (website) {
      const origin = new URL(request.url).origin;
      after(() => brandNewWorkspaceFromWebsite(outcome.tenantId, website, origin));
    }

    // Signed up in the middle of connecting Claude or ChatGPT: finish that
    // first. /oauth/continue validates the waiting request again and falls
    // back to the workspace when there is none, so this names no destination
    // taken from the browser.
    const connecting = Boolean((await cookies()).get(OAUTH_RESUME_COOKIE)?.value);
    const response = NextResponse.json({
      ok: true,
      redirect: connecting ? "/oauth/continue" : awaitingPayment ? "/pricing" : "/app/getting-started",
      workspace: outcome.tenantName,
    });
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
    logError({ route: "POST /api/auth/signup/verify" }, error);
    return NextResponse.json(
      { error: "We could not open your workspace. Try the link again." },
      { status: 500 },
    );
  }
}
