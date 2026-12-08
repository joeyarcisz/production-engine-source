import { NextResponse } from "next/server";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { load1099Report, parse1099Year } from "@/lib/tax-1099";
import {
  bulkW9SkipLabel,
  planBulkW9Requests,
  sendBulkW9Request,
  w9TargetKey,
  type BulkW9SendResult,
} from "@/lib/w9-bulk";

/** One click should never fan out without limit; the rest go on the next click. */
const MAX_PER_CLICK = 100;

const BodySchema = z.object({
  year: z.union([z.string(), z.number()]).optional(),
  /** One payee from the plan, as "<kind>:<id>" (see w9TargetKey). */
  only: z.string().max(200).optional(),
});

/**
 * POST { year } -> email a W-9 request to every payee over that year's 1099
 * line who has no W-9 and no open request. The plan is recomputed here, not
 * taken from the client, so the page can only ask for what the report shows.
 */
async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const parsed = BodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  try {
    const year = parse1099Year(parsed.data.year === undefined ? null : String(parsed.data.year));
    const report = await load1099Report(year);
    const plan = planBulkW9Requests(report.rows);
    const only = parsed.data.only;
    const eligible = only
      ? plan.recipients.filter((recipient) => w9TargetKey(recipient.target) === only)
      : plan.recipients;
    if (only && eligible.length === 0) {
      return NextResponse.json(
        { error: "That payee has a W-9, an open request, or no email, so there is nothing to send." },
        { status: 409 },
      );
    }
    const batch = eligible.slice(0, MAX_PER_CLICK);

    const config = await prisma.tenantConfig.findFirst({ select: { companyName: true } });
    const companyName = config?.companyName ?? "Production Engine";
    const origin = new URL(request.url).origin;

    // One at a time: a slow or failed email must not stop the rest, and the
    // mail provider rate-limits bursts.
    const results: BulkW9SendResult[] = [];
    for (const recipient of batch) {
      try {
        results.push(
          await sendBulkW9Request({
            tenantId: user.tenantId,
            requestedBy: { id: user.id, name: user.name },
            recipient,
            origin,
            companyName,
          }),
        );
      } catch (error) {
        logError({ route: "POST /api/finance/1099/w9-requests (send)" }, error);
        results.push({ name: recipient.name, outcome: "failed" });
      }
    }

    const namesWith = (outcome: BulkW9SendResult["outcome"]) =>
      results.filter((result) => result.outcome === outcome).map((result) => result.name);
    const sent = namesWith("sent");

    if (sent.length > 0) {
      try {
        await logActivity({
          type: "email_sent",
          description: `Sent ${sent.length} W-9 ${sent.length === 1 ? "request" : "requests"} from 1099 prep (${year})`,
          tenantId: user.tenantId,
          metadata: { year, sent: sent.length },
        });
      } catch (activityError) {
        logError({ route: "POST /api/finance/1099/w9-requests (activity)" }, activityError);
      }
    }

    return NextResponse.json({
      year,
      sent,
      failed: namesWith("failed"),
      alreadyRequested: namesWith("already_requested"),
      alreadyOnFile: namesWith("already_on_file"),
      notFound: namesWith("not_found"),
      skipped: plan.skipped.map((skip) => ({ name: skip.name, reason: bulkW9SkipLabel(skip.reason) })),
      remaining: eligible.length - batch.length,
    });
  } catch (error) {
    logError({ route: "POST /api/finance/1099/w9-requests" }, error);
    return NextResponse.json({ error: "Could not send the W-9 requests" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
