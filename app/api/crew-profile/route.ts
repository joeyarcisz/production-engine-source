import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { logError, logWarn } from "@/lib/logger";
import { withTenant } from "@/lib/tenant-context";
import { isWritable } from "@/lib/billing/enforcement";
import { crewProfileSchema, formatZodError } from "@/lib/validations";
import { isBlockedTestEmail } from "@/lib/email-blocklist";
import { dollarsToCents } from "@/lib/money-fields";
import { submitCrewProfile } from "@/lib/crew-profile";
import { sendCrewIntakeEmails } from "@/lib/crew-intake-email";
import { logActivity } from "@/lib/activity";
import { trackServerEvent } from "@/lib/server-analytics";
import { Events } from "@/lib/analytics-events";

// Public crew-profile intake. No auth: anyone with the shared link can submit.
// Always responds { success: true } on accept, drop, or no-op so the form
// never reveals whether a record was created or updated, nor whether a
// submission was silently dropped (honeypot / blocklist).
const SUCCESS_BODY = { success: true } as const;

export async function POST(request: Request) {
  try {
    // Rate limiting is anti-abuse, not security-critical, so it fails OPEN: a
    // blip on the throwaway counter table must never drop a real crew
    // submission. The normal over-limit 429 path is preserved.
    try {
      const guard = await rateLimitGuard(RATE_LIMITS.crewProfile);
      if (guard.blocked) return guard.response;
    } catch (rateLimitError) {
      logError(
        { route: "POST /api/crew-profile", step: "rate-limit" },
        rateLimitError,
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "The submission could not be read. Refresh the page and try again." },
        { status: 400 },
      );
    }

    // Honeypot: a hidden field real users never see. Bots that fill every
    // input trip it. Drop silently with a success response.
    const record =
      body && typeof body === "object"
        ? (body as Record<string, unknown>)
        : {};
    if (typeof record.companyName === "string" && record.companyName.trim() !== "") {
      logWarn(
        { route: "POST /api/crew-profile", reason: "honeypot" },
        "Dropped bot crew submission (honeypot tripped)",
      );
      return NextResponse.json(SUCCESS_BODY);
    }

    const parsed = crewProfileSchema.safeParse(body);
    if (!parsed.success) {
      // Field-keyed errors so the public form can show each message next to its
      // input instead of one run-on banner.
      return NextResponse.json(
        {
          error: formatZodError(parsed.error),
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { name, email, phone, instagram, website, dayRate, kitFee, gearNotes } =
      parsed.data;

    // One normalized view of the submission, shared by persistence and email so
    // the two can never drift. dayRate/kitFee stay as the typed strings for the
    // owner email; integer cents are derived once for the DB.
    const fields = {
      name: name?.trim() || null,
      email: email?.trim() || null,
      phone: phone?.trim() || null,
      instagram: instagram?.trim() || null,
      website: website?.trim() || null,
      dayRate: (dayRate != null ? String(dayRate).trim() : "") || null,
      kitFee: (kitFee != null ? String(kitFee).trim() : "") || null,
      gearNotes: gearNotes?.trim() || null,
    };

    // Drop placeholder/test emails like the discovery form does, with a
    // silent success so the blocklist is never revealed.
    if (fields.email && isBlockedTestEmail(fields.email)) {
      logWarn(
        { route: "POST /api/crew-profile", reason: "blocked_test_email" },
        "Dropped placeholder/test crew submission",
      );
      return NextResponse.json(SUCCESS_BODY);
    }

    // PE seam: each workspace has its own public crew form at
    // /crew-profile/[slug]; the slug resolves the tenant. Unknown slug gets
    // the same silent success as the email blocklist (reveal nothing).
    const workspaceSlug = typeof (body as { workspace?: unknown }).workspace === "string"
      ? ((body as { workspace: string }).workspace)
      : "";
    const tenant = workspaceSlug
      ? // Tenant is a ROOT model: slug resolution is a pre-tenant read on the
        // scoped client (same pattern as the session seam in lib/app-auth).
        await prisma.tenant.findUnique({ where: { slug: workspaceSlug }, select: { id: true, status: true } })
      : null;
    if (!tenant) {
      logWarn(
        { route: "POST /api/crew-profile", reason: "unknown_workspace" },
        "Dropped crew submission for unknown workspace slug",
      );
      return NextResponse.json(SUCCESS_BODY);
    }
    const TENANT_ID = tenant.id;
    // Billing gate: suspended/canceled workspaces are read-only; the client-
    // level write gate 402s any slip. Public posture stays a silent success.
    const TENANT_WRITABLE = isWritable(tenant.status);
    if (!TENANT_WRITABLE) {
      logWarn(
        { route: "POST /api/crew-profile", reason: "workspace_read_only" },
        "Dropped crew submission for read-only workspace",
      );
      return NextResponse.json(SUCCESS_BODY);
    }
    const SCOPE = { tenantId: TENANT_ID, writable: TENANT_WRITABLE };

    const result = await withTenant(SCOPE, () => submitCrewProfile(prisma, TENANT_ID, {
      name: fields.name,
      email: fields.email,
      phone: fields.phone,
      instagram: fields.instagram,
      website: fields.website,
      dayRateCents: dollarsToCents(dayRate ?? null),
      kitFeeCents: dollarsToCents(kitFee ?? null),
      gearNotes: fields.gearNotes,
    }));

    // Funnel signal in PostHog (fire-and-forget, no PII in properties).
    trackServerEvent(
      Events.CREW_PROFILE_SUBMITTED,
      {
        distinctId: fields.email ?? `crew:${result.crewMemberId}`,
        tenantId: TENANT_ID,
      },
      { source: "crew_profile_form", outcome: result.outcome },
    );

    // The Person + CrewMember are durably written by here. Everything below is
    // best-effort bookkeeping: a failure must never 500 a saved submission
    // (which would drive a duplicate re-submit + duplicate emails), so each
    // side effect is independently guarded.
    try {
      await withTenant(SCOPE, () => logActivity({
        type: result.outcome === "created" ? "created" : "updated",
        description:
          result.outcome === "created"
            ? "Crew profile created from public crew form"
            : "Crew profile submission matched an existing contact",
        crewMemberId: result.crewMemberId,
        metadata: { source: "crew_profile_form", outcome: result.outcome },
        tenantId: TENANT_ID,
      }));
    } catch (activityError) {
      logError(
        { route: "POST /api/crew-profile", step: "activity" },
        activityError,
      );
    }

    // Notify Joey and thank the crew member. Email failure must never fail the
    // submission, and we must NOT log an "email_sent" trail when Resend
    // actually rejected the send (that would hide a missed new-profile signal).
    try {
      const tenantMail = await withTenant(SCOPE, async () => {
        const [config, owner] = await Promise.all([
          prisma.tenantConfig.findFirst({
            select: { companyName: true, resendSenderEmail: true, bccEmail: true },
          }),
          prisma.membership.findFirst({
            where: { role: "OWNER" },
            orderBy: { createdAt: "asc" },
            select: { email: true },
          }),
        ]);
        return { config, owner };
      });
      const emailResult = await sendCrewIntakeEmails(
        {
          name: fields.name,
          email: fields.email,
          phone: fields.phone,
          instagram: fields.instagram,
          website: fields.website,
          dayRate: fields.dayRate,
          kitFee: fields.kitFee,
          gearNotes: fields.gearNotes,
          outcome: result.outcome,
        },
        {
          ownerEmail: tenantMail.owner?.email ?? "",
          companyName: tenantMail.config?.companyName ?? "this workspace",
          from: tenantMail.config?.resendSenderEmail,
          bcc: tenantMail.config?.bccEmail,
        },
      );

      const expectsThankYou = fields.email !== null;
      const ownerSent = emailResult.ownerId !== null;
      const thankYouSent = !expectsThankYou || emailResult.thankYouId !== null;

      if (ownerSent && thankYouSent) {
        await withTenant(SCOPE, () => logActivity({
          type: "email_sent",
          description: expectsThankYou
            ? "Crew profile confirmation sent to crew member, owner notified"
            : "Crew profile owner notification sent (no submitter email)",
          crewMemberId: result.crewMemberId,
          metadata: {
            source: "crew_profile_form",
            thankYouId: emailResult.thankYouId,
            ownerId: emailResult.ownerId,
          },
          tenantId: TENANT_ID,
        }));
      } else {
        // At least one send failed at Resend. Record the failure honestly (NOT
        // as "email_sent") so the audit trail never shows green for a bounce,
        // and surface it in Vercel Logs so Joey can act.
        logError(
          {
            route: "POST /api/crew-profile",
            step: "email",
            ownerError: emailResult.ownerError,
            thankYouError: emailResult.thankYouError,
          },
          new Error("Crew intake email send failed"),
        );
        await withTenant(SCOPE, () => logActivity({
          type: "note",
          description:
            "Crew profile email send FAILED (owner and/or crew member not notified)",
          crewMemberId: result.crewMemberId,
          metadata: {
            source: "crew_profile_form",
            emailFailed: true,
            ownerId: emailResult.ownerId,
            thankYouId: emailResult.thankYouId,
            ownerError: emailResult.ownerError,
            thankYouError: emailResult.thankYouError,
          },
          tenantId: TENANT_ID,
        }));
      }
    } catch (emailError) {
      logError({ route: "POST /api/crew-profile", step: "email" }, emailError);
    }

    return NextResponse.json(SUCCESS_BODY);
  } catch (error) {
    logError({ route: "POST /api/crew-profile" }, error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 },
    );
  }
}
