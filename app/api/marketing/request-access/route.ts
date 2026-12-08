import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { PLATFORM_INTAKE_EMAIL } from "@/lib/platform/mail";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import { isEmailAccepted, sendEmail } from "@/lib/resend-client";
import { trackServerEvent } from "@/lib/server-analytics";
import { logError } from "@/lib/logger";
import {
  marketingBookingUrl,
  type MarketingBookingIntent,
} from "@/lib/marketing-booking";
import {
  paidOnboardingWorkspace,
} from "@/lib/marketing-onboarding";
import { SITE_URL } from "@/lib/seo";
import { zodMessage } from "@/lib/zod-message";

export const runtime = "nodejs";

/**
 * Demo prospects are sent to our own /demo page, which embeds the same
 * Cal.com calendar and shows our confirmation once the booking lands. The
 * raw cal.com link ended the funnel on cal.com's confirmation page, which is
 * a third party surface with no route back here. Paid onboarding still gets
 * the cal.com link directly: that calendar is delivered only to a verified
 * workspace email and has no embedded twin.
 *
 * The relative path is what the browser gets, so a preview deployment links
 * to its own /demo. The absolute URL is for email, which has no origin.
 */
const DEMO_PAGE_PATH = "/demo";
const DEMO_PAGE_URL = `${SITE_URL}${DEMO_PAGE_PATH}`;

// Same pattern as lib/password-recovery.ts's PLATFORM_MAIL_FROM constant
// - copy it locally here, do not import it (it is not exported there).
const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ??
  "Production Engine <no-reply@production-engine.com>";

const schema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email(),
    company: z.string().trim().max(120).optional(),
    bookingIntent: z.enum(["demo", "onboarding"]),
    onboardingPlan: z.enum(["studio", "company"]).optional(),
    workKind: z.string().trim().max(200).optional(),
    message: z.string().trim().max(2000).optional(),
    website: z.string().optional(),
    from: z.string().trim().max(60).optional(),
    topic: z.string().trim().max(200).optional(),
  })
  .superRefine((data, context) => {
    if (data.bookingIntent === "onboarding" && !data.company) {
      context.addIssue({
        code: "custom",
        path: ["company"],
        message: "Enter the company being onboarded.",
      });
    }
    if (data.bookingIntent === "onboarding" && !data.onboardingPlan) {
      context.addIssue({
        code: "custom",
        path: ["onboardingPlan"],
        message: "Choose the paid plan you want to onboard.",
      });
    }
  });

const PLAN_LABELS = {
  studio: "Studio",
  company: "Company",
} as const;

function intentLabel(intent: MarketingBookingIntent): string {
  return intent === "demo" ? "Product demo" : "Paid onboarding";
}

export async function POST(request: Request) {
  const guard = await rateLimitGuard(RATE_LIMITS.requestAccess);
  if (guard.blocked) return guard.response;

  try {
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: zodMessage(parsed.error, "Invalid request.") },
        { status: 400 },
      );
    }
    const data = parsed.data;

    // Honeypot: a real visitor never fills this field. Pretend success,
    // write nothing, send nothing.
    if (data.website && data.website.trim().length > 0) {
      return NextResponse.json({
        ok: true,
        bookingIntent: data.bookingIntent,
        bookingUrl: null,
      });
    }

    const plan =
      data.bookingIntent === "onboarding" && data.onboardingPlan
        ? data.onboardingPlan
        : null;
    const intakeSummary = [
      `Meeting: ${intentLabel(data.bookingIntent)}`,
      plan ? `Plan: ${PLAN_LABELS[plan]}` : null,
      data.topic ? `Topic: ${data.topic}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const lead = await prisma.marketingLead.create({
      data: {
        email: data.email,
        name: data.name,
        company: data.company ?? null,
        workKind: data.workKind ?? null,
        message: data.message ?? null,
        source: "request_access",
        briefSummary: intakeSummary,
      },
    });

    let paidWorkspace: { id: string; name: string } | null = null;
    if (data.bookingIntent === "onboarding" && plan) {
      try {
        paidWorkspace = await paidOnboardingWorkspace({
          email: data.email,
          plan,
        });
      } catch (error) {
        // The intake is already persisted. A transient workspace-verification
        // failure must degrade to manual follow-up, not turn a saved request
        // into a 500 that encourages a duplicate submission.
        logError(
          { route: "POST /api/marketing/request-access (verify-onboarding)" },
          error,
        );
      }
    }
    const bookingEligible =
      data.bookingIntent === "demo" || paidWorkspace !== null;
    const bookingUrl = bookingEligible
      ? marketingBookingUrl({
          intent: data.bookingIntent,
          name: data.name,
          email: data.email,
        })
      : null;

    trackServerEvent(
      "access_requested",
      { distinctId: lead.id },
      {
        from: data.from ?? null,
        company: data.company ?? null,
        workKind: data.workKind ?? null,
        bookingIntent: data.bookingIntent,
        onboardingPlan: plan,
        onboardingVerified: paidWorkspace !== null,
      },
    );

    // Both sends are independent and the lead is already saved. allSettled
    // keeps an email outage from failing intake and avoids a sequential
    // network waterfall on the public request path.
    const [notification, confirmation] = await Promise.allSettled([
      sendEmail(
        {
          from: PLATFORM_MAIL_FROM,
          to: PLATFORM_INTAKE_EMAIL,
          subject: `${intentLabel(data.bookingIntent)} request: ${data.name}${data.company ? " at " + data.company : ""}`,
          html: `<p>Name: ${escapeHtml(data.name)}</p><p>Email: ${escapeHtml(data.email)}</p><p>Company: ${escapeHtml(data.company ?? "-")}</p><p>Request: ${escapeHtml(intentLabel(data.bookingIntent))}</p><p>Paid plan: ${escapeHtml(plan ? PLAN_LABELS[plan] : "-")}</p><p>Paid workspace: ${escapeHtml(paidWorkspace?.name ?? "Not verified")}</p><p>What they shoot: ${escapeHtml(data.workKind ?? "-")}</p><p>Message: ${escapeHtml(data.message ?? "-")}</p><p>Source: ${escapeHtml(data.from ?? "-")}</p>`,
          replyTo: data.email,
        },
        { route: "POST /api/marketing/request-access (notify)", platform: true },
      ),
      sendEmail(
        {
          from: PLATFORM_MAIL_FROM,
          to: data.email,
          subject: bookingUrl
            ? data.bookingIntent === "demo"
              ? "Choose your Production Engine demo time"
              : "Choose your Production Engine onboarding time"
            : `Your ${intentLabel(data.bookingIntent).toLowerCase()} request is saved`,
          html: bookingUrl
            ? data.bookingIntent === "demo"
              ? `<p>Your demo request is saved.</p><p><a href="${escapeHtml(DEMO_PAGE_URL)}">Choose a demo time</a>.</p><p>The calendar opens on production-engine.com, so you stay on our page through the booking. Cal.com sends the calendar invitation, meeting link, and reschedule options after you book.</p>`
              : `<p>Your ${escapeHtml(intentLabel(data.bookingIntent).toLowerCase())} request is saved.</p><p><a href="${escapeHtml(bookingUrl)}">Choose an onboarding time</a>.</p><p>Cal.com will send the calendar invitation, meeting link, and reschedule options after you book.</p>`
            : `<p>Your ${escapeHtml(intentLabel(data.bookingIntent).toLowerCase())} request is saved.</p><p>The Production Engine team will send the scheduling link to this email.</p>`,
        },
        { route: "POST /api/marketing/request-access (confirm)", platform: true },
      ),
    ]);
    if (notification.status === "rejected") {
      logError(
        { route: "POST /api/marketing/request-access (notify)" },
        notification.reason,
      );
    } else if (!isEmailAccepted(notification.value)) {
      logError(
        { route: "POST /api/marketing/request-access (notify)" },
        new Error(notification.value.error ?? "Email provider did not accept the message"),
      );
    }
    if (confirmation.status === "rejected") {
      logError(
        { route: "POST /api/marketing/request-access (confirm)" },
        confirmation.reason,
      );
    } else if (!isEmailAccepted(confirmation.value)) {
      logError(
        { route: "POST /api/marketing/request-access (confirm)" },
        new Error(confirmation.value.error ?? "Email provider did not accept the message"),
      );
    }
    const confirmationEmailAccepted =
      confirmation.status === "fulfilled" && isEmailAccepted(confirmation.value);

    return NextResponse.json({
      ok: true,
      bookingIntent: data.bookingIntent,
      // Demo prospects can continue in-browser, on our own /demo page. Paid
      // onboarding links are delivered only to a verified workspace email,
      // proving control of the address without another login or password
      // prompt. Either way this is null unless a real cal.com URL is
      // configured, so the form never offers a time that cannot be booked.
      bookingUrl: data.bookingIntent === "demo" && bookingUrl ? DEMO_PAGE_PATH : null,
      onboardingDelivery:
        data.bookingIntent === "onboarding"
          ? paidWorkspace && bookingUrl && confirmationEmailAccepted
            ? "emailed"
            : "follow_up"
          : null,
    });
  } catch (error) {
    logError({ route: "POST /api/marketing/request-access" }, error);
    return NextResponse.json(
      { error: "Something went wrong. Try again." },
      { status: 500 },
    );
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
