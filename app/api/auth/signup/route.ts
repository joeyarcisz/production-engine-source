/**
 * Public self-serve signup. This is an unauthenticated endpoint that writes to
 * the database, so it is defended in four layers before it writes anything:
 *
 *   1. a honeypot field no real visitor fills in (same trick as
 *      /api/marketing/request-access);
 *   2. a per-IP limit on the shared ApiRateLimit ledger (5/hour);
 *   3. a per-EMAIL limit on the same ledger, hashed (3/day), so one address
 *      cannot be pushed through from many networks. Only a submission that
 *      sends mail counts; one rejected by validation does not;
 *   4. validation in lib/signup/policy.ts.
 *
 * Every new account is a paid account (owner decision 2026-11-17), so a
 * submission must carry a plan picked on /pricing. Without one it is refused
 * before anything is judged or sent, and the visitor is sent to /pricing.
 *
 * It creates NO tenant. It writes one unverified SignupRequest row and mails a
 * one-time link. Everything real happens at /api/auth/signup/verify.
 *
 * The response is deliberately identical whether the address is new or already
 * has a login, so the endpoint cannot be used to enumerate customers.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  RATE_LIMITS,
  rateLimitCheckForKey,
  rateLimitGuard,
  recordRateLimit,
} from "@/lib/rate-limit";
import {
  createSignupRequest,
  hashIp,
  sendExistingAccountEmail,
  sendSignupVerificationEmail,
} from "@/lib/signup/service";
import { NETWORK_LIMIT_MESSAGE } from "@/lib/signup/limits";
import { isEmailAccepted } from "@/lib/resend-client";
import { parsePlanIntent } from "@/lib/billing/plan-intent";
import { foundingSpotsLeft } from "@/lib/billing/founding";
import { trackServerEvent } from "@/lib/server-analytics";
import { logError } from "@/lib/logger";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z.string().trim().max(254),
  companyName: z.string().trim().max(200),
  fullName: z.string().trim().max(120).optional(),
  password: z.string().max(200),
  homeMarket: z.string().trim().max(60),
  ianaTimezone: z.string().trim().max(80),
  companyWebsite: z.string().trim().max(300).optional(),
  heardAboutUs: z.string().trim().max(40).optional(),
  /** Founding 100 referral: the referring workspace's slug, from /signup?ref=. */
  referrerSlug: z.string().trim().max(80).optional(),
  /** Honeypot. A real visitor never fills this in. */
  website: z.string().optional(),
  /**
   * A plan picked on /pricing. Read through parsePlanIntent, so a value that
   * is not a real plan and interval is dropped rather than failing signup.
   */
  planTierKey: z.unknown().optional(),
  interval: z.unknown().optional(),
});

/** One response shape for every non-error outcome. */
const ACCEPTED = {
  ok: true,
  message:
    "Check your email. The confirmation link opens your workspace and takes you to checkout.",
} as const;

export async function POST(request: Request): Promise<Response> {
  const ipGuard = await rateLimitGuard(RATE_LIMITS.signup);
  if (ipGuard.blocked) return ipGuard.response;

  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Fill in every field to create your workspace." },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // Honeypot: pretend success, write nothing, send nothing.
    if (body.website && body.website.trim().length > 0) {
      return NextResponse.json(ACCEPTED);
    }

    // No plan, no workspace: there is no free trial to fall back on. Only an
    // open Founding 100 spot (closed since 2026-11-17) could start one.
    const plan = parsePlanIntent(body.planTierKey, body.interval);
    if (!plan && (await foundingSpotsLeft()) === 0) {
      return NextResponse.json(
        { error: "Choose a plan to create your workspace.", redirect: "/pricing" },
        { status: 400 },
      );
    }

    // Checked here, recorded below only once the submission goes on to send
    // mail. A submission rejected for a bad field sends nothing, so it must not
    // spend one of the address's three tries a day.
    const emailKey = `email:${hashIp(body.email.trim().toLowerCase())}`;
    const emailGuard = await rateLimitCheckForKey(emailKey, RATE_LIMITS.signupEmail);
    if (emailGuard.blocked) return emailGuard.response;

    const outcome = await createSignupRequest(
      {
        email: body.email,
        companyName: body.companyName,
        fullName: body.fullName ?? null,
        password: body.password,
        homeMarket: body.homeMarket,
        ianaTimezone: body.ianaTimezone,
        companyWebsite: body.companyWebsite ?? null,
        heardAboutUs: body.heardAboutUs ?? null,
        referrerSlug: body.referrerSlug ?? null,
      },
      { ip: ipGuard.ip },
    );

    if (outcome.status === "invalid") {
      return NextResponse.json(
        { error: outcome.error.message, field: outcome.error.field },
        { status: 400 },
      );
    }

    if (outcome.status === "network_limit") {
      return NextResponse.json({ error: NETWORK_LIMIT_MESSAGE }, { status: 429 });
    }

    // From here an email goes out (a confirmation or a sign-in link), so this
    // submission counts against the address.
    await recordRateLimit(emailKey, RATE_LIMITS.signupEmail.action);

    const baseUrl = new URL(request.url).origin;
    if (outcome.status === "existing_account") {
      // An existing customer who picked a plan: the email's sign-in link
      // carries it, so signing in goes on to checkout for it.
      await sendExistingAccountEmail({ email: outcome.email, baseUrl, plan }).catch((error) =>
        logError({ route: "POST /api/auth/signup (existing)" }, error),
      );
      return NextResponse.json(ACCEPTED);
    }

    const sent = await sendSignupVerificationEmail({
      email: outcome.email,
      companyName: outcome.companyName,
      rawToken: outcome.rawToken,
      baseUrl,
      plan,
    }).catch((error) => {
      logError({ route: "POST /api/auth/signup (send)" }, error);
      return null;
    });
    if (!sent || !isEmailAccepted(sent)) {
      // The row exists but the link never left the building. Say so instead of
      // sending the customer to an inbox that will stay empty.
      logError(
        { route: "POST /api/auth/signup (send)" },
        new Error(sent?.error ?? "Email provider did not accept the message"),
      );
      return NextResponse.json(
        {
          error:
            "We could not send the confirmation email. Try again in a minute, or request access and we will set the workspace up for you.",
        },
        { status: 502 },
      );
    }

    // No person id exists yet by design, so this is an anonymous funnel event.
    trackServerEvent("signup_requested", { distinctId: "anonymous" });
    return NextResponse.json(ACCEPTED);
  } catch (error) {
    logError({ route: "POST /api/auth/signup" }, error);
    return NextResponse.json(
      { error: "Something went wrong. Try again." },
      { status: 500 },
    );
  }
}
